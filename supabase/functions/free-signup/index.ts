// Supabase Edge Function: free-signup
// Public. The form on /join posts here. It creates a free account, saves a lead and emails the coaches.
// The form only asks for name and email. The account gets a random password nobody sees, and the person chooses their own
// from an emailed link, which also proves the address is theirs.
// Who gets that link is the coaches' choice (coach_settings "free_instant", the switch on the Leads page):
//   on   the link is emailed straight away
//   off  the account is locked until a coach presses Approve, and admin-student emails the link then
// The public pages also report anonymous events { event: "land" | "view" | "start", source, page } so the Leads page can
// show where people come from and where they drop off.
// Someone who signs up twice gets the same answer on screen, and if their free account is open, a fresh link by email.
// Full accounts are left completely alone. Passwords are never stored here or logged.
//
// Secrets: RESEND_API_KEY and WELCOME_FROM (already used by create-student).
//   SIGNUP_NOTIFY_TO  optional, who gets told about new sign-ups. Defaults to everyone in coach_users.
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

const SOURCE = "Free sign-up";
const MAX_EVENTS_PER_MINUTE = 1500; // anonymous counters only; stops a script filling the table

function randomPassword() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, "x");
}
// Sign-ups allowed in an hour. One visitor hits their own limit long before the site-wide one, so a busy hour from a
// popular video gets through. The visitor limit is loose because phones on one mobile network can share an address.
const MAX_PER_HOUR = 500;
const MAX_PER_VISITOR_PER_HOUR = 30;
const MAX_COACH_EMAILS_PER_HOUR = 20; // after this, coaches get one "there are more" email instead of one each

// Counted in memory only, so addresses are never saved. A restart of the function clears it; MAX_PER_HOUR still holds.
const visitorHits = new Map<string, number[]>();
function visitorOverLimit(req: Request) {
  // The first two are set by the network in front of us. A visitor can make up the start of x-forwarded-for, so it's the last resort.
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0]).trim();
  if (!ip) return false;
  const hourAgo = Date.now() - 3600_000;
  if (visitorHits.size > 5000) for (const [k, v] of visitorHits) if (v[v.length - 1] < hourAgo) visitorHits.delete(k);
  const hits = (visitorHits.get(ip) || []).filter((t) => t > hourAgo);
  if (hits.length >= MAX_PER_VISITOR_PER_HOUR) return true;
  hits.push(Date.now());
  visitorHits.set(ip, hits);
  return false;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Anyone can type any name next to anyone's email, so a name that goes in an email is a first name and nothing else: no links, no message
const firstName = (v: string) => {
  const w = v.trim().split(/\s+/)[0] || "";
  return /^[\p{L}\p{M}'’-]{1,20}$/u.test(w) ? w : "there";
};
const clean = (v: unknown, max: number) => String(v || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

async function tellCoaches(lines: string[], subject = "New free sign-up waiting for approval") {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("WELCOME_FROM");
  if (!key || !from) return;
  let to = (Deno.env.get("SIGNUP_NOTIFY_TO") || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!to.length) {
    const { data } = await admin.from("coach_users").select("email");
    to = (data || []).map((r: { email: string }) => r.email);
  }
  if (!to.length) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to,
      subject,
      text: lines.join("\n"),
      html: lines.map((l) => `<p style="margin:4px 0;font-family:Arial">${esc(l)}</p>`).join(""),
    }),
  });
}

// The app's look for an email. The same function is in admin-student, create-student, forgot-password and offers-invite.
function emailHtml(title: string, intro: string, button: string, link: string, notes: string[]) {
  const font = "font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#0a0b0e"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0b0e" style="background:#0a0b0e"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px">
<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="https://matchedbtracker.com/icon-192.png?v=3" width="34" height="34" alt="" style="display:block;border-radius:10px"></td><td style="${font}padding-left:10px;font-size:20px;font-weight:800;letter-spacing:-.6px;color:#ffffff">Profit<span style="color:#ff4a3d">Lab</span></td></tr></table></td></tr>
<tr><td bgcolor="#15171c" style="${font}background:#15171c;border:1px solid #292d35;border-radius:22px;padding:30px 26px">
<div style="font-size:24px;line-height:1.25;font-weight:800;letter-spacing:-.6px;color:#f6f7f9">${title}</div>
<div style="font-size:16px;line-height:1.6;color:#d9dce1;padding:12px 0 24px">${intro}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#f1f3f6" style="background:#f1f3f6;border-radius:14px"><a href="${link}" style="${font}display:block;padding:16px 20px;font-size:16px;font-weight:700;color:#0b0c0e;text-decoration:none">${button}</a></td></tr></table>
${notes.map((n, i) => `<div style="font-size:14px;line-height:1.6;color:#aab0ba;padding-top:${i ? 12 : 24}px">${n}</div>`).join("")}
</td></tr>
<tr><td style="${font}padding:20px 6px 0;font-size:13px;line-height:1.6;color:#969ca7">Please do not reply to this email, it is not monitored. Stuck on a step? Tap "Stuck? Get help" in the course.</td></tr>
</table></td></tr></table></body></html>`;
}

async function instantOn() {
  const { data } = await admin.from("coach_settings").select("value").eq("key", "free_instant").maybeSingle();
  return (data?.value as { on?: boolean } | null)?.on === true;
}

// Emails the link that lets them choose a password and start. It opens our own page and is only used up when they press
// the button there, because some mail apps open links first to check them.
async function sendStartLink(name: string, email: string) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("WELCOME_FROM");
  if (!key || !from) throw new Error("Email is not set up");
  const { data: gl, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  const token = gl?.properties?.hashed_token;
  if (error || !token) throw new Error("Could not make the link: " + (error?.message || "no link"));
  const link = "https://matchedbtracker.com/reset/#new=1&t=" + encodeURIComponent(token);
  name = firstName(name);
  const note = "18+ only. Profit is not guaranteed. Only use money you can afford to lose. Gambling Help Online is free, 24/7: 1800 858 858.";
  const text = `Hi ${name},\n\nYour free course is ready. Open this link to choose a password and start:\n${link}\n\nThe link works once, for one hour. If it has run out, get a new one at matchedbtracker.com/reset/\n\nDidn't sign up? Ignore this email.\n\n${note}`;
  const html = emailHtml("Your free course is ready", `Hi ${esc(name)}, choose a password and you're in.`, "Start the course", link, [
    `The link works once, for one hour. If it has run out, <a href="https://matchedbtracker.com/reset/" style="color:#f6f7f9">get a new one here</a>. Didn't sign up? Ignore this email.`, note]);
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `ProfitLab <${from.match(/<([^>]+)>/)?.[1] || from.trim()}>`, to: [email], subject: "Your free course is ready", text, html }),
  });
  if (!resp.ok) throw new Error("The email did not send: " + ((await resp.json().catch(() => ({})))?.message || resp.status));
}
const trouble = (reason: string) =>
  admin.from("coach_alert_log").insert({ key: `trouble:signup:${crypto.randomUUID()}`, note: reason.slice(0, 300) });

// Someone who already has a free account: let them in if they may be, otherwise leave them waiting
async function signedUpBefore(email: string, instant: boolean) {
  const { data: row } = await admin.from("free_users").select("user_id").eq("email", email).limit(1).maybeSingle();
  if (!row) return;
  const { data } = await admin.auth.admin.getUserById(row.user_id);
  const u = data?.user as (typeof data.user & { banned_until?: string | null }) | undefined;
  if (!u || u.app_metadata?.plan !== "free") return;
  const pending = u.app_metadata?.pending === true;
  const locked = !!u.banned_until && new Date(u.banned_until).getTime() > Date.now();
  if (locked && !(pending && instant)) return; // still waiting for a coach, or blocked by one
  if (u.recovery_sent_at && Date.now() - new Date(u.recovery_sent_at).getTime() < 5 * 60_000) return;
  if (locked) {
    const { error } = await admin.auth.admin.updateUserById(u.id, { ban_duration: "none", app_metadata: { plan: "free", pending: false } });
    if (error) throw new Error(error.message);
    const { data: lead } = await admin.from("leads").select("id,notes").eq("email", email).eq("source", SOURCE).limit(1).maybeSingle();
    if (lead && !/Approved/.test(lead.notes || "")) await admin.from("leads").update({ notes: ((lead.notes || "") + " Approved.").trim() }).eq("id", lead.id);
  }
  await sendStartLink(String(u.user_metadata?.display_name || "there"), email);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    // Hidden field that people never see. Bots fill it in; pretend it worked.
    if (body.website) return json({ ok: true });

    // Anonymous counters for the Leads page: no name, email, IP or ID is stored
    const ev = String(body.event || "");
    if (ev === "land" || ev === "view" || ev === "start") {
      const tag = (v: unknown, max: number) => String(v || "").toLowerCase().replace(/[^a-z0-9 _-]/g, "").trim().slice(0, max) || null;
      const minuteAgo = new Date(Date.now() - 60_000).toISOString();
      const { count: recent } = await admin.from("join_events").select("id", { count: "exact", head: true }).gte("created_at", minuteAgo);
      if ((recent || 0) < MAX_EVENTS_PER_MINUTE) await admin.from("join_events").insert({ event: ev, source: tag(body.source, 40), page: tag(body.page, 20) });
      return json({ ok: true, ...(ev === "view" ? { instant: await instantOn() } : {}) });
    }

    const name = clean(body.name, 80);
    const email = clean(body.email, 200).toLowerCase();
    const phone = clean(body.phone, 30);
    const heard = clean(body.heard, 80);
    if (!name) return json({ error: "Enter your name" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
    if (body.over18 !== true) return json({ error: "You need to be 18 or over" }, 400);

    if (visitorOverLimit(req)) return json({ error: "Too many sign-ups right now. Try again later." }, 429);
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from("leads").select("id", { count: "exact", head: true })
      .eq("source", SOURCE).gte("created_at", since);
    if ((count || 0) >= MAX_PER_HOUR) return json({ error: "Too many sign-ups right now. Try again later." }, 429);

    const instant = await instantOn();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: randomPassword(), // never one from the request, or someone could open an account on another person's email and keep the password
      email_confirm: true,
      user_metadata: { display_name: name, full_name: name },
      app_metadata: { plan: "free", pending: !instant, set_password: true },
    });
    if (createErr || !created?.user) {
      // Same answer either way, so the form can't be used to find out who has an account
      if (/already|registered|exists/i.test(createErr?.message || "")) {
        await signedUpBefore(email, instant).catch((e) => trouble((e as Error).message));
        return json({ ok: true, instant });
      }
      return json({ error: "Could not sign you up. Try again." }, 400);
    }
    const userId = created.user.id;
    const { error: banErr } = instant ? { error: null } : await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    const { error: freeErr } = banErr ? { error: banErr } : await admin.from("free_users").insert({ user_id: userId, email });
    if (banErr || freeErr) {
      await admin.auth.admin.deleteUser(userId); // never leave an unlocked or untracked account behind
      return json({ error: "Could not sign you up. Try again." }, 500);
    }

    const { data: already } = await admin.from("leads").select("id").eq("email", email).limit(1).maybeSingle();
    if (already) await admin.from("leads").delete().eq("email", email).eq("source", SOURCE).eq("status", "New");

    const { error } = await admin.from("leads").insert({
      name,
      email,
      phone: phone || null,
      source: SOURCE,
      status: "New",
      notes: "Confirmed 18+." + (heard ? " Heard of us: " + heard + "." : "") + (instant ? " Approved." : ""),
      created_by: "free-signup",
    });
    if (error) return json({ error: "Could not save your details. Try again." }, 500);

    if (instant) {
      try { await sendStartLink(name, email); } catch (e) {
        await trouble((e as Error).message);
        return json({ error: "You're signed up, but the email didn't send. Wait a few minutes, then get a new link at matchedbtracker.com/reset" }, 502);
      }
    }

    const inLastHour = count || 0; // before this one
    if (inLastHour === MAX_COACH_EMAILS_PER_HOUR) {
      await tellCoaches([
        "More than " + MAX_COACH_EMAILS_PER_HOUR + " people have signed up in the last hour, so these emails are paused until it slows down.",
        "Everyone is still being saved. Open the coach dashboard, Leads tab, to see them.",
      ], "Sign-ups are coming in fast").catch(() => {});
    } else if (inLastHour < MAX_COACH_EMAILS_PER_HOUR) await tellCoaches([
      instant ? "Someone signed up for the free course. They have been emailed a link to start." : "Someone signed up and is waiting for approval.",
      "Name: " + name,
      "Email: " + email,
      "Phone: " + (phone || "not given"),
      "Heard of us: " + (heard || "not given"),
      instant ? "Nothing to do. You can follow their progress on the Leads tab." : "Open the coach dashboard, Leads tab, and press Approve.",
    ], instant ? "New free course sign-up" : undefined).catch(() => {});
    return json({ ok: true, instant }); // exactly what an email we already know gets
  } catch (_e) {
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
