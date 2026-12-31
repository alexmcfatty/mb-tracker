// Supabase Edge Function: forgot-password
// Called from matchedbtracker.com/reset/ by someone who can't sign in, so it is open to anyone.
// If the email belongs to an approved account, it emails that address a link to choose a new password.
// The answer is the same whether or not there is an account, so it can't be used to find out who is a student.
// It never sees or changes a password, and never touches bets or any other student data.
//
// Limits: one email per account every 5 minutes (Supabase records when the last link was made), 5 per account and
// 40 in total per hour while this copy of the function stays running.
//
// Secrets: RESEND_API_KEY and WELCOME_FROM, the same two create-student uses.
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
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

const WAIT_MS = 5 * 60_000;
const HOUR = 3600_000;
const PER_ACCOUNT_HOUR = 5, TOTAL_HOUR = 40;

const sent: { id: string; at: number }[] = [];
function overLimit(id: string) {
  while (sent.length && sent[0].at < Date.now() - HOUR) sent.shift();
  return sent.length >= TOTAL_HOUR || sent.filter((s) => s.id === id).length >= PER_ACCOUNT_HOUR;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function findUser(email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Could not look up accounts: " + error.message);
    const hit = data.users.find((u) => (u.email || "").toLowerCase() === email);
    if (hit || data.users.length < 1000) return hit || null;
  }
  return null;
}

async function sendLink(email: string) {
  const user = await findUser(email);
  if (!user) return;
  const { banned_until, recovery_sent_at } = user as { banned_until?: string | null; recovery_sent_at?: string | null };
  if (banned_until && new Date(banned_until).getTime() > Date.now()) return; // waiting for approval, or blocked by a coach
  if (recovery_sent_at && Date.now() - new Date(recovery_sent_at).getTime() < WAIT_MS) return;
  if (overLimit(user.id)) return;
  sent.push({ id: user.id, at: Date.now() });

  const { data: gl, error } = await admin.auth.admin.generateLink({ type: "recovery", email: user.email! });
  const token = gl?.properties?.hashed_token;
  if (error || !token) throw new Error("Could not make the link: " + (error?.message || "no link"));
  // The link opens our own page, and the token is only used up when they press Save. Mail apps that open links to
  // check them would otherwise use it up first. After the # so it never reaches a server log.
  const link = "https://matchedbtracker.com/reset/#t=" + encodeURIComponent(token);

  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("WELCOME_FROM");
  if (!key || !from) throw new Error("Email is not set up (RESEND_API_KEY or WELCOME_FROM is missing)");
  const name = String(user.user_metadata?.display_name || "there");
  const text = `Hi ${name},\n\nOpen this link to choose a new password for the matched betting tracker:\n${link}\n\nIt works once, for one hour. Your bets and everything else in your account stay as they are.\n\nIf you didn't ask for this, ignore this email and your password stays the same.\n\nPlease do not reply to this email, it is not monitored. Stuck? Message us on Telegram.`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#14213D"><p>Hi ${esc(name)},</p><p>Choose a new password for the matched betting tracker.</p><p><a href="${esc(link)}" style="background:#0b0c0e;color:#ffffff;text-decoration:none;padding:14px 26px;font-weight:bold;display:inline-block">Choose a new password</a></p><p style="font-size:13px;color:#4A5A75">The link works once, for one hour. Your bets and everything else in your account stay as they are.</p><p style="font-size:13px;color:#4A5A75">If you didn't ask for this, ignore this email and your password stays the same.</p><p style="font-size:12px;color:#4A5A75">Please do not reply to this email, it is not monitored. Stuck? Message us on Telegram.</p></div>`;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [user.email], subject: "Choose a new password", text, html }),
  });
  if (!resp.ok) {
    const d = await resp.json().catch(() => ({}));
    throw new Error("The email did not send: " + (d?.message || `Resend error ${resp.status}`));
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
  // Done after answering, so the time taken doesn't give away whether the account exists. If it goes wrong the
  // student has already been told to expect an email, so coach-alerts tells the coach (see "trouble" there).
  const work = sendLink(email).catch(async (e) => {
    const reason = (e as Error).message || "Unknown error";
    console.error(reason);
    await admin.from("coach_alert_log").insert({ key: `trouble:reset:${crypto.randomUUID()}`, note: reason.slice(0, 300) });
  });
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil(work);
  return json({ ok: true });
});
