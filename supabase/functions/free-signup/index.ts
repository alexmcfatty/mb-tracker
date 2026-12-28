// Supabase Edge Function: free-signup
// Public. The form on /join posts here. It creates a LOCKED free account, saves a lead and emails the coaches.
// The form only asks for name and email. The account gets a random password nobody sees; when a coach approves it,
// admin-student emails a link where the person chooses their own password. (An older cached form may still send a
// password; that still works.) The account cannot be used until a coach approves it.
// The form also reports anonymous page events { event: "view" | "start" } so the Leads page can show where people drop off.
// An email that already has an account is left completely alone. Passwords are never stored here or logged.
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
const MAX_EVENTS_PER_MINUTE = 300; // anonymous counters only; stops a script filling the table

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
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    // Hidden field that people never see. Bots fill it in; pretend it worked.
    if (body.website) return json({ ok: true });

    // Anonymous counters for the Leads page: no name, email, IP or ID is stored
    const ev = String(body.event || "");
    if (ev === "view" || ev === "start") {
      const minuteAgo = new Date(Date.now() - 60_000).toISOString();
      const { count: recent } = await admin.from("join_events").select("id", { count: "exact", head: true }).gte("created_at", minuteAgo);
      if ((recent || 0) < MAX_EVENTS_PER_MINUTE) await admin.from("join_events").insert({ event: ev });
      return json({ ok: true });
    }

    const name = clean(body.name, 80);
    const email = clean(body.email, 200).toLowerCase();
    const phone = clean(body.phone, 30);
    const heard = clean(body.heard, 80);
    const chosenPassword = String(body.password || "");
    const password = chosenPassword || randomPassword();
    if (!name) return json({ error: "Enter your name" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
    if (chosenPassword && (password.length < 8 || password.length > 72)) return json({ error: "Choose a password of 8 to 72 characters" }, 400);
    if (body.over18 !== true) return json({ error: "You need to be 18 or over" }, 400);

    if (visitorOverLimit(req)) return json({ error: "Too many sign-ups right now. Try again later." }, 429);
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from("leads").select("id", { count: "exact", head: true })
      .eq("source", SOURCE).gte("created_at", since);
    if ((count || 0) >= MAX_PER_HOUR) return json({ error: "Too many sign-ups right now. Try again later." }, 429);

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: name, full_name: name },
      app_metadata: { plan: "free", pending: true, set_password: !chosenPassword },
    });
    if (createErr || !created?.user) {
      // Same answer either way, so the form can't be used to find out who has an account
      if (/already|registered|exists/i.test(createErr?.message || "")) return json({ ok: true });
      return json({ error: "Could not sign you up. Try again." }, 400);
    }
    const userId = created.user.id;
    const { error: banErr } = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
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
      notes: "Confirmed 18+." + (heard ? " Heard of us: " + heard : ""),
      created_by: "free-signup",
    });
    if (error) return json({ error: "Could not save your details. Try again." }, 500);

    const inLastHour = count || 0; // before this one
    if (inLastHour === MAX_COACH_EMAILS_PER_HOUR) {
      await tellCoaches([
        "More than " + MAX_COACH_EMAILS_PER_HOUR + " people have signed up in the last hour, so these emails are paused until it slows down.",
        "Everyone is still being saved. Open the coach dashboard, Leads tab, to approve them.",
      ], "Sign-ups are coming in fast").catch(() => {});
    } else if (inLastHour < MAX_COACH_EMAILS_PER_HOUR) await tellCoaches([
      "Someone signed up and is waiting for approval.",
      "Name: " + name,
      "Email: " + email,
      "Phone: " + (phone || "not given"),
      "Heard of us: " + (heard || "not given"),
      "Open the coach dashboard, Leads tab, and press Approve.",
    ]).catch(() => {});
    return json({ ok: true });
  } catch (_e) {
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
