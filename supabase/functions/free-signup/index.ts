// Supabase Edge Function: free-signup
// Public. The form on /join posts here. It saves a lead and emails the coaches. It never creates a login.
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
const MAX_PER_HOUR = 20; // stops a script flooding the Leads page and the inbox

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clean = (v: unknown, max: number) => String(v || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);

async function tellCoaches(lines: string[]) {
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
      subject: "New free sign-up waiting for approval",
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

    const name = clean(body.name, 80);
    const email = clean(body.email, 200).toLowerCase();
    const phone = clean(body.phone, 30);
    const heard = clean(body.heard, 80);
    if (!name) return json({ error: "Enter your name" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
    if (body.over18 !== true) return json({ error: "You need to be 18 or over" }, 400);

    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from("leads").select("id", { count: "exact", head: true })
      .eq("source", SOURCE).gte("created_at", since);
    if ((count || 0) >= MAX_PER_HOUR) return json({ error: "Too many sign-ups right now. Try again later." }, 429);

    // Signing up twice gets the same answer and no second lead
    const { data: already } = await admin.from("leads").select("id").eq("email", email).limit(1).maybeSingle();
    if (already) return json({ ok: true });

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

    await tellCoaches([
      "Someone signed up and is waiting for approval.",
      "Name: " + name,
      "Email: " + email,
      "Phone: " + (phone || "not given"),
      "Heard of us: " + (heard || "not given"),
      "Open the coach dashboard, Leads tab, to create their free account.",
    ]).catch(() => {});
    return json({ ok: true });
  } catch (_e) {
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
