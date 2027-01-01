// Supabase Edge Function: create-student
// Coach-only. Creates a student login, gives them AI coach access, and emails the welcome message.
// Called from the coach dashboard's "Add student" form.
//
// Secrets needed (Supabase dashboard > Edge Functions > Secrets):
//   RESEND_API_KEY   the API key from resend.com
//   WELCOME_FROM     the sender, e.g.  MB Tracker <welcome@matchedbtracker.com>
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// The password is only ever passed through this function to the student's email.
// It is never stored by this function and never written to the logs.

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

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// The app's look for an email: dark card, white button, ProfitLab logo. Tables and inline styles because mail apps
// ignore most other styling. Everything passed in except the link must already be safe to put in HTML.
function emailHtml(title: string, intro: string, button: string, link: string, notes: string[], above = "", below = "") {
  const font = "font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#0a0b0e"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0b0e" style="background:#0a0b0e"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px">
<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="https://matchedbtracker.com/icon-192.png?v=3" width="34" height="34" alt="" style="display:block;border-radius:10px"></td><td style="${font}padding-left:10px;font-size:20px;font-weight:800;letter-spacing:-.6px;color:#ffffff">Profit<span style="color:#ff4a3d">Lab</span></td></tr></table></td></tr>
<tr><td bgcolor="#15171c" style="${font}background:#15171c;border:1px solid #292d35;border-radius:22px;padding:30px 26px">
<div style="font-size:24px;line-height:1.25;font-weight:800;letter-spacing:-.6px;color:#f6f7f9">${title}</div>
<div style="font-size:16px;line-height:1.6;color:#d9dce1;padding:12px 0 24px">${intro}</div>${above}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#f1f3f6" style="background:#f1f3f6;border-radius:14px"><a href="${esc(link)}" style="${font}display:block;padding:16px 20px;font-size:16px;font-weight:700;color:#0b0c0e;text-decoration:none">${button}</a></td></tr></table>
${below}${notes.map((n, i) => `<div style="font-size:14px;line-height:1.6;color:#aab0ba;padding-top:${i ? 12 : 24}px">${n}</div>`).join("")}
</td></tr>
<tr><td style="${font}padding:20px 6px 0;font-size:13px;line-height:1.6;color:#969ca7">Please do not reply to this email, it is not monitored. Stuck? Message us on Telegram.</td></tr>
</table></td></tr></table></body></html>`;
}

// The box with someone's login in it
function loginBox(email: string, password: string, label = "Password") {
  const row = (k: string, v: string) => `<div style="font-size:13px;color:#969ca7;padding-top:12px">${k}</div><div style="font-size:16px;font-weight:700;color:#f6f7f9;word-break:break-all">${v}</div>`;
  return `<div style="background:#1e2128;border:1px solid #2e323b;border-radius:16px;padding:6px 18px 18px;margin:0 0 24px">${row("Website", '<a href="https://matchedbtracker.com" style="color:#f6f7f9;text-decoration:none">matchedbtracker.com</a>')}${row("Email", esc(email))}${row(label, esc(password))}</div>`;
}

const SUBJECT = "You're in: here's your login";

function freeEmail(name: string, email: string, password: string) {
  const text = `Hi ${name},\n\nYour free access is ready.\n\nWebsite: matchedbtracker.com\nEmail: ${email}\nPassword: ${password}\n\nSign in and the free walkthrough opens. Keep your login to yourself.\n\nWant the full course? Use the Book a call button inside the app. Please do not reply to this email, it is not monitored.\n\n18+ only. Only use money you can afford to lose. Gambling Help Online is free, 24/7: 1800 858 858.`;
  const html = emailHtml("Your free access is ready", `Hi ${esc(name)}, sign in and the free walkthrough opens.`, "Sign in", "https://matchedbtracker.com", [
    "Keep your login to yourself.",
    "Want the full course? Use the Book a call button inside the app.",
    "18+ only. Only use money you can afford to lose. Gambling Help Online is free, 24/7: 1800 858 858.",
  ], loginBox(email, password));
  return { subject: "Your free access", text, html };
}

const STEPS = [
  `<b style="color:#f6f7f9">Fill out your onboarding form as soon as you can.</b> <a href="https://docs.google.com/forms/d/e/1FAIpQLSckWUEbhKP9lFOHeMySxESzSlczACvr2z0-gHqWihEpyyPveQ/viewform" style="color:#7db8ff">Open the onboarding form</a>. It only takes a few minutes and we need it before your onboarding call.`,
  `<b style="color:#f6f7f9">Save it as an app on your phone.</b><br><span style="color:#aab0ba">iPhone: open the site in Safari, tap Share, then Add to Home Screen.<br>Android: open it in Chrome, tap the menu, then Install app or Add to home screen.<br>Laptop: in Chrome, click the install icon at the right of the address bar.</span>`,
  `<b style="color:#f6f7f9">Sign in</b> with the email and password above.`,
  `<b style="color:#f6f7f9">Watch this video first:</b> <a href="https://www.youtube.com/watch?v=Ly0eq77XRkA" style="color:#7db8ff">How to Use the Tracker</a>. It's also in the Learn tab of the app.`,
  `<b style="color:#f6f7f9">Download Telegram:</b> <a href="https://telegram.org/apps" style="color:#7db8ff">telegram.org/apps</a>. We'll add you to the group on your onboarding call.`,
  `<b style="color:#f6f7f9">Say hi to the AI coach</b> in the app. It will help you work out your bankroll and your unit size.`,
  `<b style="color:#f6f7f9">Your first checkpoint (CP1):</b> open TAB, Bet365 and Neds, and set up Betfair with about $300 to $500 in it. Don't sign up to any other bookies yet. They unlock at later checkpoints.`,
];
function welcomeHtml(name: string, email: string, password: string) {
  const steps = `<div style="font-size:18px;font-weight:800;color:#f6f7f9;padding:30px 0 2px">Your first steps</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${STEPS.map((s, i) =>
    `<tr><td valign="top" width="34" style="padding-top:16px"><div style="width:24px;height:24px;border-radius:12px;background:#2b2f37;color:#ffffff;font-size:13px;line-height:24px;font-weight:800;text-align:center">${i + 1}</div></td><td style="padding-top:16px;font-size:15px;line-height:1.6;color:#d9dce1">${s}</td></tr>`).join("")}</table><div style="font-size:18px;font-weight:800;color:#f6f7f9;padding:30px 0 0">Good to know</div>`;
  return emailHtml(`Welcome aboard, ${esc(name)}`, "Your ProfitLab tracker is ready. Here's your login.", "Open the tracker", "https://matchedbtracker.com", [
    "Keep your login to yourself. Don't share it with anyone.",
    "Matched betting isn't fully risk-free and results build over time. Only use money you can afford to lose.",
    "If betting ever stops feeling in your control, Gambling Help Online is free and open 24/7 on 1800 858 858.",
    "Stuck on anything? Ask us on your onboarding call or in Telegram.",
  ], loginBox(email, password), steps);
}

function welcomeText(name: string, email: string, password: string) {
  return `Welcome aboard, ${name}!

Your login for the tracker:
Website: matchedbtracker.com
Email: ${email}
Password: ${password}

Keep this to yourself and don't share your login with anyone.

Your first steps:

1. Fill out your onboarding form as soon as you can. It only takes a few minutes and we need it before your onboarding call.
   https://docs.google.com/forms/d/e/1FAIpQLSckWUEbhKP9lFOHeMySxESzSlczACvr2z0-gHqWihEpyyPveQ/viewform
2. Save it as an app on your phone.
   iPhone: open matchedbtracker.com in Safari, tap Share, then Add to Home Screen.
   Android: open it in Chrome, tap the menu, then Install app or Add to home screen.
   Laptop: in Chrome, click the install icon at the right of the address bar.
3. Sign in with the email and password above.
4. Watch this video first: How to Use the Tracker
   https://www.youtube.com/watch?v=Ly0eq77XRkA
   It's also in the Learn tab of the app.
5. Download Telegram: https://telegram.org/apps
   We'll add you to the group on your onboarding call.
6. Say hi to the AI coach in the app. It will help you work out your bankroll and your unit size.
7. Your first checkpoint (CP1): open TAB, Bet365 and Neds, and set up Betfair with about $300 to $500 in it. Don't sign up to any other bookies yet. They unlock at later checkpoints.

Good to know:
- Matched betting isn't fully risk-free and results build over time. Only use money you can afford to lose.
- If betting ever stops feeling in your control, Gambling Help Online is free and open 24/7 on 1800 858 858.

Stuck on anything? Ask us on your onboarding call or in Telegram.`;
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

    // 2. Check what was sent.
    const body = await req.json().catch(() => ({}));
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const free = body.free === true;
    if (!name || name.length > 80) return json({ error: "Enter a name (up to 80 characters)" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
      return json({ error: "Enter a valid email address" }, 400);
    }
    if (password.length < 8 || password.length > 72) {
      return json({ error: "Password must be 8 to 72 characters" }, 400);
    }

    // 3. Create the login (already confirmed, so they can sign in straight away).
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: name, full_name: name },
      // only the server can set app_metadata, so a student cannot change their own plan
      app_metadata: free ? { plan: "free" } : {},
    });
    if (createErr || !created?.user) {
      const msg = createErr?.message || "Could not create the user";
      const exists = /already|registered|exists/i.test(msg);
      return json({ error: exists ? "That email already has an account" : msg }, exists ? 409 : 500);
    }
    const userId = created.user.id;

    // 4. Give them AI coach access, with their name. If this fails, undo the login so nothing is half-made.
    // Free accounts get no AI coach; they are listed in free_users so the dashboard keeps them apart.
    const { error: accessErr } = free
      ? await admin.from("free_users").insert({ user_id: userId })
      : await admin.from("ai_access").insert({ user_id: userId, name, granted_at: new Date().toISOString() });
    if (accessErr) {
      await admin.auth.admin.deleteUser(userId);
      return json({ error: "Could not set up the account: " + accessErr.message }, 500);
    }

    // 5. Send the welcome email.
    let emailSent = false;
    let emailError: string | null = null;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("WELCOME_FROM");
    if (!resendKey || !from) {
      emailError = "Email is not set up yet (missing RESEND_API_KEY or WELCOME_FROM)";
    } else {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: `ProfitLab <${from.match(/<([^>]+)>/)?.[1] || from.trim()}>`,
          to: [email],
          ...(free ? freeEmail(name, email, password) : {
            subject: SUBJECT,
            html: welcomeHtml(name, email, password),
            text: welcomeText(name, email, password),
          }),
        }),
      });
      if (resp.ok) {
        emailSent = true;
      } else {
        const detail = await resp.json().catch(() => ({}));
        emailError = detail?.message || `Email provider error ${resp.status}`;
      }
    }

    return json({ ok: true, userId, emailSent, emailError });
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
});
