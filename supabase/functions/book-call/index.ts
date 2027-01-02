// Supabase Edge Function: book-call
// Our own call booking, for the page at /book/. Tables: supabase/call_booking.sql. Schedule: supabase/call_booking_cron.sql.
//
// Three kinds of caller:
//   1. The booking page, open to anyone: slots, book. With the private link from their email: get, move, cancel, confirm.
//   2. The schedule, every 5 minutes: remind. Open but harmless: each message can only ever be sent once.
//   3. A signed-in coach, from the dashboard: coach_status, coach_feed, coach_outcome, coach_cancel, coach_samples.
//
// Secrets, all in use already: RESEND_API_KEY, WELCOME_FROM, TELEGRAM_BOT_TOKEN.
// Text reminders also need CLICKSEND_USER and CLICKSEND_KEY, and "Email and text" picked in the settings. Without them, no texts.
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { at, calendarFile, type Coach, DAY, freeTimes, goodZone, HOME, HOUR, MIN, readCalendar, readSettings, type Settings, type Span } from "./times.ts";
import { type Booking, coachMail, coachText, firstName, type Kind, type Mail, mailFor, mobile, textFor, STAGES } from "./messages.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const MAX_PER_HOUR = 20, MAX_PER_VISITOR_PER_HOUR = 5, MAX_OPEN_PER_EMAIL = 2;
const TAKEN = "Someone just took that time. Pick another one.";
class Oops extends Error { constructor(m: string, public status = 400, public code = "") { super(m); } }
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
const ok = <T>(r: { data: T; error: { message: string; code?: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };

// Counted in memory only, so addresses are never saved
const visits = new Map<string, number[]>();
function tooMany(req: Request) {
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0]).trim();
  if (!ip) return false;
  const since = Date.now() - HOUR;
  if (visits.size > 5000) visits.clear();
  const h = (visits.get(ip) || []).filter((t) => t > since);
  if (h.length >= MAX_PER_VISITOR_PER_HOUR) return true;
  visits.set(ip, [...h, Date.now()]);
  return false;
}

async function settings(): Promise<Settings> {
  return readSettings(ok(await admin.from("coach_settings").select("value").eq("key", "booking").maybeSingle())?.value);
}

// ── Sending ──
async function email(to: string, m: Mail, ics?: { text: string; method: string }) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("WELCOME_FROM");
  if (!key || !from) throw new Error("Email is not set up");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `ProfitLab <${sender()}>`, to: [to], ...m,
      ...(ics ? { attachments: [{ filename: "call.ics", content: btoa(String.fromCharCode(...new TextEncoder().encode(ics.text))), content_type: `text/calendar; charset=utf-8; method=${ics.method}` }] } : {}),
    }),
  });
  if (!r.ok) throw new Error("The email did not send: " + ((await r.json().catch(() => ({})))?.message || r.status));
}
const sender = () => { const f = Deno.env.get("WELCOME_FROM") || ""; return f.match(/<([^>]+)>/)?.[1] || f.trim(); };
type Tg = Record<string, { chat_id?: number; code?: string }>;
const tgChats = async () => (ok(await admin.from("coach_settings").select("value").eq("key", "booking_tg").maybeSingle())?.value || {}) as Tg;
const tgSave = async (v: Tg) => ok(await admin.from("coach_settings").upsert({ key: "booking_tg", value: v, updated_at: new Date().toISOString() }, { onConflict: "key" }));
async function tg(method: string, body: unknown = {}) {
  const r = await fetch(`https://api.telegram.org/bot${Deno.env.get("TELEGRAM_BOT_TOKEN")}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`telegram ${method}: ${j.description || r.status}`);
  return j.result;
}
// To the coach taking the call, and to the main alerts chat unless call alerts are off there
async function telegram(text: string, coach: string, onlyCoach = false) {
  if (!Deno.env.get("TELEGRAM_BOT_TOKEN")) return;
  const v = ok(await admin.from("coach_settings").select("value").eq("key", "alerts").maybeSingle())?.value as { chat_id?: number; on?: Record<string, boolean> } | undefined;
  const to = new Set([(await tgChats())[coach]?.chat_id, onlyCoach || v?.on?.calls === false ? 0 : v?.chat_id].filter(Boolean));
  await Promise.all([...to].map((chat_id) => quietly("telegram", () => tg("sendMessage", { chat_id, text: text.slice(0, 3900), disable_web_page_preview: true }))));
}
const canText = () => !!(Deno.env.get("CLICKSEND_USER") && Deno.env.get("CLICKSEND_KEY"));
async function sms(to: string, body: string) {
  const r = await fetch("https://rest.clicksend.com/v3/sms/send", { method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Basic " + btoa(`${Deno.env.get("CLICKSEND_USER")}:${Deno.env.get("CLICKSEND_KEY")}`), "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ to, body, source: "profitlab" }] }) });
  const status = (await r.json().catch(() => ({})))?.data?.messages?.[0]?.status;
  if (!r.ok || status === "INSUFFICIENT_CREDIT") throw new Error("The text did not send: " + (status || r.status));
  if (status !== "SUCCESS") console.error("text refused: " + status); // a bad number, so trying again won't help
}
// A text on top of the email, never instead of it
async function text(kind: "day" | "hour" | "coach_cancelled", b: Booking, s: Settings) {
  const to = mobile(b.phone);
  return s.texts && canText() && to ? await once(b, kind + ":text", () => sms(to, textFor(kind, b, s, Date.now()))) : false;
}
const quietly = async (what: string, f: () => Promise<unknown>) => { try { await f(); return true; } catch (e) { console.error(what + ": " + (e as Error).message); return false; } };

function ics(b: Booking, c: Coach, s: Settings, method: "PUBLISH" | "REQUEST" | "CANCEL") {
  const coach = method !== "PUBLISH", phone = s.method === "phone";
  return { method, text: calendarFile({
    id: b.id, seq: b.seq, start: Date.parse(b.starts_at), end: Date.parse(b.ends_at), method, now: Date.now(),
    title: coach ? `Call: ${b.name}` : "Call with ProfitLab",
    where: phone ? (coach ? b.phone || "" : `We'll call you on ${b.phone}`) : c.link || "",
    text: coach ? [b.phone, b.email, STAGES[b.stage || ""], b.note].filter(Boolean).join("\n") : `Move or cancel: https://matchedbtracker.com/book/#t=${b.token}`,
    ...(coach ? { from: sender(), to: c.email } : {}),
  }) };
}

// Claims the message first, so two runs at once can't both send it. If the sending fails the claim is dropped and the next run tries again.
async function once(b: Booking, kind: string, f: () => Promise<unknown>) {
  const key = { booking_id: b.id, kind, starts_at: b.starts_at };
  const { error } = await admin.from("call_messages").insert(key);
  if (error) { if (error.code !== "23505") console.error("call_messages: " + error.message); return false; }
  if (await quietly(kind, f)) return true;
  await admin.from("call_messages").delete().match(key);
  return false;
}
async function tell(kind: "booked" | "moved" | "cancelled", b: Booking, c: Coach, s: Settings) {
  const sent = await once(b, `${kind}:${b.seq}`, () => email(b.email, mailFor(kind, b, c, s, Date.now()), kind === "cancelled" ? undefined : ics(b, c, s, "PUBLISH")));
  await Promise.all([
    quietly("coach email", () => email(c.email, coachMail(kind, b, c), ics(b, c, s, kind === "cancelled" ? "CANCEL" : "REQUEST"))),
    quietly("telegram", () => telegram(coachText(kind, b, c) + (sent ? "" : "\n⚠️ Their email did not send."), c.id)),
  ]);
  return sent;
}

// ── Times ──
// Only calendar services we know, so nobody can point this at anything else
const FEED_OK = /^https:\/\/(calendar\.google\.com\/calendar\/ical\/|p\d+-caldav\.icloud\.com\/published\/|outlook\.(office365|live)\.com\/owa\/calendar\/)/;
async function readFeed(url: string, c: Coach, s: Settings) {
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(7000) });
  if (r.status !== 200) throw new Error("The calendar answered " + r.status);
  const text = await r.text();
  if (!/^\s*BEGIN:VCALENDAR/.test(text)) throw new Error("That address isn't a calendar");
  return readCalendar(text, c.email, Date.now(), 60 > s.ahead ? s.ahead : 60);
}
// Each coach's busy times. Read again when older than `age`. If the calendar can't be reached, the last good copy still counts.
async function busyTimes(s: Settings, age: number) {
  const out: Record<string, Span[]> = {};
  const feeds = ok(await admin.from("call_feeds").select("*")) as { coach: string; url: string; busy: Span[]; fetched_at: string | null }[];
  await Promise.all(feeds.map(async (f) => {
    const c = s.coaches.find((x) => x.id === f.coach);
    out[f.coach] = f.busy || [];
    if (!c || (f.fetched_at && Date.now() - Date.parse(f.fetched_at) < age)) return;
    try {
      out[f.coach] = await readFeed(f.url, c, s);
      await admin.from("call_feeds").update({ busy: out[f.coach], fetched_at: new Date().toISOString(), error: null }).eq("coach", f.coach);
    } catch (e) {
      await admin.from("call_feeds").update({ error: (e as Error).message.slice(0, 200) }).eq("coach", f.coach);
    }
  }));
  return out;
}
async function free(s: Settings, age: number, except = "") {
  const now = Date.now();
  const [rows, busy] = await Promise.all([
    admin.from("call_bookings").select("id,coach,starts_at,ends_at").in("status", ["booked", "done", "no_show"]).gte("starts_at", new Date(now - DAY).toISOString()),
    busyTimes(s, age),
  ]);
  const booked: Record<string, Span[]> = {};
  for (const b of ok(rows) as Booking[]) if (b.id !== except) (booked[b.coach] ||= []).push([Date.parse(b.starts_at), Date.parse(b.ends_at)]);
  return { times: freeTimes(s, booked, busy, now), booked };
}
// Checks a chosen time is really free right now and says which coach takes it: the one asked for, or whoever has fewer calls
async function choose(s: Settings, start: number, want: string, except = "") {
  const { times, booked } = await free(s, MIN, except);
  const who = (times.find(([t]) => t === start)?.[1] || []).filter((id) => !want || id === want);
  if (!who.length) throw new Oops(TAKEN, 409, "taken");
  return s.coaches.find((c) => c.id === who.sort((a, b) => (booked[a]?.length || 0) - (booked[b]?.length || 0))[0])!;
}

const view = (b: Booking, s: Settings) => {
  const c = s.coaches.find((x) => x.id === b.coach);
  return { start: b.starts_at, end: b.ends_at, status: b.status === "booked" && Date.parse(b.ends_at) < Date.now() ? "past" : b.status, name: firstName(b.name), phone: b.phone, tz: b.tz, method: s.method, link: s.method === "video" ? c?.link || "" : "", confirmed: !!b.confirmed, token: b.token };
};
async function byToken(t: unknown) {
  const b = /^[a-z2-7]{16}$/.test(String(t)) ? ok(await admin.from("call_bookings").select("*").eq("token", String(t)).maybeSingle()) as Booking | null : null;
  if (!b) throw new Oops("We can't find that call. The link may be cut short, so try the button in your email again.", 404);
  return b;
}
// Changes a booking only if it hasn't changed since we read it
async function change(b: Booking, to: Record<string, unknown>) {
  const { data, error } = await admin.from("call_bookings").update({ ...to, updated_at: new Date().toISOString() }).eq("id", b.id).eq("seq", b.seq).eq("status", b.status).select("*").maybeSingle();
  if (error?.code === "23P01") throw new Oops(TAKEN, 409, "taken");
  if (error) throw new Error(error.message);
  if (!data) throw new Oops("This call was just changed somewhere else. Reload the page.", 409);
  return data as Booking;
}

// The Leads page: move the person along, or add them. Someone who has already joined is left alone.
async function toLeads(b: Booking, status: "Call booked" | "Call done") {
  const line = `${status} for ${new Date(b.starts_at).toLocaleDateString("en-AU", { timeZone: HOME, day: "numeric", month: "short" })}.`;
  const l = ok(await admin.from("leads").select("id,status,notes").eq("email", b.email).order("created_at", { ascending: false }).limit(1).maybeSingle()) as { id: string; status: string; notes: string | null } | null;
  const done = status === "Call done" ? { sales_call: true } : {};
  if (!l) ok(await admin.from("leads").insert({ name: b.name, email: b.email, phone: b.phone, source: "Call booking", status, ...done, notes: [b.source ? `Heard of us: ${b.source}.` : "", line].filter(Boolean).join(" "), created_by: "book-call" }));
  else if (l.status !== "Joined") ok(await admin.from("leads").update({ status, ...done, ...(b.phone ? { phone: b.phone } : {}), notes: `${l.notes || ""} ${line}`.trim(), updated_at: new Date().toISOString() }).eq("id", l.id));
}

// ── Reminders ──
async function remind() {
  const s = await settings(), now = Date.now();
  const rows = ok(await admin.from("call_bookings").select("*").eq("status", "booked").gte("starts_at", new Date(now - DAY).toISOString()).lte("starts_at", new Date(now + DAY).toISOString())) as Booking[];
  if (!rows.length) return 0;
  const had = new Set((ok(await admin.from("call_messages").select("booking_id,kind,starts_at").in("booking_id", rows.map((b) => b.id))) as { booking_id: string; kind: string; starts_at: string }[]).map((m) => m.booking_id + m.kind + Date.parse(m.starts_at)));
  let n = 0;
  for (const b of rows) {
    const c = s.coaches.find((x) => x.id === b.coach);
    if (!c) continue;
    const left = Date.parse(b.starts_at) - now, go = async (kind: string, f: () => Promise<unknown>) => { if (!had.has(b.id + kind + Date.parse(b.starts_at)) && await once(b, kind, f)) n++; };
    // When this time was last told to them: booking it, or moving to it. No day-before reminder straight after that.
    const notice = Date.parse(b.starts_at) - Date.parse(b.confirmed ? b.created_at : b.updated_at);
    const mail = (kind: Kind) => () => email(b.email, mailFor(kind, b, c, s, now));
    if (!b.confirmed && left > 3 * HOUR && notice > 30 * HOUR) { await go("day", mail("day")); if (!had.has(b.id + "day:text" + Date.parse(b.starts_at)) && await text("day", b, s)) n++; }
    if (left > 5 * MIN && left <= 65 * MIN && notice > 2 * HOUR) { await go("hour", mail("hour")); if (!had.has(b.id + "hour:text" + Date.parse(b.starts_at)) && await text("hour", b, s)) n++; }
    if (left > 0 && left <= 16 * MIN) await go("soon", () => telegram(coachText("soon", b, c), c.id));
    if (Date.parse(b.ends_at) < now - 30 * MIN) await go("after", () => telegram(coachText("after", b, c), c.id));
  }
  return n;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const q = await req.json().catch(() => ({})), action = String(q.action || "");
    if (action === "remind") return json({ ok: true, sent: await remind() });
    if (action.startsWith("coach_")) return json(await coachAction(req, action, q));
    const s = await settings();

    if (action === "slots") {
      const mine = q.token ? await byToken(q.token) : null;
      const anyone = s.coaches.some((c) => c.on);
      if (!s.on || !anyone) return json({ ok: true, open: false });
      const { times } = await free(s, 5 * MIN, mine?.id);
      return json({ ok: true, open: true, length: s.length, method: s.method, texts: s.texts && canText(), times: times.filter(([t]) => !mine || t !== Date.parse(mine.starts_at)).map(([t]) => [t]) });
    }

    if (action === "book") {
      if (q.website) return json({ ok: true }); // hidden box only bots fill in
      if (!s.on) throw new Oops("Bookings are closed right now.");
      const name = clean(q.name, 80), mail = clean(q.email, 200).toLowerCase(), phone = clean(q.phone, 30), start = Date.parse(String(q.start));
      if (!name) throw new Oops("Enter your name");
      if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(mail)) throw new Oops("Enter a valid email address");
      if (s.method === "phone" && !/^\+?\d{8,15}$/.test(phone.replace(/[\s().-]/g, ""))) throw new Oops("Enter a phone number we can call");
      if (q.over18 !== true) throw new Oops("You need to be 18 or over");
      if (!start) throw new Oops("Pick a time");
      if (tooMany(req)) throw new Oops("Too many bookings from here. Try again in an hour.", 429);
      const [hour, open] = await Promise.all([
        admin.from("call_bookings").select("id", { count: "exact", head: true }).gte("created_at", new Date(Date.now() - HOUR).toISOString()),
        admin.from("call_bookings").select("id", { count: "exact", head: true }).eq("email", mail).eq("status", "booked").gte("starts_at", new Date().toISOString()),
      ]);
      if ((hour.count || 0) >= MAX_PER_HOUR) throw new Oops("We're getting a lot of bookings right now. Try again in an hour.", 429);
      if ((open.count || 0) >= MAX_OPEN_PER_EMAIL) throw new Oops("That email already has calls booked. Use the link in your booking email to change them.", 409);
      const c = await choose(s, start, clean(q.coach, 20));
      const { data, error } = await admin.from("call_bookings").insert({
        token: [...crypto.getRandomValues(new Uint8Array(16))].map((x) => "abcdefghijklmnopqrstuvwxyz234567"[x & 31]).join(""),
        coach: c.id, starts_at: new Date(start).toISOString(), ends_at: new Date(start + s.length * MIN).toISOString(), name, email: mail, phone: phone || null, tz: goodZone(q.tz),
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        stage: STAGES[q.stage] ? q.stage : null, note: clean(q.note, 500) || null, source: clean(q.source, 40).toLowerCase().replace(/[^a-z0-9 _-]/g, "") || null,
      }).select("*").single();
      if (error?.code === "23P01") throw new Oops(TAKEN, 409, "taken");
      if (error) throw new Error(error.message);
      const b = data as Booking;
      const [sent] = await Promise.all([tell("booked", b, c, s), quietly("leads", () => toLeads(b, "Call booked"))]);
      return json({ ok: true, emailed: sent, booking: view(b, s) });
    }

    const b = await byToken(q.token);
    if (action === "get") return json({ ok: true, booking: view(b, s) });
    const c = s.coaches.find((x) => x.id === b.coach);
    if (b.status !== "booked" || !c || Date.parse(b.starts_at) < Date.now()) throw new Oops(b.status === "cancelled" ? "This call is already cancelled." : "This call has already started or finished, so it can't be changed.");
    if (action === "confirm") return json({ ok: true, booking: view(b.confirmed ? b : await change(b, { confirmed: new Date().toISOString() }), s) });
    if (action === "cancel") {
      const x = await change(b, { status: "cancelled", seq: b.seq + 1 });
      return json({ ok: true, emailed: await tell("cancelled", x, c, s), booking: view(x, s) });
    }
    if (action === "move") {
      if (!s.on) throw new Oops("New times are closed right now. You can still cancel.");
      const start = Date.parse(String(q.start)), to = await choose(s, start, clean(q.coach, 20), b.id);
      const x = await change(b, { coach: to.id, starts_at: new Date(start).toISOString(), ends_at: new Date(start + s.length * MIN).toISOString(), tz: goodZone(q.tz), confirmed: null, seq: b.seq + 1 });
      // A different coach takes it, so it comes off the first one's calendar
      if (to.id !== c.id) await quietly("coach email", () => email(c.email, coachMail("cancelled", b, c), ics({ ...b, seq: x.seq }, c, s, "CANCEL")));
      return json({ ok: true, emailed: await tell("moved", x, to, s), booking: view(x, s) });
    }
    throw new Oops("Unknown action");
  } catch (e) {
    if (e instanceof Oops) return json({ error: e.message, code: e.code }, e.status);
    console.error((e as Error).message);
    return json({ error: "Something went wrong. Try again in a minute." }, 500);
  }
});

// ── The coach dashboard ──
async function coachAction(req: Request, action: string, q: Record<string, unknown>) {
  const { data: u } = await admin.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""));
  const me = u?.user?.email;
  if (!me || !ok(await admin.from("coach_users").select("email").in("email", [me, me.toLowerCase()]).limit(1).maybeSingle())) throw new Oops("Not authorised", 403);
  const s = await settings();
  if (action === "coach_status") {
    const feeds = ok(await admin.from("call_feeds").select("coach,fetched_at,error,busy")) as { coach: string; fetched_at: string; error: string | null; busy: Span[] }[];
    const t = await tgChats();
    return { ok: true, texts: canText(), telegram: Object.keys(t).filter((k) => t[k].chat_id), feeds: feeds.map((f) => ({ coach: f.coach, fetched_at: f.fetched_at, error: f.error, busy: f.busy.length })) };
  }
  if (action === "coach_feed") {
    const c = s.coaches.find((x) => x.id === q.coach), url = clean(q.url, 600).replace(/^webcal:/, "https:");
    if (!c) throw new Oops("Save your hours first");
    if (!url) { ok(await admin.from("call_feeds").delete().eq("coach", c.id)); return { ok: true, off: true }; }
    if (!FEED_OK.test(url)) throw new Oops("That doesn't look right. Copy the one called \"Secret address in iCal format\" from Google Calendar.");
    let busy: Span[];
    try { busy = await readFeed(url, c, s); } catch (e) { throw new Oops("Couldn't read that calendar. " + (e as Error).message); }
    ok(await admin.from("call_feeds").upsert({ coach: c.id, url, busy, fetched_at: new Date().toISOString(), error: null }, { onConflict: "coach" }));
    return { ok: true, busy: busy.length };
  }
  // Connecting a coach's own Telegram: they open a one-off link to the bot and press Start, which sends the bot their code
  if (action === "coach_tg") {
    const c = s.coaches.find((x) => x.id === q.coach), t = await tgChats();
    if (!c) throw new Oops("Save your hours first");
    if (!Deno.env.get("TELEGRAM_BOT_TOKEN")) throw new Oops("Set up Telegram under Phone alerts first");
    if (q.step === "off") { delete t[c.id]; await tgSave(t); return { ok: true }; }
    if (q.step === "link") {
      const code = crypto.randomUUID().replace(/-/g, "");
      const bot = await tg("getMe");
      await tgSave({ ...t, [c.id]: { ...t[c.id], code } });
      return { ok: true, link: `https://t.me/${bot.username}?start=${code}` };
    }
    const code = t[c.id]?.code;
    const seen = (await tg("getUpdates")) as { message?: { text?: string; chat: { id: number; type: string } } }[];
    const hit = code && seen.find((m) => m.message?.chat.type === "private" && m.message.text === "/start " + code);
    if (!hit) throw new Oops(`Not yet. ${c.name} needs to open the link and press Start first.`);
    await tgSave({ ...t, [c.id]: { chat_id: hit.message!.chat.id } });
    await quietly("telegram", () => tg("sendMessage", { chat_id: hit.message!.chat.id, text: `✅ Connected. ${c.name}, your call bookings and a nudge before each call will show up here.` }));
    return { ok: true, connected: true };
  }
  if (action === "coach_samples") { // every message, to the coach who pressed the button and nobody else
    const c = s.coaches.find((x) => x.on) || { id: "alex", name: "Alex", email: me, on: true, hours: {}, off: [] };
    const start = at(new Date(Date.now() + DAY).toLocaleDateString("en-CA", { timeZone: HOME }), "17:30");
    const b: Booking = { id: crypto.randomUUID(), token: "a".repeat(16), coach: c.id, starts_at: new Date(start).toISOString(), ends_at: new Date(start + s.length * MIN).toISOString(), status: "booked", name: "Sam", email: me, phone: "0400 000 000", tz: HOME, stage: "finished", note: null, source: null, confirmed: null, seq: 0, created_at: "", updated_at: "" };
    for (const k of ["booked", "day", "hour", "moved", "cancelled", "coach_cancelled", "no_show"] as Kind[]) {
      const m = mailFor(k, b, c, s, Date.now());
      await email(me, { ...m, subject: "[Sample] " + m.subject });
    }
    return { ok: true, to: me };
  }
  const b = ok(await admin.from("call_bookings").select("*").eq("id", clean(q.id, 40)).maybeSingle()) as Booking | null;
  const c = b && s.coaches.find((x) => x.id === b.coach);
  if (!b || !c) throw new Oops("Can't find that call", 404);
  if (action === "coach_cancel") {
    if (b.status !== "booked") throw new Oops("That call isn't open any more");
    const x = await change(b, { status: "cancelled", seq: b.seq + 1 });
    const sent = await once(x, "coach_cancelled", () => email(b.email, mailFor("coach_cancelled", x, c, s, Date.now(), clean(q.reason, 200))));
    await Promise.all([text("coach_cancelled", x, s), telegram(coachText("cancelled", x, c), c.id, true), quietly("coach email", () => email(c.email, coachMail("cancelled", x, c), ics(x, c, s, "CANCEL")))]);
    return { ok: true, emailed: sent };
  }
  if (action === "coach_outcome") {
    const status = String(q.status);
    if (!["done", "no_show"].includes(status)) throw new Oops("Unknown outcome");
    if (b.status === "cancelled") throw new Oops("That call was cancelled");
    if (Date.parse(b.starts_at) > Date.now()) throw new Oops("That call hasn't started yet");
    const x = await change(b, { status });
    if (status === "done") await quietly("leads", () => toLeads(x, "Call done"));
    const sent = status === "no_show" && q.email === true ? await once(x, "no_show", () => email(b.email, mailFor("no_show", x, c, s, Date.now()))) : false;
    return { ok: true, emailed: sent };
  }
  throw new Oops("Unknown action");
}
