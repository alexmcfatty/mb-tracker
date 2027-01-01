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

// The app's look for an email: dark card, white button, ProfitLab logo. Tables and inline styles because mail apps
// ignore most other styling. Everything passed in except the link must already be safe to put in HTML.
function emailHtml(title: string, intro: string, button: string, link: string, notes: string[]) {
  const font = "font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#0a0b0e"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0b0e" style="background:#0a0b0e"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px">
<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="https://matchedbtracker.com/icon-192.png?v=3" width="34" height="34" alt="" style="display:block;border-radius:10px"></td><td style="${font}padding-left:10px;font-size:20px;font-weight:800;letter-spacing:-.6px;color:#ffffff">Profit<span style="color:#ff4a3d">Lab</span></td></tr></table></td></tr>
<tr><td bgcolor="#15171c" style="${font}background:#15171c;border:1px solid #292d35;border-radius:22px;padding:30px 26px">
<div style="font-size:24px;line-height:1.25;font-weight:800;letter-spacing:-.6px;color:#f6f7f9">${title}</div>
<div style="font-size:16px;line-height:1.6;color:#d9dce1;padding:12px 0 24px">${intro}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#f1f3f6" style="background:#f1f3f6;border-radius:14px"><a href="${esc(link)}" style="${font}display:block;padding:16px 20px;font-size:16px;font-weight:700;color:#0b0c0e;text-decoration:none">${button}</a></td></tr></table>
${notes.map((n, i) => `<div style="font-size:14px;line-height:1.6;color:#aab0ba;padding-top:${i ? 12 : 24}px">${n}</div>`).join("")}
</td></tr>
<tr><td style="${font}padding:20px 6px 0;font-size:13px;line-height:1.6;color:#969ca7">Please do not reply to this email, it is not monitored. Stuck? Message us on Telegram.</td></tr>
</table></td></tr></table></body></html>`;
}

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
  const text = `Hi ${name},\n\nOpen this link to choose a new password for ProfitLab:\n${link}\n\nIt works once, for one hour. Your bets and everything else in your account stay as they are.\n\nIf you didn't ask for this, ignore this email and your password stays the same.\n\nPlease do not reply to this email, it is not monitored. Stuck? Message us on Telegram.`;
  const html = emailHtml("Choose a new password", `Hi ${esc(name)}, tap the button to pick a new password for ProfitLab.`, "Choose a new password", link,
    ["The link works once, for one hour. Your bets and everything else in your account stay as they are.", "Didn't ask for this? Ignore this email and your password stays the same."]);
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `ProfitLab <${from.match(/<([^>]+)>/)?.[1] || from.trim()}>`, to: [user.email], subject: "Choose a new password", text, html }),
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
