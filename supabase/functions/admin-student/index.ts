// Supabase Edge Function: admin-student
// Coach-only. Account admin for one student, called from the coach dashboard's student profile:
//   status          who they are: AI coach on/off, login disabled, signed up, last sign-in
//   set_ai_access   { enabled }   turn the AI coach on or off for them
//   set_disabled    { disabled }  block or allow their login (their data is kept)
//   reset_password  { password, email_it }  set a new password, optionally email it to them
//   upgrade         turn a free account into a full one (same login, same data, AI coach on) and email them
//
// Secrets (only needed for emailing a new password; the same two create-student uses):
//   RESEND_API_KEY, WELCOME_FROM
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Never acts on a coach account or on the caller. Passwords only pass through to the student's
// email; they are never stored by this function and never written to the logs.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN_FOREVER = "876000h"; // about 100 years; "none" lifts it

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function sendPasswordEmail(name: string, email: string, password: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("WELCOME_FROM");
  if (!resendKey || !from) {
    return { emailSent: false, emailError: "Email is not set up yet (missing RESEND_API_KEY or WELCOME_FROM)" };
  }
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#EEF1F5;font-family:Arial,Helvetica,sans-serif;color:#14213D">
<div style="max-width:560px;margin:0 auto;padding:16px"><div style="background:#ffffff;border-radius:12px;padding:28px;line-height:1.55">
<h1 style="margin:0 0 8px;font-size:22px">Hi ${esc(name)}, here's your new password</h1>
<p style="margin:0 0 16px;color:#4A5A75">Your password for the matched betting tracker has been reset.</p>
<div style="background:#E6F6F4;border:1px solid #0E9F8E;border-radius:10px;padding:14px 18px;margin:0 0 16px">
<table style="font-size:15px" cellpadding="3">
<tr><td style="color:#4A5A75">Website</td><td><a href="https://matchedbtracker.com" style="color:#0A7F71">matchedbtracker.com</a></td></tr>
<tr><td style="color:#4A5A75">Email</td><td><b>${esc(email)}</b></td></tr>
<tr><td style="color:#4A5A75">New password</td><td><b>${esc(password)}</b></td></tr>
</table></div>
<p style="font-size:13px;color:#4A5A75;margin:0">Keep this to yourself. Stuck? Message us on Telegram.</p>
</div></div></body></html>`;
  const text = `Hi ${name},\n\nYour password for the matched betting tracker has been reset.\n\nWebsite: matchedbtracker.com\nEmail: ${email}\nNew password: ${password}\n\nKeep this to yourself. Stuck? Message us on Telegram.`;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: "Your new password", html, text }),
  });
  if (resp.ok) return { emailSent: true, emailError: null };
  const detail = await resp.json().catch(() => ({}));
  return { emailSent: false, emailError: detail?.message || `Email provider error ${resp.status}` };
}

async function sendApprovedEmail(name: string, email: string, setupLink?: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("WELCOME_FROM");
  if (!resendKey || !from) return { emailSent: false, emailError: "Email is not set up yet" };
  const link = setupLink || "https://matchedbtracker.com/?signin=" + encodeURIComponent(email);
  const note = "18+ only. Only use money you can afford to lose. Gambling Help Online is free, 24/7: 1800 858 858.";
  const text = setupLink
    ? `Hi ${name},\n\nYou're approved. Open this link to choose your password and start:\n${link}\n\nThe link stops working after a while. If it has expired, message us and we will send a new one. Next time, sign in at matchedbtracker.com with this email and your password.\n\nPlease do not reply to this email, it is not monitored.\n\n${note}`
    : `Hi ${name},\n\nYou're approved. Sign in with this email and the password you chose:\n${link}\n\nPlease do not reply to this email, it is not monitored.\n\n${note}`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#14213D"><p>Hi ${esc(name)},</p><p>${setupLink ? "You're approved. Choose your password to start." : "You're approved. Sign in with this email and the password you chose."}</p><p><a href="${esc(link)}" style="background:#0b0c0e;color:#ffffff;text-decoration:none;padding:14px 26px;font-weight:bold;display:inline-block">${setupLink ? "Choose password and start" : "Sign in to start"}</a></p>${setupLink ? "<p style=\"font-size:13px;color:#4A5A75\">The link stops working after a while. If it has expired, message us and we will send a new one. Next time, sign in at matchedbtracker.com with this email and your password.</p>" : ""}<p style="font-size:12px;color:#4A5A75">Please do not reply to this email, it is not monitored.<br>${note}</p></div>`;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: "You're approved", text, html }),
  });
  if (resp.ok) return { emailSent: true, emailError: null };
  const detail = await resp.json().catch(() => ({}));
  return { emailSent: false, emailError: detail?.message || `Email provider error ${resp.status}` };
}

// Approval email. Accounts made on the two-field form get a link to choose their own password; older ones sign in as before.
async function approvalEmail(user: { user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> }, email: string, forceLink = false) {
  const name = String(user.user_metadata?.display_name || "there");
  let setupLink: string | undefined;
  if (forceLink || user.app_metadata?.set_password === true) {
    const { data: gl, error: glErr } = await admin.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo: "https://matchedbtracker.com/" },
    });
    const href = gl?.properties?.action_link;
    if (glErr || !href) return { emailSent: false, emailError: "Approved, but could not make the password link: " + (glErr?.message || "no link") };
    setupLink = href;
  }
  return await sendApprovedEmail(name, email, setupLink);
}

async function sendUpgradeEmail(name: string, email: string, setupLink?: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("WELCOME_FROM");
  if (!resendKey || !from) return { emailSent: false, emailError: "Email is not set up yet" };
  const link = setupLink || "https://matchedbtracker.com/?signin=" + encodeURIComponent(email);
  const note = "18+ only. Only use money you can afford to lose. Gambling Help Online is free, 24/7: 1800 858 858.";
  // Someone who has not chosen a password yet gets a one-time link that opens the choose-a-password box
  const loginLine = setupLink
    ? "Open the link below to choose your password. You will need it to sign in from now on."
    : "Your login is the same as before.";
  const text = `Hi ${name},\n\nYou're upgraded to Premium.\n\n${loginLine} Close the app and open it again, then sign in and you'll see the full tracker (Dashboard, Log Bet, Bonuses, Data and Balances) and your AI coach. Everything you logged in the free walkthrough is kept.\n\nThe videos in the Learn tab and your AI coach take you through the course checkpoints, and we keep an eye on your progress.\n\n${setupLink ? "Choose your password" : "Sign in"}: ${link}\n\nStuck? Message us on Telegram. Please do not reply to this email, it is not monitored.\n\n${note}`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#14213D"><p>Hi ${esc(name)},</p><p><b>You're upgraded to Premium.</b></p><p>${loginLine} Close the app and open it again, then sign in and you'll see the full tracker (Dashboard, Log Bet, Bonuses, Data and Balances) and your AI coach. Everything you logged in the free walkthrough is kept.</p><p>The videos in the Learn tab and your AI coach take you through the course checkpoints, and we keep an eye on your progress.</p><p><a href="${esc(link)}" style="background:#0b0c0e;color:#ffffff;text-decoration:none;padding:14px 26px;font-weight:bold;display:inline-block">${setupLink ? "Choose password" : "Sign in"}</a></p><p style="font-size:12px;color:#4A5A75">Stuck? Message us on Telegram. Please do not reply to this email, it is not monitored.<br>${note}</p></div>`;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: "You're upgraded to Premium", text, html }),
  });
  if (resp.ok) return { emailSent: true, emailError: null };
  const detail = await resp.json().catch(() => ({}));
  return { emailSent: false, emailError: detail?.message || `Email provider error ${resp.status}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    // 1. Who is calling? Only people listed in coach_users may use this.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    const caller = u?.user;
    if (!caller?.email) return json({ error: "Not logged in" }, 401);
    const { data: coach } = await admin
      .from("coach_users").select("email")
      .in("email", [caller.email, caller.email.toLowerCase()]).limit(1).maybeSingle();
    if (!coach) return json({ error: "Not authorised as coach" }, 403);

    // 2. Which student, and what to do?
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    // Approving a free sign-up is looked up by email, from the Leads tab
    if (action === "approve") {
      const email = String(body.email || "").trim().toLowerCase();
      const { data: row } = await admin.from("free_users").select("user_id").eq("email", email).limit(1).maybeSingle();
      if (!row) return json({ error: "NO_ACCOUNT" }, 404);
      const { data: found } = await admin.auth.admin.getUserById(row.user_id);
      if (!found?.user || found.user.app_metadata?.plan !== "free") return json({ error: "NO_ACCOUNT" }, 404);
      const { error } = await admin.auth.admin.updateUserById(row.user_id, { ban_duration: "none", app_metadata: { plan: "free", pending: false } });
      if (error) return json({ error: "Could not approve: " + error.message }, 500);
      return json({ ok: true, ...(await approvalEmail(found.user, email)) });
    }
    // Fresh password link for someone already approved (the first one expires)
    if (action === "resend_setup") {
      const email = String(body.email || "").trim().toLowerCase();
      const { data: row } = await admin.from("free_users").select("user_id").eq("email", email).limit(1).maybeSingle();
      if (!row) return json({ error: "NO_ACCOUNT" }, 404);
      const { data: found } = await admin.auth.admin.getUserById(row.user_id);
      if (!found?.user || found.user.app_metadata?.plan !== "free") return json({ error: "NO_ACCOUNT" }, 404);
      if (found.user.app_metadata?.pending === true) return json({ error: "Approve them first" }, 400);
      return json({ ok: true, ...(await approvalEmail(found.user, email, true)) });
    }
    const userId = String(body.user_id || "");
    if (!UUID.test(userId)) return json({ error: "Bad student id" }, 400);

    const { data: t, error: tErr } = await admin.auth.admin.getUserById(userId);
    const target = t?.user;
    if (tErr || !target) return json({ error: "Student not found" }, 404);
    const targetEmail = (target.email || "").toLowerCase();

    // 3. Never act on a coach account or on yourself.
    const { data: targetCoach } = await admin
      .from("coach_users").select("email")
      .in("email", [target.email || "", targetEmail]).limit(1).maybeSingle();
    if (targetCoach || target.id === caller.id) {
      return json({ error: "That is a coach account, so it can't be changed here" }, 403);
    }

    const displayName = String(target.user_metadata?.display_name || target.user_metadata?.full_name || targetEmail || "Student");

    // 4. Do it.
    if (action === "status") {
      const { data: ai } = await admin.from("ai_access").select("user_id").eq("user_id", userId).maybeSingle();
      const bannedUntil = (target as { banned_until?: string | null }).banned_until;
      return json({
        ok: true,
        ai_access: !!ai,
        disabled: !!bannedUntil && new Date(bannedUntil).getTime() > Date.now(),
        created_at: target.created_at || null,
        last_sign_in_at: target.last_sign_in_at || null,
      });
    }

    if (action === "set_ai_access") {
      if (typeof body.enabled !== "boolean") return json({ error: "Say whether to turn it on or off" }, 400);
      if (body.enabled) {
        const { data: existing } = await admin.from("ai_access").select("user_id").eq("user_id", userId).maybeSingle();
        if (!existing) {
          const { error } = await admin.from("ai_access").insert({ user_id: userId, name: displayName, granted_at: new Date().toISOString() });
          if (error) return json({ error: "Could not turn the AI coach on: " + error.message }, 500);
        }
      } else {
        const { error } = await admin.from("ai_access").delete().eq("user_id", userId);
        if (error) return json({ error: "Could not turn the AI coach off: " + error.message }, 500);
      }
      return json({ ok: true, ai_access: body.enabled });
    }

    if (action === "upgrade") {
      const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { plan: "full" } });
      if (error) return json({ error: "Could not upgrade: " + error.message }, 500);
      await admin.from("free_users").delete().eq("user_id", userId);
      const { data: existing } = await admin.from("ai_access").select("user_id").eq("user_id", userId).maybeSingle();
      if (!existing) {
        const { error: aiErr } = await admin.from("ai_access").insert({ user_id: userId, name: displayName, granted_at: new Date().toISOString() });
        if (aiErr) return json({ error: "Upgraded, but could not turn the AI coach on: " + aiErr.message }, 500);
      }
      // Tell them what they have now. The upgrade has already happened, so an email problem is only reported.
      let setupLink: string | undefined;
      if (targetEmail && target.app_metadata?.set_password === true && !target.user_metadata?.password_set) {
        const { data: gl } = await admin.auth.admin.generateLink({ type: "recovery", email: targetEmail, options: { redirectTo: "https://matchedbtracker.com/" } });
        setupLink = gl?.properties?.action_link || undefined;
      }
      const mail = targetEmail ? await sendUpgradeEmail(displayName, targetEmail, setupLink) : { emailSent: false, emailError: "No email address on file" };
      return json({ ok: true, ...mail });
    }

    if (action === "set_disabled") {
      if (typeof body.disabled !== "boolean") return json({ error: "Say whether to block or allow the login" }, 400);
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: body.disabled ? BAN_FOREVER : "none" });
      if (error) return json({ error: "Could not change the login: " + error.message }, 500);
      return json({ ok: true, disabled: body.disabled });
    }

    if (action === "reset_password") {
      const password = String(body.password || "");
      if (password.length < 8 || password.length > 72) return json({ error: "Password must be 8 to 72 characters" }, 400);
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      if (error) return json({ error: "Could not reset the password: " + error.message }, 500);
      let emailSent = false;
      let emailError: string | null = null;
      if (body.email_it === true) {
        if (!targetEmail) {
          emailError = "That student has no email address on file";
        } else {
          ({ emailSent, emailError } = await sendPasswordEmail(displayName, targetEmail, password));
        }
      }
      return json({ ok: true, emailSent, emailError });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
});
