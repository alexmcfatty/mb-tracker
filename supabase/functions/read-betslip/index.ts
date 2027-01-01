// Supabase Edge Function: read-betslip
// Reads a photo/screenshot of a betslip with a vision model and returns structured fields
// for the Log Bet form to PRE-FILL. It never saves a bet, and the image is never stored or logged:
// it is held in memory for this one request and discarded.
//
// Secrets needed (same as coach-chat): ANTHROPIC_API_KEY
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Needs supabase/slip_scan.sql run once (daily counter table).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

// ---- Easy-to-change settings ----
// Who may scan: students with a row in this table. To open it to every signed-in student, set to null.
const ACCESS_TABLE: string | null = "ai_access";
const DAILY_LIMIT = 100;                // scans per student per day (Sydney time)
const MAX_IMAGE_BYTES = 1_500_000;      // decoded size; the app shrinks to about 1200px JPEG (~200-400 KB)
const MODEL = "claude-haiku-5-5";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const SYSTEM = `You read photos and screenshots from Australian bookmaker apps (mostly horse racing) for a matched betting tracker. The image may show ONE bet or SEVERAL bets (a bet list, My Bets, Pending/Resulted). Return every separate bet you can clearly see, top to bottom. Extract only what is printed. Skip any bet that is collapsed (only a one-line header such as a stake and a name, with no odds and selection details showing) and any bet that is cut off at the edge of the screen: leave those out entirely. A multi, same game multi or parlay is ONE bet with its combined odds: list its legs in "selection" separated by " + ". Never guess: use null for anything you cannot read. Ignore balances, account names and numbers.

Reply with ONE JSON object and nothing else:
{
  "readable": true or false,   // false if this is not a bet slip / bet list or is too blurry to read
  "bookie": string or null,    // bookmaker shown on the screen (the app/logo), e.g. TAB, Bet365, Neds, Sportsbet, Pointsbet, Crownbet. One value for the whole image unless it clearly mixes bookies.
  "left_out": number,          // how many bets you left out because they are collapsed, cut off at the edge, or too blurry. 0 if none
  "bets": [ up to 20 of:
    {
      "bookie": string or null,      // only if this bet's bookie differs from the top-level one
      "selection": string or null,   // runner / selection name, without its number or the barrier in brackets
      "runner_no": number or null,   // the runner's saddlecloth or box number, if printed (never the barrier in brackets)
      "event": string or null,       // track and race, or the match, exactly as printed, e.g. "Sandown Race 1", "Lakers v Celtics"
      "track": string or null,       // racing only: the track name exactly as printed, without the race number
      "race_no": number or null,     // racing only
      "code": "horses" or "dogs" or "trots" or "sport" or null,
          // only from what is shown: a horse, greyhound or harness (sulky) icon, the words Greyhounds, Harness, Trots, or a team sport. null if the slip doesn't show it
      "country": string or null,     // two letters, only if a flag, code or country name is printed, e.g. "HK"
      "market": "win" or "place" or "each-way" or "other" or null,
      "legs": number or null,        // 1 for a single, the number of legs for a multi
      "odds": number or null,        // decimal fixed odds the bet was placed at (the @ price)
      "stake": number or null,       // total stake in dollars, plain number (not the return)
      "date": "YYYY-MM-DD" or null,  // the race or event date if printed; work out words like Today or Sat from today's date given below. null if no day is shown
      "bet_type": "promo" or "non-promo" or "bonus" or null,
          // "promo": a promotion is attached to this bet (e.g. Bonus Back / money back if 2nd or 3rd, boost, refund)
          // "non-promo": a plain bet with no promotion attached, at a bookie that labels its promotions
          // "bonus": the stake was a bonus bet / free bet / bonus cash
          // null if you cannot tell
      "promo": string or null,       // the promotion text on the bet, word for word, if any
      "result": "win" or "loss" or "bonus" or "pending" or "void" or null,
          // win = paid cash returns; loss = no returns; bonus = the promo paid back as bonus cash/bonus bet; pending = not yet run; void = refunded/cancelled
      "uncertain": [string],         // names of keys above you are unsure about
      "note": string or null         // short, only if the student should double check something
    }
  ]
}
Bet365 "Bet Credits" (read carefully, it means two different things):
- BONUS BET (bet_type "bonus"): the stake was paid with credits, shown as small text under the Stake such as "$60.00 Bet Credits", and the bet shows Net Return / Returned $0.00 when lost.
- PROMO BET refunded in credits (bet_type "promo", result "bonus"): the stake was real money, the bet lost, and a green banner such as "30.00 Bet Credits" is the REFUND paid back as a bonus. The Return shows the stake amount (e.g. Stake $30.00, Return $30.00) and the bet is marked Lost. Same game multis and multis with a refund-on-loss promotion are usually this.
- A normal lost bet with no credits anywhere is "non-promo", result "loss".
Use the win odds unless only place is shown. Convert fractional or US odds to decimal. If the image is not a bet slip or bet list, set readable false and bets [].`;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function num(v: unknown, min: number, max: number): number | null {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[$,]/g, ""));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
  return t || null;
}

// Match the bookie text to the student's own bookies. A student can have several accounts of one
// bookie (e.g. "CrownBet", "CrownBet - Phone 2"), and a slip never says which one, so when more than
// one fits we return all of them as options and let the app ask the student.
function matchBookie(text: string | null, list: string[]): { bookie: string | null; options: string[] } {
  if (!text) return { bookie: null, options: [] };
  const t = norm(text);
  if (!t) return { bookie: null, options: [] };
  const hits = list.filter((b) => { const n = norm(b); return n === t || (n.length >= 3 && (n.includes(t) || t.includes(n))); });
  if (hits.length === 1) return { bookie: hits[0], options: [] };
  return { bookie: null, options: hits.slice(0, 12) };
}

// Extra slip-reading notes kept in the database (table slip_kb, row "core"), so they can be
// improved with a SQL update without redeploying. Cached for a few minutes. Failure is harmless.
let kbCache: { at: number; text: string } = { at: 0, text: "" };
async function loadKb(): Promise<string> {
  if (Date.now() - kbCache.at < 5 * 60_000) return kbCache.text;
  try {
    const { data } = await admin.from("slip_kb").select("content").eq("id", "core").maybeSingle();
    kbCache = { at: Date.now(), text: typeof data?.content === "string" ? data.content.slice(0, 8000) : "" };
  } catch { kbCache = { at: Date.now(), text: "" }; }
  return kbCache.text;
}

// Pull the first JSON object out of the model's reply.
function parseJson(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

function sydneyToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date());
}

function sydneyDay(): string {
  return new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    // 1. Who is this?
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    const user = u?.user;
    if (!user) return json({ error: "not_logged_in" }, 401);

    // 2. Are they allowed?
    if (ACCESS_TABLE) {
      const { data: access } = await admin
        .from(ACCESS_TABLE).select("user_id").eq("user_id", user.id).maybeSingle();
      if (!access) return json({ error: "no_access" }, 403);
    }

    // 3. Check the image before spending anything on it.
    const body = await req.json().catch(() => ({}));
    const mediaType = body.media_type === "image/png" ? "image/png" : "image/jpeg";
    const b64 = typeof body.image === "string" ? body.image.replace(/^data:[^,]*,/, "") : "";
    if (!/^[A-Za-z0-9+/]+=*$/.test(b64) || b64.length < 100) return json({ error: "bad_image" }, 400);
    if (Math.floor(b64.length * 3 / 4) > MAX_IMAGE_BYTES) return json({ error: "too_big" }, 413);
    const bookies: string[] = Array.isArray(body.bookies)
      ? body.bookies.map((x: unknown) => str(x, 40)).filter(Boolean).slice(0, 80) as string[]
      : [];

    // 4. Daily limit
    const { data: used, error: bumpErr } = await admin.rpc("slip_scan_bump", { uid: user.id });
    if (bumpErr) throw new Error("usage_check_failed");
    if ((used as number) > DAILY_LIMIT) return json({ error: "daily_limit", limit: DAILY_LIMIT }, 429);

    const kb = await loadKb();

    // 5. Ask the model. No caching: the prompt is below the model's minimum cacheable size.
    const ask = () => fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: {
        "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 6000,
        system: kb ? SYSTEM + "\n\nBookie notes from the coaching team (follow these; they override the above where they differ):\n" + kb : SYSTEM,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: b64 } },
            { type: "text", text: `Today is ${sydneyDay()} in Sydney. Read the bets in this image. JSON only.` },
          ],
        }],
      }),
    });
    // One more go if the service is busy for a moment
    let resp = await ask();
    if (resp.status === 429 || resp.status >= 500) {
      await new Promise((r) => setTimeout(r, 2500));
      resp = await ask();
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) throw new Error("vision_failed");
    if (data.stop_reason === "max_tokens") return json({ error: "too_many", usage: data.usage }, 422);
    const text = data.content?.find((c: { type: string }) => c.type === "text")?.text || "";
    const raw = parseJson(text);
    if (!raw || raw.readable === false) return json({ error: "unreadable", usage: data.usage }, 422);

    // 6. Validate everything server-side.
    const today = sydneyToday();
    const topBookie = str(raw.bookie, 40);
    const rawBets = Array.isArray(raw.bets) ? raw.bets.slice(0, 20) : [];
    const RESULTS = ["win", "loss", "bonus", "pending", "void"];
    const bets = rawBets.map((r: Record<string, unknown>) => {
      let date = str(r.date, 10);
      if (date && !(/^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)))) date = null;
      if (date) {
        const days = (Date.parse(today) - Date.parse(date)) / 86400000;
        if (days < -14 || days > 60) date = null; // far ahead or very old: leave it for the student
      }
      const bookieRaw = str(r.bookie, 40) || topBookie;
      const mb = matchBookie(bookieRaw, bookies);
      return {
        bookie: mb.bookie,                         // the one matching account in the student's list, else null
        bookie_options: mb.options,                // several accounts fit: the app asks which
        bookie_read: bookieRaw,                    // what the slip said (shown if it did not match)
        selection: str(r.selection, 160),
        runner_no: num(r.runner_no, 1, 40),
        event: str(r.event, 80),
        track: str(r.track, 60),
        race_no: num(r.race_no, 1, 20),
        code: ["horses", "dogs", "trots", "sport"].includes(r.code as string) ? r.code : null,
        country: /^[A-Z]{2}$/.test(String(r.country)) ? r.country : null,
        market: ["win", "place", "each-way", "other"].includes(r.market as string) ? r.market : null,
        legs: num(r.legs, 1, 40),
        odds: num(r.odds, 1.01, 1000),
        stake: num(r.stake, 0.01, 100000),
        date,
        bet_type: r.bet_type === "promo" || r.bet_type === "non-promo" || r.bet_type === "bonus" ? r.bet_type : null,
        promo: str(r.promo, 140),
        result: RESULTS.includes(r.result as string) ? r.result : null,
        uncertain: Array.isArray(r.uncertain) ? r.uncertain.map((x) => str(x, 20)).filter(Boolean).slice(0, 8) : [],
        note: str(r.note, 200),
      };
    }).filter((b) => b.selection && (b.odds !== null || b.stake !== null)); // one of the two may be unreadable: the app asks for it
    const leftOut = (num(raw.left_out, 0, 50) || 0) + (Array.isArray(raw.bets) ? raw.bets.length : 0) - bets.length;
    if (!bets.length) return json({ error: "unreadable", usage: data.usage }, 422);

    return json({ bets, left_out: Math.round(leftOut), usage: data.usage, remaining: Math.max(0, DAILY_LIMIT - (used as number)) });
  } catch (e) {
    // Generic message only: never echo anything that could contain slip contents.
    console.error("read-betslip failed:", (e as Error).message);
    return json({ error: "server_error" }, 500);
  }
});
