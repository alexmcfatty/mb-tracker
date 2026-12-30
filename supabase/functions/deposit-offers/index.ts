// Supabase Edge Function: deposit-offers
// Receives forwarded bookie emails from the Google script in the offers mailbox (gmail-script.gs).
// Each app user has one address with their own private code, and only sees their own offers.
//   - Gmail's "confirm forwarding" email: saves the confirmation code/link so it shows in the app
//   - anything else: asks a small AI model "is this a deposit-match offer?" and saves the offer if so
// The email text is NEVER stored. Only the extracted offer fields (bookie, amounts, expiry, one-line summary).
//
// Deploy WITHOUT JWT check (the script has no Supabase login):  supabase functions deploy deposit-offers --no-verify-jwt
// Secrets needed:  INBOX_SECRET (long random text, 24+ characters, same as in the Google script), ANTHROPIC_API_KEY (same as coach-chat)
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Needs supabase/deposit_offers.sql and supabase/friend_offers.sql run once, before this is deployed.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const MODEL = "claude-haiku-5-5";
const MAX_BODY_CHARS = 6000;     // what the model reads
const MAX_EMAIL_BYTES = 400_000; // ignore anything bigger than this (newsletters with huge attachments)

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const ok = (note = "ok") => new Response(JSON.stringify({ ok: true, note }), { status: 200, headers: { "Content-Type": "application/json" } });
const fail = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });

// ---- Check the request really came from our Google script ----
function secretOk(req: Request): boolean {
  const want = Deno.env.get("INBOX_SECRET") || "";
  const got = req.headers.get("x-inbox-secret") || "";
  if (want.length < 24 || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

const stripHtml = (h: string) =>
  h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#36;/g, "$").replace(/\s+/g, " ").trim();

const clamp = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[$,%]/g, ""));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};
const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
  return t || null;
};
const senderDomain = (from: string) => (from.match(/@([a-z0-9.-]+)/i)?.[1] || "").toLowerCase().slice(0, 60) || null;

const SYSTEM = `You read marketing emails from Australian bookmakers (TAB, Bet365, Neds, Sportsbet and similar) for a matched betting tracker.
Decide whether the email offers a DEPOSIT MATCH: the customer deposits money and the bookie gives bonus bets (or bonus cash) matched to that deposit.
NOT a deposit match: odds boosts, money-back specials, multi promotions, free bets with no deposit, newsletters, account or security emails, receipts.
Reply with ONE JSON object and nothing else:
{
  "is_deposit_match": true or false,
  "bookie": string or null,         // the bookmaker offering it, e.g. "TAB"
  "deposit": number or null,        // deposit needed in dollars (the amount the bonus is matched to; if a range, the maximum)
  "bonus": number or null,          // bonus bet value in dollars (the maximum)
  "match_pct": number or null,      // e.g. 100 for "100% match"
  "expires": "YYYY-MM-DD" or null,  // last day to claim, if stated
  "summary": string,                // ONE plain sentence, max 160 chars, e.g. "Deposit up to $100 and get a $100 bonus bet. New and existing customers."
  "confidence": "high" or "medium" or "low"
}
Quote only what the email says; never guess an amount. If it is not a deposit match, set is_deposit_match false and keep the rest null.`;

function parseJson(t: string): Record<string, unknown> | null {
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return fail(405, "POST only");
  if (!secretOk(req)) return fail(401, "bad secret");
  const raw = await req.text();
  if (raw.length > MAX_EMAIL_BYTES * 2) return ok("too big");
  let mail: Record<string, unknown>;
  try { mail = JSON.parse(raw); } catch { return fail(400, "bad json"); }
  const emailId = String(mail.id || "");
  const token = String(mail.token || "").toLowerCase();
  const from = String(mail.from || "");
  const subject = String(mail.subject || "");
  if (!emailId || !/^[a-f0-9]{16}$/.test(token)) return ok("no token");

  // 1. Whose address is it?
  const { data: addr, error: aErr } = await admin.from("inbox_addresses").select("user_id").eq("token", token).maybeSingle();
  if (aErr) return fail(500, "lookup failed"); // the script retries
  // An app user's address saves to their own offers. A friend's address (no login) saves to the coach's friends list.
  let table = "deposit_offers", ownerCol = "user_id", ownerId = addr?.user_id as string;
  if (!addr) {
    const { data: friend, error: fErr } = await admin.from("friend_inboxes").select("id").eq("token", token).maybeSingle();
    if (fErr) return fail(500, "lookup failed");
    if (!friend) return ok("unknown address");
    table = "friend_offers"; ownerCol = "friend_id"; ownerId = friend.id as string;
  }

  // 2. The email text.
  const html = typeof mail.html === "string" ? mail.html : "";
  const plain = typeof mail.text === "string" ? mail.text : "";
  if (html.length + plain.length > MAX_EMAIL_BYTES) return ok("too big");
  const body = (plain || stripHtml(html));

  // 3. Gmail "confirm forwarding" email: keep the code and link for the student.
  if (/(^|[<@.])google\.com\b/i.test(from) && /forwarding/i.test(subject + " " + body.slice(0, 300))) {
    const code = body.match(/confirmation code[^0-9]{0,60}(\d{5,10})/i)?.[1] || body.match(/\b(\d{9})\b/)?.[1] || null;
    const link = (html + " " + plain).match(/https:\/\/mail-settings\.google\.com\/mail\/vf-[^\s"'<>)\\]+/i)?.[0] || null;
    if (code || link) {
      const { error } = await admin.from(table).upsert({
        [ownerCol]: ownerId, kind: "verify", bookie: "Gmail", summary: "Gmail wants you to confirm forwarding to this address.",
        verify_code: code, verify_link: link, sender: "google.com", dedupe_key: "verify:" + (code || emailId),
      }, { onConflict: ownerCol + ",dedupe_key", ignoreDuplicates: true });
      if (error) return fail(500, "save failed");
      return ok("verify saved");
    }
  }

  // 4. Cheap filter before paying for the model: a deposit match always mentions deposit/match/bonus.
  const haystack = (subject + " " + body).toLowerCase();
  if (!/(deposit|match)/.test(haystack) || !/(bonus|bet|match)/.test(haystack)) return ok("not relevant");

  // 5. Ask the model.
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 500, system: SYSTEM,
      messages: [{ role: "user", content: `From: ${from.slice(0, 120)}\nSubject: ${subject.slice(0, 200)}\n\n${body.slice(0, MAX_BODY_CHARS)}\n\nJSON only.` }],
    }),
  });
  const ai = await resp.json().catch(() => ({}));
  if (!resp.ok || ai.error) return fail(502, "model failed"); // retry later
  const out = parseJson(ai.content?.find((c: { type: string }) => c.type === "text")?.text || "");
  if (!out || out.is_deposit_match !== true) return ok("not a deposit match");

  // 6. Check everything before saving.
  const bookie = text(out.bookie, 40);
  const deposit = clamp(out.deposit, 1, 100000);
  const bonus = clamp(out.bonus, 1, 100000);
  const matchPct = clamp(out.match_pct, 1, 1000);
  let expires: string | null = text(out.expires, 10);
  if (expires && !(/^\d{4}-\d{2}-\d{2}$/.test(expires) && !isNaN(Date.parse(expires)))) expires = null;
  if (expires) { const days = (Date.parse(expires) - Date.now()) / 86400000; if (days < -1 || days > 400) expires = null; }
  const confidence = ["high", "medium", "low"].includes(String(out.confidence)) ? String(out.confidence) : "low";
  if (!bookie && deposit === null && bonus === null) return ok("nothing usable");

  const key = [(bookie || "").toLowerCase().replace(/[^a-z0-9]/g, ""), deposit ?? "", bonus ?? "", expires ?? ""].join("|");
  const { error } = await admin.from(table).upsert({
    [ownerCol]: ownerId, kind: "offer", bookie, deposit, bonus, match_pct: matchPct, expires,
    summary: text(out.summary, 200), confidence, sender: senderDomain(from), dedupe_key: key,
  }, { onConflict: ownerCol + ",dedupe_key", ignoreDuplicates: true });
  if (error) return fail(500, "save failed");
  return ok("offer saved");
});
