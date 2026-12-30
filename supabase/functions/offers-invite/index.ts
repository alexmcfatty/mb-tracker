// Supabase Edge Function: offers-invite
// Public, but needs the invite code. Used by /offers/ for "first time" and "forgot password".
// Emails the person a link to choose their own password. New accounts are marked as free accounts (plan: "free",
// listed in free_users), so they get no paid tracker or AI coach and stay out of student figures.
// An email that already has a different kind of account is left alone; that person can just sign in.
//
// Deploy WITHOUT JWT check:  supabase functions deploy offers-invite --no-verify-jwt
// Secrets: OFFERS_INVITE_CODE (12+ characters), RESEND_API_KEY and WELCOME_FROM (already used by create-student)
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://matchedbtracker.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const MAX_PER_HOUR = 20;

function codeOk(got: string): boolean {
  const want = Deno.env.get("OFFERS_INVITE_CODE") || "";
  if (want.length < 12 || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
function randomPassword() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
  if (!codeOk(String(b.code || "").trim())) return json({ error: "That invite code isn't right." }, 403);
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) return json({ error: "Check the email address." }, 400);

  // 1. Create the account if the email is new. Nobody ever sees this random password.
  const { count } = await admin.from("free_users").select("user_id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  if ((count || 0) >= MAX_PER_HOUR) return json({ error: "Too many requests. Try again in an hour." }, 429);
  const { data: made } = await admin.auth.admin.createUser({
    email, password: randomPassword(), email_confirm: true, app_metadata: { plan: "free", offers: true },
  });
  if (made?.user) {
    const { error } = await admin.from("free_users").insert({ user_id: made.user.id, email });
    if (error) {
      await admin.auth.admin.deleteUser(made.user.id);
      return json({ error: "Could not create the account. Try again." }, 500);
    }
  }

  // 2. Email a one-time link. It goes to the inbox, so only the owner of the email can use it.
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (linkErr || !link?.properties?.hashed_token) return json({ error: "Could not make the link. Try again." }, 500);
  if (link.user?.app_metadata?.offers !== true) return json({ ok: true }); // some other account: leave it alone
  const url = `https://matchedbtracker.com/offers/#t=${encodeURIComponent(link.properties.hashed_token)}`;
  const text = `Here is your link to Deposit offers. Open it and choose a password:\n\n${url}\n\nIt works once and expires soon. If you did not ask for this, ignore this email.\n\n18+ only. Gambling Help Online is free, 24/7: 1800 858 858.`;
  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("WELCOME_FROM"), to: [email], subject: "Your Deposit offers link", text }),
  });
  if (!sent.ok) return json({ error: "Could not send the email. Try again." }, 502);
  return json({ ok: true });
});
