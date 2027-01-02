// Supabase Edge Function: coach-alerts
// Sends coach alerts to Telegram: a student way out of criteria, a new sign-up waiting, a daily brief, the
// weekly student reviews, who to say hi to, and a check that the site still works. Which alerts are on lives in coach_settings (key "alerts"), switched in the
// coach dashboard under "Phone alerts".
//
// Two kinds of caller:
//   1. A schedule (pg_cron, see supabase/coach_alerts_cron.sql) sends { mode: "scan" | "brief" | "smoke" | "checkins" }.
//      This is open but harmless: each mode is rate limited and only ever sends alerts that have not been sent.
//   2. A signed-in coach (from the dashboard) sends { action: "status" | "connect" | "test" | "run" | "suggest", ... }.
//      "suggest" with a user_id makes a check-in for that student on the spot.
//      "run" with dry:true returns what would be sent without sending anything.
//
// Secrets: TELEGRAM_BOT_TOKEN (from @BotFather). Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Student names are read here and only ever go to the coach's own Telegram chat.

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

const SITE = "https://matchedbtracker.com";
const SOURCE = "Free sign-up";
// Same price rules the dashboard flags against
const ODDS_MIN = 1.7, ODDS_MAX = 4.5, ODDS_WAY_OUT = 10, BONUS_ODDS_MIN = 7;
const QUIET_DAYS = 10, STALE_DAYS = 30; // quiet 10+ days is worth a message; 30+ is treated as gone
const DAY = 86400000;

const DEFAULTS: Record<string, boolean> = {
  new_signup: true, waiting: true, way_out: true, bonus_low: true, out_range: false,
  first_bet: false, daily_brief: true, smoke_fail: true, weekly_review: true,
  course_help: true, // someone on the free course asked a question or tapped to book a call
  calls: true, // call bookings, sent by the book-call function
  trouble: true, // the AI coach or password emails failing for students
  // Wednesday to Friday: who is due a friendly message. Off by Alex's choice (1 Jan 2027). Before turning it on, deploy
  // coach-buttons, run coach_checkins_cron.sql and add 'checkins' to ALERT_LABELS in coach/index.html.
  checkins: false,
};
// Minimum seconds between runs of each scheduled mode
const GATE: Record<string, number> = { scan: 240, smoke: 1500, brief: 21600, checkins: 72000 };

type Prefs = { chat_id: number | null; on: Record<string, boolean> };
type Alert = { kind: string; key: string; text: string; html?: boolean; buttons?: Button[][] };
type Button = { text: string; callback_data: string };

async function getPrefs(): Promise<Prefs> {
  const { data } = await admin.from("coach_settings").select("value").eq("key", "alerts").maybeSingle();
  const v = (data?.value || {}) as { chat_id?: number | null; on?: Record<string, boolean> };
  return { chat_id: v.chat_id ?? null, on: { ...DEFAULTS, ...(v.on || {}) } };
}

async function telegram(method: string, payload: unknown, get = false) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set in Supabase secrets" };
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const resp = await fetch(url, get ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const j = await resp.json().catch(() => ({}));
  return resp.ok && j.ok ? { ok: true, result: j.result } : { ok: false, error: j.description || `Telegram error ${resp.status}` };
}

async function send(chatId: number, text: string, html = false, buttons?: Button[][]) {
  return await telegram("sendMessage", { chat_id: chatId, text: html ? text : text.slice(0, 3900), disable_web_page_preview: true, ...(html ? { parse_mode: "HTML" } : {}), ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) });
}
// Taps on buttons go to the coach-buttons function. Telling Telegram where it is can be repeated safely.
async function buttonsReady() {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("coach-buttons:" + (Deno.env.get("TELEGRAM_BOT_TOKEN") || "")));
  const secret = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const r = await telegram("setWebhook", { url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/coach-buttons`, secret_token: secret, allowed_updates: ["message", "callback_query"] });
  if (!r.ok) console.error("setWebhook: " + r.error);
  return r.ok;
}
// kind: c = check-in, r = weekly review. Keep in step with buttons() in coach-buttons.
const checkinButtons = (kind: "c" | "r", id: string): Button[][] => [
  [{ text: "✓ Messaged them", callback_data: `ok:${kind}:${id}` }],
  ...(kind === "c" ? [[{ text: "Away 2 weeks", callback_data: `aw:${kind}:${id}:14` }, { text: "Away a month", callback_data: `aw:${kind}:${id}:30` }]] : []),
];
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const nameCache = new Map<string, { name: string; email: string }>();
async function who(userId: string) {
  const hit = nameCache.get(userId);
  if (hit) return hit;
  const { data } = await admin.auth.admin.getUserById(userId);
  const u = data?.user;
  const email = (u?.email || "").toLowerCase();
  const out = { name: String(u?.user_metadata?.display_name || u?.user_metadata?.full_name || email || "A student"), email };
  nameCache.set(userId, out);
  return out;
}

// Students the dashboard counts: not a coach, not a test account, not left out, not a free sign-up
async function loadStudents() {
  const [{ data: rows }, { data: coaches }, { data: free }, { data: settings }, { data: labels }] = await Promise.all([
    admin.from("user_data").select("user_id,data,updated_at"),
    admin.from("coach_users").select("email"),
    admin.from("free_users").select("user_id"),
    admin.from("coach_settings").select("key,value").eq("key", "not_counted"),
    admin.from("student_labels").select("user_id,is_test"),
  ]);
  const skip = new Set<string>();
  (free || []).forEach((r: { user_id: string }) => skip.add(r.user_id));
  ((settings?.[0]?.value as string[]) || []).forEach((id) => skip.add(id));
  (labels || []).forEach((r: { user_id: string; is_test: boolean }) => { if (r.is_test) skip.add(r.user_id); });
  const coachEmails = new Set((coaches || []).map((r: { email: string }) => r.email.toLowerCase()));
  const kept = (rows || []).filter((r: { user_id: string }) => !skip.has(r.user_id));
  // Bets and bonuses a student removed stay in their data, marked deleted. They don't count here.
  for (const r of kept as { data: Record<string, { deleted?: boolean }[]> | null }[]) {
    for (const k of ["bets", "bonuses"]) if (Array.isArray(r.data?.[k])) r.data![k] = r.data![k].filter((x) => !x.deleted);
  }
  return { rows: kept, coachEmails };
}

// Bets and bonuses that broke the price rules in the last `days`
async function criteriaFindings(days: number, on: Record<string, boolean>) {
  const { rows, coachEmails } = await loadStudents();
  const out: Alert[] = [];
  const since = Date.now() - days * DAY;
  for (const r of rows as { user_id: string; data: Record<string, unknown[]> }[]) {
    const bets = (r.data?.bets || []) as Record<string, unknown>[];
    const bonuses = (r.data?.bonuses || []) as Record<string, unknown>[];
    const books = new Map(((r.data?.bookies || []) as { id: string; name?: string; alias?: string }[]).map((k) => [k.id, k.alias || k.name || ""]));
    const at = (id: unknown) => books.get(String(id)) ? ` at ${books.get(String(id))}` : "";
    const hits: Alert[] = [];
    for (const b of bets) {
      const date = String(b.date || "");
      const odds = Number(b.fixedOdds);
      if (!date || !odds || b.result === "Void" || b.betCategory === "bonus" || new Date(date).getTime() < since) continue;
      const bookie = at(b.bookieId);
      if (odds >= ODDS_WAY_OUT) {
        if (on.way_out) hits.push({ kind: "way_out", key: `way:${r.user_id}:${b.id}`, text: `bet${bookie} at $${odds} on ${date}, way outside the $${ODDS_MIN}-$${ODDS_MAX} rule` });
      } else if (odds < ODDS_MIN || odds > ODDS_MAX) {
        if (on.out_range) hits.push({ kind: "out_range", key: `range:${r.user_id}:${b.id}`, text: `bet${bookie} at $${odds} on ${date}, outside $${ODDS_MIN}-$${ODDS_MAX}` });
      }
    }
    for (const b of bonuses) {
      const created = String(b.createdAt || "");
      const odds = Number(b.fixedOdds);
      if (!on.bonus_low || !created || !b.layStake || !odds || b.sourceType === "deposit_match" || new Date(created).getTime() < since) continue;
      if (odds < BONUS_ODDS_MIN) hits.push({ kind: "bonus_low", key: `bonus:${r.user_id}:${b.id}`, text: `bonus bet${at(b.bookieId)} backed at $${odds}, under the $${BONUS_ODDS_MIN} minimum` });
    }
    if (!hits.length) continue;
    const w = await who(r.user_id);
    if (coachEmails.has(w.email)) continue;
    for (const h of hits) out.push({ ...h, text: `⚠️ ${w.name}: ${h.text}` });
  }
  return out;
}

async function scanAlerts(prefs: Prefs): Promise<Alert[]> {
  const alerts: Alert[] = [];
  const now = Date.now();
  // Sign-ups waiting for approval
  const { data: leads } = await admin.from("leads").select("id,name,email,notes,status,created_at")
    .eq("source", SOURCE).eq("status", "New").gte("created_at", new Date(now - 2 * DAY).toISOString());
  for (const l of (leads || []) as { id: string; name: string; email: string; notes: string | null; created_at: string }[]) {
    const src = /Heard of us:\s*([^.\n]+)/i.exec(l.notes || "")?.[1]?.trim();
    const from = src ? ` From: ${src}.` : "";
    const inAlready = /Approved/.test(l.notes || "");
    // Approved within the hour means they were let straight in, so this is the first the coach hears of them
    if (prefs.on.new_signup && (!inAlready || now - new Date(l.created_at).getTime() < 3600000)) alerts.push({ kind: "new_signup", key: `signup:${l.id}`, text: inAlready ? `🆕 ${l.name} (${l.email}) joined the free course.${from}` : `🆕 New sign-up waiting for approval: ${l.name} (${l.email}).${from} Approve in Leads.` });
    if (inAlready) continue;
    if (prefs.on.waiting && now - new Date(l.created_at).getTime() > 6 * 3600000) {
      alerts.push({ kind: "waiting", key: `waiting:${l.id}`, text: `⏰ ${l.name} has been waiting for approval for over 6 hours.` });
    }
  }
  // Free course: questions, and people who tapped to book a call
  if (prefs.on.course_help) {
    const { data: prog } = await admin.from("free_progress").select("user_id,state").gte("updated_at", new Date(now - 2 * DAY).toISOString());
    const askedToday = async (id: string) => (await admin.from("coach_alert_log").select("key", { count: "exact", head: true })
      .like("key", `ask:${id}:%`).gte("sent_at", new Date(now - DAY).toISOString())).count || 0;
    for (const p of (prog || []) as { user_id: string; state: { ask?: { t?: string; at?: string; step?: string }; call?: string } }[]) {
      const isNew = (at?: string) => { const age = typeof at === "string" ? now - new Date(at).getTime() : NaN; return age < 2 * DAY && age > -DAY; }; // they write this row themselves, so check it
      if (!isNew(p.state?.ask?.at) && !isNew(p.state?.call)) continue;
      const w = await who(p.user_id);
      // Five question alerts a day each, so one account can't fill the coaches' Telegram. The latest question is always on the Leads page.
      if (isNew(p.state.ask?.at) && await askedToday(p.user_id) < 5) alerts.push({ kind: "course_help", key: `ask:${p.user_id}:${new Date(p.state.ask!.at!).toISOString()}`, text: `❓ ${w.name} is stuck in the free course and asked: "${String(p.state.ask!.t || "").slice(0, 600)}"\nReply to ${w.email}` });
      if (isNew(p.state.call)) alerts.push({ kind: "course_help", key: `call:${p.user_id}:${new Date(p.state.call!).toISOString().slice(0, 10)}`, text: `📞 ${w.name} (${w.email}) opened your booking page from the free course. Check your calendar for the booking.` });
    }
  }
  // Price rules
  if (prefs.on.way_out || prefs.on.bonus_low || prefs.on.out_range) alerts.push(...await criteriaFindings(3, prefs.on));
  // Sunday write-ups. A problem here must not stop the other alerts.
  if (prefs.on.weekly_review) {
    try { alerts.push(...await weeklyReviews(prefs.on.checkins)); } catch (e) { console.error((e as Error).message); }
  }
  // Things that broke for a student. A problem here must not stop the other alerts.
  if (prefs.on.trouble) {
    try { alerts.push(...await troubleAlerts()); } catch (e) { console.error((e as Error).message); }
  }
  // First bet
  if (prefs.on.first_bet) {
    const { rows } = await loadStudents();
    for (const r of rows as { user_id: string; data: Record<string, unknown[]> }[]) {
      const bets = ((r.data?.bets || []) as { date?: string }[]).filter((b) => b.date);
      if (!bets.length || bets.length > 3) continue;
      const first = Math.min(...bets.map((b) => new Date(b.date as string).getTime()));
      if (now - first < 3 * DAY) alerts.push({ kind: "first_bet", key: `first:${r.user_id}`, text: `🎉 ${(await who(r.user_id)).name} logged their first bet.` });
    }
  }
  return alerts;
}

// Failures noted by coach-chat and forgot-password in coach_alert_log, as "trouble:<what>:<id>" with the reason.
// One message per problem, then quiet for 3 hours. A single AI hiccup is ignored unless the reason won't fix itself.
const TROUBLE: Record<string, { say: (n: number) => string; ignoreOne: boolean }> = {
  ai: { say: (n) => `🚨 The AI coach is failing. ${n} ${n === 1 ? "request" : "requests"} from students failed in the last hour.`, ignoreOne: true },
  reset: { say: (n) => `🚨 A "Forgot password?" email did not go out (${n} in the last hour). A student may be stuck. You can reset it from their profile.`, ignoreOne: false },
};
const WONT_FIX_ITSELF = /credit|billing|api.?key|authentication|permission|not_found|model|knowledge base|not set up/i;
function troubleHint(note: string) {
  if (/credit|billing/i.test(note)) return "\nFix: top up at console.anthropic.com, Billing.";
  if (/api.?key|authentication/i.test(note)) return "\nFix: check ANTHROPIC_API_KEY in Supabase, Edge Functions, Secrets.";
  return "";
}
async function troubleAlerts(): Promise<Alert[]> {
  const now = Date.now(), out: Alert[] = [];
  const { data, error } = await admin.from("coach_alert_log").select("key,note,sent_at").like("key", "trouble%")
    .gte("sent_at", new Date(now - 3 * 3600000).toISOString()).order("sent_at", { ascending: false });
  if (error) throw new Error("trouble: " + error.message);
  const rows = (data || []) as { key: string; note: string | null; sent_at: string }[];
  for (const [what, t] of Object.entries(TROUBLE)) {
    if (rows.some((r) => r.key.startsWith(`troublesent:${what}:`))) continue;
    const hits = rows.filter((r) => r.key.startsWith(`trouble:${what}:`) && now - new Date(r.sent_at).getTime() < 3600000);
    if (!hits.length || (t.ignoreOne && hits.length < 2 && !WONT_FIX_ITSELF.test(hits[0].note || ""))) continue;
    const why = hits[0].note || "Unknown";
    out.push({ kind: "trouble", key: `troublesent:${what}:${hits[0].sent_at}`, text: `${t.say(hits.length)}\nReason: ${why}${troubleHint(why)}\nYou'll hear again in 3 hours if it is still failing.` });
  }
  return out;
}

// Weekly reviews: the Sunday write-ups in weekly_reports, one message per student, to the coach only.
// If the write-up came with a message for the student (details.student_message), it is added as a block to copy
// into the student's own chat. Nothing is ever sent to a student from here.
const VERDICTS: Record<string, string> = { ready: "✅ Ready to bump", not_yet: "🟡 Not yet", check_in: "🔴 Needs a check-in" };
async function weeklyReviews(buttons = false): Promise<Alert[]> {
  const { data, error } = await admin.from("weekly_reports").select("user_id,week_of,checkpoint,verdict,summary,details")
    .gte("created_at", new Date(Date.now() - 2 * DAY).toISOString()).order("verdict");
  if (error) throw new Error("weekly_reports: " + error.message);
  const out: Alert[] = [];
  for (const r of (data || []) as { user_id: string; week_of: string; checkpoint: number | null; verdict: string; summary: string; details: { student_message?: unknown } | null }[]) {
    const { name } = await who(r.user_id);
    const draft = typeof r.details?.student_message === "string" ? r.details.student_message.trim() : "";
    let text = `<b>📋 ${esc(name)}</b>\n${VERDICTS[r.verdict] || esc(r.verdict)}${r.checkpoint ? ` · CP${r.checkpoint}` : ""} · week of ${esc(r.week_of)}\n\n${esc(r.summary.slice(0, 1800))}`;
    if (draft) text += `\n\n<b>Message for them, if you want to send it:</b>\n<pre>${esc(draft.slice(0, 1200))}</pre>`;
    out.push({ kind: "weekly_review", key: `weekly:${r.user_id}:${r.week_of}`, text, html: true, buttons: buttons ? checkinButtons("r", r.user_id) : undefined });
  }
  return out;
}

// CHECK-INS. Every couple of weeks per student: who to say hi to, one true win from their tracker, and a rough opener.
// It goes to the coach only. They write and send the message themselves.
const GAP_DAYS = 14, SLOW_GAP_DAYS = 28; // slower for people who have stopped, finished or never started
type Facts = { user_id: string; name: string; checkpoint: number; finished: boolean; day: number | null; profit: number; idle_days: number | null };
type Checkin = { user_id: string; suggested_at: string | null; used: string[] | null; win_keys: string[] | null; away_until: string | null };
const sydney = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
const firstName = (n: string) => n.trim().split(/\s+/)[0];

// Who is due, longest since anyone was in touch first
function dueCheckins(facts: Facts[], rows: Map<string, Checkin>, contacted: Map<string, string>, skip: Set<string>, now: number) {
  const ms = (t?: string | null) => t ? new Date(t).getTime() : 0;
  return facts.filter((f) => {
    const c = rows.get(f.user_id);
    if (skip.has(f.user_id) || (c?.away_until && c.away_until >= sydney(now))) return false;
    const never = f.idle_days === null;
    if (never ? (f.day ?? 0) > 90 : f.idle_days! > 90) return false; // long gone
    if (f.day !== null && f.day < 7) return false; // still being set up
    const gap = never || f.finished || f.idle_days! > STALE_DAYS ? SLOW_GAP_DAYS : GAP_DAYS;
    return sydney(now - gap * DAY) >= sydney(Math.max(ms(c?.suggested_at), ms(contacted.get(f.user_id))));
  }).sort((a, b) => {
    const last = (f: Facts) => Math.max(ms(rows.get(f.user_id)?.suggested_at), ms(contacted.get(f.user_id)));
    return last(a) - last(b) || a.name.localeCompare(b.name);
  });
}

// One thing they did well that the tracker can prove, not mentioned before. About doing it right, never about betting more.
function findWin(d: Record<string, unknown>, profit: number, used: string[], now: number, pick = 0) {
  const n = (v: unknown) => Number(v) || 0, from = sydney(now - 21 * DAY), today = sydney(now);
  const alive = (k: string) => ((Array.isArray(d?.[k]) ? d[k] : []) as Record<string, unknown>[]).filter((x) => !x.deleted);
  const bets = alive("bets").filter((b) => String(b.date || "").slice(0, 10) >= from && String(b.date).slice(0, 10) <= today && b.result !== "Void");
  const done = alive("bonuses").filter((b) => b.createdAt && sydney(new Date(String(b.createdAt)).getTime()) >= from && ["Win", "Loss"].includes(String(b.result)))
    .map((b) => {
      const amt = n(b.bonusAmount), o = n(b.fixedOdds), lo = n(b.layOdds), ls = n(b.layStake), laid = ls > 0 && lo > 0;
      const cash = b.result === "Win" ? (o ? (o - 1) * amt : 0) - (laid ? ls * (lo - 1) : 0) : laid ? ls * 0.9 : 0;
      return { id: String(b.id), amt, laid, cash };
    });
  const recent = done.reduce((t, b) => t + b.cash, 0) + bets.reduce((t, b) => t + (b.result === "Win" ? (n(b.fixedOdds) - 1) * n(b.stake) : b.result === "Bonus" || (b.result === "Loss" && b.betCategory !== "bonus") ? -n(b.stake) : 0), 0);
  const rough = recent < -50;
  const wins: { key: string; them: string; you: string }[] = [];
  const good = done.filter((b) => b.laid && b.amt > 0 && b.cash / b.amt >= 0.7 && b.cash <= b.amt && !used.includes("bonus:" + b.id));
  if (good.length) {
    const cash = "$" + Math.floor(good.reduce((t, b) => t + b.cash, 0)), face = "$" + Math.round(good.reduce((t, b) => t + b.amt, 0));
    const what = good.length === 1 ? `a ${face} bonus bet into ${cash} cash` : `${good.length} bonus bets (${face}) into ${cash} cash, each at 70% or better`;
    wins.push({ key: good.map((b) => "bonus:" + b.id).join(","), them: `Turned ${what}.`, you: `you turned ${good.length === 1 ? what : `${good.length} bonus bets into ${cash} cash`}` });
  }
  const np = bets.filter((b) => b.betCategory === "non-promo" && n(b.fixedOdds) && n(b.bsp));
  const avg = np.reduce((t, b) => t + n(b.fixedOdds) / n(b.bsp), 0) / (np.length || 1) * 100;
  if (np.length >= 5 && avg >= 95) wins.push({ key: "price:" + today.slice(0, 7), them: `Averaged ${Math.floor(avg)}% of BSP across ${np.length} non-promos in the last 3 weeks (aim is 95%).`, you: "you've been getting really good prices on your non-promos" });
  const old = bets.filter((b) => String(b.date).slice(0, 10) < sydney(now - 2 * DAY));
  if (old.length >= 10 && old.every((b) => b.result && b.result !== "Pending" && (b.betCategory !== "non-promo" || n(b.bsp)))) wins.push({ key: "tidy:" + today.slice(0, 7), them: `Tracker is fully up to date: all ${old.length} bets from the last 3 weeks have results, and BSPs where needed.`, you: "you've kept your tracker completely up to date, which makes a big difference" });
  const mark = [10000, 7500, 5000, 4000, 3000, 2000, 1500, 1000, 500, 250].find((m) => profit >= m);
  if (mark && !rough) wins.push({ key: "profit:" + mark, them: `Past $${mark.toLocaleString("en-AU")} profit all up in the tracker.`, you: `you're past $${mark.toLocaleString("en-AU")} profit all up` });
  const fresh = wins.filter((w) => w.key.split(",").every((k) => !used.includes(k)));
  return { win: fresh.length ? fresh[pick % fresh.length] : null, rough, recent };
}

const HELLOS = ["how's your week been?", "how've you been?", "how's the week treating you?", "how's things, been up to much?"];
function checkinText(f: Facts, d: Record<string, unknown>, used: string[], contacted: string | undefined, ready: boolean, turn: number, now: number, pick = 0) {
  const { win, rough, recent } = findWin(d, Number(f.profit) || 0, used, now, pick);
  const quiet = f.idle_days === null || f.idle_days >= GAP_DAYS;
  const notes: string[] = [];
  if (f.idle_days === null) notes.push(`No bets logged yet${f.day !== null ? `, and they joined ${f.day} days ago` : ""}.`);
  else if (quiet) notes.push(`No bets for ${f.idle_days} days. Could just be a holiday, so the opener leaves betting out of it.`);
  if (rough) notes.push(`Rough run: down $${Math.round(-recent)} over the last 3 weeks.`);
  if (ready) notes.push("Their latest review says they're ready to move up.");
  if (f.finished) notes.push("They've finished the course.");
  const hi = `Hey ${firstName(f.name)}, ${HELLOS[(turn + pick) % HELLOS.length]}`;
  // Someone quiet is asked how they are and nothing else
  const opener = quiet ? `${hi} Just thought I'd say hi and see how you're going.`
    : win ? `${hi} Had a look at your tracker and ${win.you}. Nice work.` : `${hi} Anything you want a hand with?`;
  const last = contacted ? Math.floor((now - new Date(contacted).getTime()) / DAY) : null;
  const text = `<b>👋 Say hi to ${esc(f.name)}</b>\nCheckpoint ${f.checkpoint} · ${last === null ? "never marked as messaged" : `last marked as messaged ${last} days ago`}\n\n`
    + `<b>Win:</b> ${win ? esc(win.them) : "nothing that stands out lately, so the opener just asks how they are."}`
    + (notes.length ? `\n<b>Worth knowing:</b> ${esc(notes.join(" "))}` : "")
    + `\n\n<b>Rough opener, change it however you like:</b>\n<pre>${esc(opener)}</pre>`;
  // A win only counts as used once it has been put in an opener
  return { text, opener, win: win?.them || null, note: notes.join(" ") || null, key: !quiet && win ? win.key.split(",") : [] };
}

async function checkinData(now: number) {
  const [fa, ck, ct, lb, wr] = await Promise.all([
    admin.rpc("checkin_facts"), admin.from("coach_checkins").select("user_id,suggested_at,used,win_keys,away_until"),
    admin.from("coach_contacts").select("user_id,contacted_at"), admin.from("student_labels").select("user_id,status"),
    admin.from("weekly_reports").select("user_id,verdict,created_at").gte("created_at", new Date(now - 8 * DAY).toISOString()).order("created_at"),
  ]);
  for (const r of [fa, ck, ct, lb, wr]) if (r.error) throw new Error("checkins: " + r.error.message);
  return {
    facts: fa.data as Facts[], rows: new Map((ck.data as Checkin[]).map((c) => [c.user_id, c])),
    contacted: new Map((ct.data as { user_id: string; contacted_at: string }[]).map((c) => [c.user_id, c.contacted_at])),
    inactive: (lb.data as { user_id: string; status: string | null }[]).filter((l) => l.status && l.status !== "Active").map((l) => l.user_id),
    reviews: new Map((wr.data as { user_id: string; verdict: string; created_at: string }[]).map((r) => [r.user_id, r])), // newest wins
  };
}
// Writes one student's check-in and, unless dry, saves it, which also restarts their fortnight. pick asks for a different one.
async function makeCheckin(f: Facts, x: Awaited<ReturnType<typeof checkinData>>, now: number, dry: boolean, reminded: boolean, pick = 0) {
  const { data: u, error } = await admin.from("user_data").select("data").eq("user_id", f.user_id).maybeSingle();
  if (error) throw new Error("checkins: " + error.message);
  const c = x.rows.get(f.user_id);
  // A win from an earlier day counts as said. One from today may not have been sent yet, so it can come up again.
  const used = [...(c?.used || []), ...(c?.suggested_at && sydney(new Date(c.suggested_at).getTime()) !== sydney(now) ? c.win_keys || [] : [])];
  const t = checkinText(f, (u?.data || {}) as Record<string, unknown>, used, x.contacted.get(f.user_id), x.reviews.get(f.user_id)?.verdict === "ready", Math.floor(now / (7 * DAY)) + x.facts.indexOf(f), now, pick);
  const row = { user_id: f.user_id, suggested_at: new Date(now).toISOString(), reminded, win: t.win, note: t.note, opener: t.opener };
  if (!dry) {
    const { error: e } = await admin.from("coach_checkins").upsert({ ...row, used: [...new Set(used)], win_keys: t.key }, { onConflict: "user_id" });
    if (e) throw new Error("checkins: " + e.message);
  }
  return { row, text: t.text };
}
async function checkins(dry: boolean): Promise<Alert[]> {
  const now = Date.now(), x = await checkinData(now), out: Alert[] = [];
  const skip = new Set(x.inactive);
  for (const r of x.reviews.values()) if (now - new Date(r.created_at).getTime() < 2 * DAY) skip.add(r.user_id); // their review only just arrived
  // Three sendings a week, so this many a day gets round everyone in a fortnight
  for (const f of dueCheckins(x.facts, x.rows, x.contacted, skip, now).slice(0, Math.ceil(x.facts.length / 5))) {
    // Saved before sending: the dashboard shows it too, and a failed send can't turn into a daily repeat
    const { text } = await makeCheckin(f, x, now, dry, true);
    out.push({ kind: "checkins", key: `checkin:${f.user_id}:${sydney(now)}`, text, html: true, buttons: checkinButtons("c", f.user_id) });
  }
  return out;
}
// Afternoons, Wednesday to Friday: clear of Sunday's reviews and of the big racing day
function checkinTime(now: number) {
  const p = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(now));
  const g = (t: string) => p.find((x) => x.type === t)?.value || "";
  return ["Wed", "Thu", "Fri"].includes(g("weekday").slice(0, 3)) && Number(g("hour")) >= 12 && Number(g("hour")) < 20;
}

async function briefText(quietOn = false): Promise<string> {
  const now = Date.now();
  const since = new Date(now - DAY).toISOString();
  const lines: string[] = ["☀️ Daily brief"];
  const { data: leads } = await admin.from("leads").select("name,notes,status,created_at").eq("source", SOURCE).gte("created_at", new Date(now - 30 * DAY).toISOString());
  const waiting = (leads || []).filter((l: { notes: string | null; status: string }) => l.status === "New" && !/Approved/.test(l.notes || ""));
  const fresh = (leads || []).filter((l: { created_at: string }) => l.created_at >= since);
  lines.push(`Sign-ups: ${fresh.length} new in the last day, ${waiting.length} waiting for approval${waiting.length ? " (" + waiting.slice(0, 5).map((l: { name: string }) => l.name).join(", ") + ")" : ""}.`);
  const count = async (ev: string) => (await admin.from("join_events").select("id", { count: "exact", head: true }).eq("event", ev).gte("created_at", since)).count || 0;
  const [views, starts] = await Promise.all([count("view"), count("start")]);
  lines.push(`Join page (last day): ${views} opened, ${starts} started the form, ${fresh.length} sent.`);

  const { rows } = await loadStudents();
  let active = 0, betsToday = 0;
  const quiet: { id: string; days: number }[] = [];
  // With check-ins on, leave out anyone away, messaged or already suggested in the last fortnight: one nudge each
  const handled = new Set<string>();
  if (quietOn) {
    const since14 = new Date(now - GAP_DAYS * DAY).toISOString();
    const [{ data: ck }, { data: ct }] = await Promise.all([
      admin.from("coach_checkins").select("user_id,suggested_at,away_until"), admin.from("coach_contacts").select("user_id").gte("contacted_at", since14)]);
    for (const c of (ck || []) as { user_id: string; suggested_at: string | null; away_until: string | null }[])
      if ((c.away_until && c.away_until >= sydney(now)) || (c.suggested_at && new Date(c.suggested_at).toISOString() >= since14)) handled.add(c.user_id);
    for (const c of (ct || []) as { user_id: string }[]) handled.add(c.user_id);
  }
  for (const r of rows as { user_id: string; data: Record<string, unknown[]> }[]) {
    const bets = ((r.data?.bets || []) as { date?: string }[]).filter((b) => b.date);
    const recent = bets.filter((b) => now - new Date(b.date as string).getTime() < 2 * DAY).length;
    if (recent) { active++; betsToday += recent; }
    if (bets.length) {
      const last = Math.max(...bets.map((b) => new Date(b.date as string).getTime()));
      const days = Math.floor((now - last) / DAY);
      if (days >= QUIET_DAYS && days <= STALE_DAYS && !handled.has(r.user_id)) quiet.push({ id: r.user_id, days });
    }
  }
  lines.push(`Students: ${active} logged bets in the last 2 days (${betsToday} bets).`);
  if (quiet.length) {
    quiet.sort((a, b) => b.days - a.days);
    const names = [];
    for (const q of quiet.slice(0, 6)) names.push(`${(await who(q.id)).name} (${q.days}d)`);
    lines.push(`Quiet ${QUIET_DAYS}+ days: ${names.join(", ")}${quiet.length > 6 ? ` and ${quiet.length - 6} more` : ""}.`);
  } else if (!handled.size) lines.push(`Nobody has been quiet for ${QUIET_DAYS}+ days.`);
  const crit = await criteriaFindings(1, { way_out: true, bonus_low: true, out_range: false });
  lines.push(crit.length ? `Out of criteria in the last day: ${crit.length} (${crit.slice(0, 3).map((c) => c.text.replace(/^⚠️ /, "")).join("; ")}).` : "Nothing out of criteria in the last day.");
  // Monday's brief (Sunday evening UTC): say so if the Sunday reviews never got written
  if (new Date(now).getUTCDay() === 0) {
    const { count: written, error } = await admin.from("weekly_reports").select("user_id", { count: "exact", head: true }).gte("created_at", new Date(now - 2 * DAY).toISOString());
    if (error) lines.push("⚠️ Couldn't check this week's student reviews.");
    else if (!written) lines.push("⚠️ This week's student reviews were not written. Ask Claude in your project to run the Sunday student reviews.");
  }
  return lines.join("\n");
}

// Checks the live site: pages load, scripts parse, sign-up and admin endpoints answer. Returns what is failing.
async function smokeFailures(): Promise<string[]> {
  const bad: string[] = [];
  let acorn: { parse: (s: string, o: Record<string, unknown>) => unknown } | null = null;
  try { acorn = (await import("https://esm.sh/acorn@8.12.1")) as unknown as typeof acorn; } catch (_e) { /* parsing check skipped */ }
  const pages: [string, string][] = [["/", "MB TRACKER"], ["/join/", "Start the free course"], ["/coach/", "Coach Dashboard"],
    ["/privacy/", "Privacy Policy"], ["/terms/", "Terms and Conditions"], ["/refunds/", "Refund Policy"], ["/reset/", "Forgot your password?"], ["/free-course.js", "startFreeCourse"]];
  for (const [path, marker] of pages) {
    try {
      const r = await fetch(SITE + path + "?smoke=" + Date.now());
      const t = await r.text();
      if (!r.ok) { bad.push(`${path} returns ${r.status}`); continue; }
      if (!t.includes(marker)) bad.push(`${path} is missing "${marker}"`);
      if (acorn) {
        const scripts = path.endsWith(".js") ? [t] : [...t.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
        for (const code of scripts) {
          try { acorn.parse(code, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true }); }
          catch (e) { bad.push(`${path} script error: ${(e as Error).message}`); }
        }
      }
    } catch (e) { bad.push(`${path} could not be fetched (${(e as Error).message})`); }
  }
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const base = Deno.env.get("SUPABASE_URL")!;
  // Called without a student signed in, so the right answer is a polite no. Nothing is sent and no AI is used.
  for (const [fn, status, what] of [["coach-chat", 401, "AI coach"], ["forgot-password", 400, "forgot password"]] as [string, number, string][]) {
    try {
      const r = await fetch(`${base}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${anon}` }, body: "{}" });
      if (r.status !== status) bad.push(`${what} endpoint gave an unexpected answer (${r.status})`);
    } catch (e) { bad.push(`${what} endpoint unreachable (${(e as Error).message})`); }
  }
  try {
    const r = await fetch(`${base}/functions/v1/free-signup`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${anon}` },
      body: JSON.stringify({ name: "", email: "x", over18: false }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status !== 400 || !String(j.error || "").includes("name")) bad.push(`sign-up endpoint gave an unexpected answer (${r.status})`);
  } catch (e) { bad.push(`sign-up endpoint unreachable (${(e as Error).message})`); }
  return bad;
}

async function gate(mode: string): Promise<boolean> {
  const key = "run:" + mode;
  const { data } = await admin.from("coach_alert_log").select("sent_at").eq("key", key).maybeSingle();
  if (data && Date.now() - new Date(data.sent_at).getTime() < GATE[mode] * 1000) return false;
  await admin.from("coach_alert_log").upsert({ key, sent_at: new Date().toISOString() });
  return true;
}

// Runs one mode. dry = list what would be sent, send nothing, record nothing.
async function run(mode: string, dry: boolean) {
  const prefs = await getPrefs();
  const results: { kind: string; text: string; status: string }[] = [];
  let ready: boolean | null = null; // buttons are left off if Telegram can't be told where taps go
  const deliver = async (kind: string, key: string | null, text: string, html = false, buttons?: Button[][]) => {
    if (!prefs.on[kind]) return;
    if (dry) { results.push({ kind, text, status: "would send" }); return; }
    if (!prefs.chat_id) { results.push({ kind, text, status: "not connected" }); return; }
    if (key) {
      const { data: seen } = await admin.from("coach_alert_log").select("key").eq("key", key).maybeSingle();
      if (seen) return;
    }
    if (buttons && ready === null) ready = await buttonsReady();
    const r = await send(prefs.chat_id, text, html, ready ? buttons : undefined);
    results.push({ kind, text, status: r.ok ? "sent" : "failed: " + r.error });
    if (r.ok && key) await admin.from("coach_alert_log").upsert({ key, sent_at: new Date().toISOString() });
  };
  if (mode === "scan") {
    for (const a of await scanAlerts(prefs)) {
      if (dry) { results.push({ kind: a.kind, text: a.text, status: "would send" }); continue; }
      await deliver(a.kind, a.key, a.text, a.html, a.buttons);
    }
  } else if (mode === "brief") {
    await deliver("daily_brief", null, await briefText(prefs.on.checkins));
  } else if (mode === "checkins") {
    if (!dry && !prefs.on.checkins) return results;
    for (const a of await checkins(dry)) {
      if (dry) results.push({ kind: a.kind, text: a.text, status: "would send" });
      else await deliver(a.kind, a.key, a.text, a.html, a.buttons);
    }
  } else if (mode === "smoke") {
    const bad = await smokeFailures();
    const { data: prev } = await admin.from("coach_alert_log").select("note").eq("key", "smoke_state").maybeSingle();
    const was = prev?.note || "";
    const now = bad.join(" | ");
    if (dry) results.push({ kind: "smoke_fail", text: bad.length ? "Failing: " + now : "All site checks pass", status: "checked" });
    else if (now !== was) {
      if (bad.length) await deliver("smoke_fail", null, "🚨 Site check failing:\n- " + bad.join("\n- "));
      else await deliver("smoke_fail", null, "✅ Site checks are passing again.");
      await admin.from("coach_alert_log").upsert({ key: "smoke_state", sent_at: new Date().toISOString(), note: now });
    }
  }
  return results;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    // Is the caller a signed-in coach?
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    let coach = false;
    const { data: u } = await admin.auth.getUser(token);
    if (u?.user?.email) {
      const { data: c } = await admin.from("coach_users").select("email").in("email", [u.user.email, u.user.email.toLowerCase()]).limit(1).maybeSingle();
      coach = !!c;
    }

    if (!coach) {
      // Scheduled runs: open but rate limited and idempotent
      const mode = String(body.mode || "");
      if (!(mode in GATE)) return json({ error: "Not authorised" }, 403);
      if (mode === "checkins" && !checkinTime(Date.now())) return json({ ok: true, skipped: "not the time" });
      if (!(await gate(mode))) return json({ ok: true, skipped: "ran recently" });
      await run(mode, false);
      return json({ ok: true });
    }

    const action = String(body.action || "");
    if (action === "status") {
      const prefs = await getPrefs();
      return json({ ok: true, token_set: !!Deno.env.get("TELEGRAM_BOT_TOKEN"), connected: !!prefs.chat_id, on: prefs.on, defaults: DEFAULTS });
    }
    if (action === "connect") {
      // Once buttons are set up, Telegram gives messages to coach-buttons instead, which notes the last chat
      const { data: seen } = await admin.from("coach_alert_log").select("note,sent_at").eq("key", "tg_last_chat").maybeSingle();
      const noted = seen && Date.now() - new Date(seen.sent_at).getTime() < 3600000 ? Number(seen.note) : null;
      const upd = noted ? { ok: true, result: [] } : await telegram("getUpdates", null, true);
      if (!upd.ok && !/webhook/i.test(upd.error || "")) return json({ error: upd.error }, 400);
      const msgs = ((upd.result || []) as { message?: { chat?: { id: number; type: string } } }[]).filter((m) => m.message?.chat?.type === "private");
      const chatId = noted ? noted : msgs.length ? msgs[msgs.length - 1].message!.chat!.id : null;
      if (!chatId) return json({ error: "Message your bot first (open it in Telegram and press Start), then try again." }, 400);
      const prefs = await getPrefs();
      const { error } = await admin.from("coach_settings").upsert({ key: "alerts", value: { chat_id: chatId, on: prefs.on }, updated_at: new Date().toISOString(), updated_by: u?.user?.email || null }, { onConflict: "key" });
      if (error) return json({ error: "Could not save: " + error.message }, 500);
      await send(chatId, "✅ Connected. You will get your coach alerts here.");
      return json({ ok: true });
    }
    if (action === "test") {
      const prefs = await getPrefs();
      if (!prefs.chat_id) return json({ error: "Not connected yet" }, 400);
      const r = await send(prefs.chat_id, "🔔 Test alert from your coach dashboard. If you can read this, alerts work.");
      return r.ok ? json({ ok: true }) : json({ error: r.error }, 400);
    }
    if (action === "suggest") {
      const now = Date.now(), x = await checkinData(now), f = x.facts.find((s) => s.user_id === String(body.user_id || ""));
      if (!f) return json({ error: "This person isn't counted as a student, so there is nothing to suggest." }, 404);
      const { row } = await makeCheckin(f, x, now, false, false, Math.max(0, Math.floor(Number(body.pick) || 0)) % 1000);
      return json({ ok: true, checkin: row });
    }
    if (action === "run") {
      const mode = String(body.mode || "");
      if (!(mode in GATE)) return json({ error: "Unknown mode" }, 400);
      return json({ ok: true, results: await run(mode, body.dry === true) });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
});
