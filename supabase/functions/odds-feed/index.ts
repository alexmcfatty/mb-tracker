// Supabase Edge Function: odds-feed
// Coach-only. Fetches odds from the paid feed (Arbifold) for the Odds tab, so the feed's key never reaches a browser.
// In the database it reads the coach list, keeps the phone alert settings (coach_settings, key "odds_watch") and notes which
// alerts were sent (coach_alert_log). It never touches student records.
//
// Calls:
//   { sport }           every game's win, line and total prices
//   { sport, events: [up to 3 ids] }   those games' player markets (about 1 credit a game)
//   { quote: { event, legs: [{ market, label, line }] } }   each bookie's real same game multi price (25 credits)
//   { usage: true }     the feed account's plan, credits left and limits (free)
// Starter plan only. Asking for any of these on a free account would start its one-off 24 hour trial, so each one checks the
// plan first and is refused here, before the feed sees it:
//   { sport, events, full: true }   the player markets plus the less common ones
//   { sport, events, more: true }   halves, quarters, periods and team totals
//   { promos: true } / { pickem: sport }   bet365 boosts and Dabble specials / Dabble's Pick'em board
//   { start: true }     the one call that is meant to start the trial. The screen warns and asks twice before sending it.
//   { watch: { get | save | test } }   phone alert settings. { watch: { run: true } } is the schedule's call (see odds_watch_cron.sql).
//   { closing: { sport, event, markets } }   the last prices before a game started (works on every plan)
// The first two return the feed's own shape: { data, meta, delay_minutes, credits_left }.
// Secrets: ODDS_API_KEY (the feed key). Optional: ODDS_DELAY_MINUTES (5 on the free plan, 1 on Hobby), shown on the screen.
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const FEED = "https://api.arbifold.com/v1/";
// The markets the tab shows, by sport. Asking for only these costs fewer credits than "main".
const MARKETS: Record<string, string> = {
  nba: "h2h,spreads,total_points_ou",
  nbl: "h2h,spreads,total_points_ou",
  nfl: "h2h,spreads,total_points_ou",
  nhl: "h2h,spreads,total_goals_ou",
  afl: "h2h,spreads",
  nrl: "h2h,spreads",
};
// Player markets, by sport. The Overs are in the plain key and the Unders in the "_ou" one. Ten keys cost one credit a call.
const PLAYERS: Record<string, string[]> = {
  nba: ["player_points", "player_rebounds", "player_assists", "player_made_threes", "player_points_rebounds_assists"],
  nbl: ["player_points", "player_rebounds", "player_assists", "player_made_threes", "player_points_rebounds_assists"],
  nfl: ["player_touchdowns", "player_passing_yards", "player_rushing_yards", "player_receiving_yards", "player_receptions"],
  nhl: ["player_goals", "player_assists", "player_points", "player_shots_on_goal"],
};
const PLAYERS_PLUS: Record<string, string[]> = {
  nba: ["player_points_assists", "player_points_rebounds", "player_rebounds_assists", "player_steals", "player_blocks"],
  nbl: ["player_points_assists", "player_points_rebounds", "player_rebounds_assists", "player_steals", "player_blocks"],
  nfl: ["player_passing_touchdowns"],
  nhl: [],
};
const HALVES = ["result_1st_half_2w", "spreads_1h", "1st_half_total_points_ou", "result_1st_quarter_2w", "spreads_q1", "1st_quarter_total_points_ou", "team_totals_away", "team_totals_home"];
const MORE: Record<string, string[]> = {
  nba: HALVES, nbl: HALVES, nfl: HALVES,
  nhl: ["1st_period_money_line", "1st_period_spreads", "1st_period_total_goals_ou", "team_totals_away_goals", "team_totals_home_goals"],
};
// Every Australian bookie in the feed, and the sharp books. The feed charges by market, not by bookie, so one call for all of
// them costs half of what two calls did. The free /v1/bookmakers list shows any new ones to add.
const BOOKS = "123bet,allbets,bet365,bet777,betcha,betfocus,betnation,betr,betright,chasebet,colossalbet,dabble,elitebet,grsbet,hotbet,ladbrokes,neds,nextbet,palmerbet,pointsbet,puntsport,sportsbet,swiftbet,tab,tabtouch,teambet,topbet,unibet," +
  "pinnacle,kalshi,polymarket,novig,matchbook";
const KEEP_SECONDS = 90, KEEP_LIVE = 20; // two coaches, or a double press, share one paid pull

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

// deno-lint-ignore no-explicit-any
type Any = any;
const kept = new Map<string, { at: number; body: Promise<Any> }>();

let creditsLeft: number | null = null, creditsAt = 0;

// The feed starts the account's one-off free 24 hours by itself once the free credits run out. Only a coach may start that, so
// on the free plan nothing that costs credits is asked for once they are nearly gone. Asking how many are left is free.
const SPARE = 40, QUOTE_COST = 25;
async function spare(key: string, cost: number): Promise<void> {
  if (isStarter(plan) && Date.now() - planAt < 60000) return;
  if (creditsLeft !== null && creditsLeft >= 150 && Date.now() - creditsAt < 10 * 60000) return; // plenty a moment ago
  const p = await getPlan(key, true), left = p.credits_remaining == null ? NaN : Number(p.credits_remaining);
  if (isStarter(p) || left >= SPARE + cost) return;
  throw new Error(Number.isFinite(left)
    ? `Only ${left} free credits left this month. Using them up would start your one-off free 24 hours, so nothing more is read until they reset.`
    : "Could not check how many credits are left, so nothing was read. Try again soon.");
}

async function call(path: string, key: string, body?: unknown, meant = false): Promise<Any> {
  if (path !== "usage" && !meant) await spare(key, body ? QUOTE_COST : 0);
  const ask = () => fetch(FEED + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Api-Key": key, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(body ? 30000 : 20000),
  });
  let r = await ask();
  if (r.status === 429) {
    // either one call too many this second (wait and ask once more) or the month's credits are gone
    const why = await r.clone().text();
    if (!/credits_exhausted|daily_limit/.test(why)) { await new Promise((ok) => setTimeout(ok, 1500)); r = await ask(); }
  }
  const left = r.headers.get("x-credits-remaining");
  if (left !== null && left !== "") { creditsLeft = Number(left); creditsAt = Date.now(); }
  if (!r.ok) {
    const text = await r.text();
    console.error("odds feed", path.split("?")[0], r.status, text.slice(0, 300));
    if (/plan_upgrade_required/.test(text)) { planAt = 0; throw new Error(NOT_ON); }
    throw new Error(/promos_unavailable/.test(text) ? "The feed is still loading its boosts. Try again in a few seconds." : /sgm_daily_limit/.test(text) ? "Today's multi quotes are used up. The feed's plan sets how many you get a day."
      : /unknown_event/.test(text) ? "This game has started or is gone from the feed."
      : /unknown_leg|bad_legs/.test(text) ? "One of these legs can't be priced any more. Take it out, or refresh the game."
      : r.status === 401 || r.status === 403 ? "The odds feed refused the key. Check ODDS_API_KEY."
      : r.status === 402 || r.status === 429 ? "The odds feed's limit is reached. Try again later."
      : "The odds feed did not answer properly. Try again.");
  }
  return await r.json();
}

// The account's plan, straight from the feed. Kept for a minute.
const NOT_ON = "This needs the Starter plan, and the feed says it isn't on.";
let plan: Any = null, planAt = 0;
async function getPlan(key: string, fresh = false): Promise<Any> {
  if (fresh || !plan || Date.now() - planAt > 60000) { plan = (await call("usage", key)).data || {}; planAt = Date.now(); }
  return plan;
}
const isStarter = (p: Any) => Array.isArray(p?.categories) && p.categories.includes("alternate") && !(p.unlock?.until && Date.parse(p.unlock.until) <= Date.now());
const planOut = (p: Any) => ({ plan: p.plan, categories: p.categories, unlock: p.unlock || null, delay_s: p.delay_s, credits_limit: p.credits_limit, credits_remaining: p.credits_remaining, sgm_daily_limit: p.sgm_daily_limit, sgm_used_today: p.sgm_used_today });

// Leave out what the tab doesn't use, so it loads quickly on a phone
function slim(res: Any): Any {
  const list = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
  return {
    data: list.map((e: Any) => ({
      id: e.id, home: e.home, away: e.away, commence_time: e.commence_time,
      markets: (e.markets || []).map((m: Any) => ({
        key: m.key, category: m.category, participant: m.participant,
        outcomes: (m.outcomes || []).map((o: Any) => ({
          name: o.name, label: o.label, line: o.line, player: o.player, fair: o.fair?.prob ?? null,
          prices: (o.prices || []).map((p: Any) => ({ bookmaker: p.bookmaker, price: p.price, read_at: p.read_at, deep_link: p.deep_link, single_only: p.single_only })),
        })),
      })),
    })),
    meta: { snapshot_at: res.meta?.snapshot_at || new Date().toISOString() },
  };
}

const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{6,80}$/.test(v);

// Every bookie's own price for a same game multi. Only what the feed needs is passed on.
async function quote(q: Any, key: string): Promise<Response> {
  const legs = Array.isArray(q?.legs) ? q.legs : [];
  const good = isId(q?.event) && legs.length >= 2 && legs.length <= 6 && legs.every((l: Any) =>
    typeof l?.market === "string" && /^[a-z0-9_]{2,80}$/.test(l.market) &&
    typeof l.label === "string" && l.label.length > 0 && l.label.length <= 120 &&
    (l.line === null || Number.isFinite(l.line)));
  if (!good) return json({ error: "A multi needs 2 to 6 legs from one game." }, 400);
  const res = await call("sgm/price", key, { event_id: q.event, legs: legs.map((l: Any) => ({ market: l.market, label: l.label, line: l.line })) });
  return json({ quoted: res.data?.quoted || [], refused: res.data?.refused || [], credits_used: res.meta?.credits_used ?? null, credits_left: creditsLeft });
}

// ── PHONE ALERTS ── Off unless a coach turns them on. The schedule calls every 5 minutes; with alerts off it stops at the first line.
const WATCH_KEY = "odds_watch", RUN_KEY = "odds_watch_run", STALE = 10 * 60000;
const getSetting = async (key: string) => (await admin.from("coach_settings").select("value").eq("key", key).maybeSingle()).data?.value as Any;
const saveWatch = async (value: Any, by: string | null) => {
  const { error } = await admin.from("coach_settings").upsert({ key: WATCH_KEY, value, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "key" });
  if (error) throw new Error("Could not save the alert settings.");
};
async function telegram(text: string): Promise<void> {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN"), chat = (await getSetting("alerts"))?.chat_id;
  if (!token || !chat) throw new Error("Connect Telegram first: coach dashboard, Phone alerts.");
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3900), disable_web_page_preview: true }) });
  if (!r.ok) throw new Error("Telegram did not take the message.");
}
// Same margin removal as the tab (power method)
export function fairProbs(odds: number[]): number[] | null {
  if (odds.length < 2 || odds.some((o) => !(o > 1))) return null;
  const q = odds.map((o) => 1 / o); let lo = 0.05, hi = 20;
  for (let i = 0; i < 70; i++) { const k = (lo + hi) / 2; if (q.reduce((a, x) => a + x ** k, 0) > 1) lo = k; else hi = k; }
  const p = q.map((x) => x ** ((lo + hi) / 2)), t = p.reduce((a, x) => a + x, 0);
  return p.map((x) => x / t);
}
const STAT = (k: string) => k.replace(/^player_/, "").replace(/_/g, " ");
// Bets that beat the coach's own fair price, from one answer of the feed
export function watchBets(res: Any, cfg: Any, now: number): Any[] {
  const out: Any[] = [], sharp = new Set(["pinnacle", "kalshi", "polymarket", "novig", "matchbook"]), only = new Set(cfg.books || []);
  for (const e of res.data || []) {
    const start = Date.parse(e.commence_time); if (!(start > now)) continue;
    const lines = new Map<string, Any[]>();
    for (const m of e.markets || []) {
      const base = m.key.replace(/_ou$/, ""), player = m.category === "player";
      if (!player && !["h2h", "spreads", "total_points_ou", "total_goals_ou"].includes(m.key)) continue;
      for (const o of m.outcomes || []) {
        if (player && (!o.player || / [+&] /.test(o.player) || !/^(Over|Under)$/.test(o.name))) continue;
        const l = o.line == null ? "" : m.key === "spreads" && o.name === e.away ? 0 - o.line : +o.line;
        const k = [base, player ? o.player : "", l].join("|");
        if (!lines.has(k)) lines.set(k, []);
        lines.get(k)!.push({ o, stat: player ? STAT(base) : base, px: new Map((o.prices || []).filter((p: Any) => p.price > 1 && !p.single_only && now - Date.parse(p.read_at) <= STALE).map((p: Any) => [p.bookmaker, +p.price])) });
      }
    }
    for (const [k, sides] of lines) {
      if (sides.length !== 2 || sides[0].o.name === sides[1].o.name) continue;
      let total = 0; const prob = [0, 0];
      for (const b in cfg.weights || {}) {
        const w = +cfg.weights[b], f = w > 0 && sides.every((s) => s.px.has(b)) ? fairProbs(sides.map((s) => s.px.get(b))) : null;
        if (f) { total += w; f.forEach((v, i) => prob[i] += v * w); }
      }
      if (!total) continue;
      sides.forEach((s, i) => {
        const soft = [...s.px].filter(([b]) => !sharp.has(b)).sort((a, b) => b[1] - a[1]);
        const hit = soft.find(([b]) => !only.size || only.has(b)); if (!hit) return;
        const others = soft.filter(([b]) => b !== hit[0]).map((x) => x[1]), p = prob[i] / total, edge = hit[1] * p - 1;
        if (hit[1] > cfg.maxOdds || edge * 100 < cfg.minEv || (others.length > 1 && hit[1] > 1.15 * Math.max(...others))) return;
        const line = s.o.line == null ? " to win" : s.stat === "spreads" ? ` ${s.o.line > 0 ? "+" : ""}${s.o.line}` : ` ${s.o.line}${s.o.player ? " " + s.stat : " " + (s.stat.includes("goals") ? "goals" : "points")}`;
        out.push({ key: `odds:${e.id}:${k}:${s.o.name}`.slice(0, 300), edge, text: `+${(edge * 100).toFixed(1)}%  ${s.o.player ? s.o.player + " " : ""}${s.o.name}${line}\n${hit[1].toFixed(2)} at ${hit[0]} (fair ${(1 / p).toFixed(2)})\n${e.away} at ${e.home}, ${new Date(start).toLocaleString("en-AU", { timeZone: "Australia/Sydney", weekday: "short", hour: "numeric", minute: "2-digit" })}` });
      });
    }
  }
  return out.sort((a, b) => b.edge - a.edge);
}
async function runWatch(key: string): Promise<Response> {
  const cfg = await getSetting(WATCH_KEY);
  if (!cfg?.on) return json({ off: true });
  // Claim this turn in one step, so many calls at once still make only one run. No claim, no run.
  const due = new Date(Date.now() - (Math.max(5, +cfg.every || 10) - 1) * 60000).toISOString(), at = new Date().toISOString();
  const { data: claimed } = await admin.from("coach_alert_log").update({ sent_at: at }).eq("key", RUN_KEY).lt("sent_at", due).select("key");
  if (!claimed?.length && (await admin.from("coach_alert_log").insert({ key: RUN_KEY, sent_at: at })).error) return json({ waiting: true });
  const p = await getPlan(key, true);
  if (!isStarter(p)) {
    await saveWatch({ ...cfg, on: false }, "odds-feed");
    await telegram("Odds alerts are off: the odds feed is no longer on the Starter plan.").catch(() => {});
    return json({ ended: true });
  }
  const now = Date.now(), found: Any[] = [];
  for (const sport of (cfg.sports || []).filter((s: string) => Object.hasOwn(MARKETS, s))) {
    try {
      const to = new Date(now + 12 * 3600000).toISOString().slice(0, 19) + "Z";
      const main = await call(`sports/${sport}/odds?markets=${MARKETS[sport]}&commence_to=${to}&bookmakers=${BOOKS}`, key);
      found.push(...watchBets(main, cfg, now));
      const soon = (main.data || []).filter((e: Any) => Date.parse(e.commence_time) > now && Date.parse(e.commence_time) < now + 3 * 3600000).slice(0, 6).map((e: Any) => e.id);
      if (soon.length && PLAYERS[sport]) found.push(...watchBets(await call(`sports/${sport}/odds?markets=${PLAYERS[sport].flatMap((k) => [k, k + "_ou"]).join(",")}&event_ids=${soon.join(",")}&bookmakers=${BOOKS}`, key), cfg, now));
    } catch (e) { console.error("watch", sport, e instanceof Error ? e.message : e); }
  }
  if (!found.length) return json({ found: 0 });
  found.sort((a, b) => b.edge - a.edge);
  const top = found.slice(0, 60), { data: seen, error: sErr } = await admin.from("coach_alert_log").select("key").in("key", top.map((f) => f.key));
  if (sErr) return json({ error: "log" }, 500);
  const old = new Set((seen || []).map((x: Any) => x.key)), fresh = top.filter((f) => !old.has(f.key)).slice(0, 6);
  if (!fresh.length) return json({ found: found.length, sent: 0 });
  await telegram(`${fresh.length === 1 ? "A bet" : fresh.length + " bets"} above fair price\n\n${fresh.map((f) => f.text).join("\n\n")}\n\nCheck the price is still there before you bet.`);
  await admin.from("coach_alert_log").upsert(fresh.map((f) => ({ key: f.key, sent_at: new Date().toISOString() })));
  return json({ found: found.length, sent: fresh.length });
}
// Only known fields, each within limits, are ever stored
function cleanWatch(v: Any): Any {
  const num = (x: Any, lo: number, hi: number, d: number) => Number.isFinite(+x) ? Math.min(hi, Math.max(lo, +x)) : d;
  const weights: Record<string, number> = {};
  for (const b of ["pinnacle", "kalshi", "polymarket", "novig", "matchbook"]) if (+v?.weights?.[b] > 0) weights[b] = num(v.weights[b], 0, 100, 0);
  const list = (a: Any, ok: (x: string) => boolean) => (Array.isArray(a) ? a : []).filter((x: Any) => typeof x === "string" && ok(x)).slice(0, 40);
  return { on: v?.on === true, sports: list(v?.sports, (x) => Object.hasOwn(MARKETS, x)), every: num(v?.every, 5, 60, 10), minEv: num(v?.minEv, 0.5, 50, 2), maxOdds: num(v?.maxOdds, 1.1, 1000, 4), weights: Object.keys(weights).length ? weights : { pinnacle: 100 }, books: list(v?.books, (x) => /^[a-z0-9_]{2,30}$/.test(x)) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({})) || {};
    const key = Deno.env.get("ODDS_API_KEY");
    // The schedule has no coach signed in. This does nothing while alerts are off, and holds itself back while they are on.
    if (body.watch?.run === true) return key ? await runWatch(key) : json({ off: true });
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    const caller = (u?.user?.email || "").toLowerCase();
    if (!caller) return json({ error: "Not logged in" }, 401);
    const { data: coaches, error: cErr } = await admin.from("coach_users").select("email");
    if (cErr) throw new Error("Could not check the coach list");
    if (!(coaches || []).some((c: { email: string }) => c.email.toLowerCase() === caller)) return json({ error: "Not authorised as coach" }, 403);

    const noKey = () => json({ error: "The odds feed isn't connected yet." }, 503);
    // The one-off free 24 hours can only be started by the one coach named in coach_settings 'odds_start' ({"user": their id}).
    // No row means nobody can. Every other coach sees the same odds without the button.
    const mayStart = async () => {
      const { data } = await admin.from("coach_settings").select("value").eq("key", "odds_start").maybeSingle();
      return !!u?.user?.id && data?.value?.user === u.user.id;
    };
    if (body.usage === true) return key ? json({ ...planOut(await getPlan(key, true)), can_start: await mayStart() }) : noKey();
    if (body.start === true) {
      if (!key) return noKey();
      if (!(await mayStart())) return json({ error: "Only the coach who pays for the feed can start the free 24 hours." }, 403);
      if (!isStarter(await getPlan(key, true))) await call("promos?sport=nba", key, undefined, true).catch((e) => { if (!/boosts/.test(e.message)) throw e; });
      return json({ ...planOut(await getPlan(key, true)), can_start: true });
    }
    if (body.watch) {
      if (body.watch.test === true) { await telegram("Test from your odds alerts. They work."); return json({ ok: true }); }
      if (body.watch.save) {
        const w = cleanWatch(body.watch.save);
        if (w.on && !(key && isStarter(await getPlan(key)))) return json({ error: NOT_ON }, 403);
        if (w.on && !(await getSetting("alerts"))?.chat_id) return json({ error: "Connect Telegram first: coach dashboard, Phone alerts." }, 400);
        await saveWatch(w, caller); return json({ watch: w });
      }
      return json({ watch: await getSetting(WATCH_KEY) || { on: false } });
    }
    const paid = body.promos === true || body.pickem !== undefined || body.full === true || body.more === true;
    if (paid && !(key && isStarter(await getPlan(key)))) return json({ error: NOT_ON }, 403);
    if (body.promos === true) { const d = (await call(`promos?sport=${Object.keys(MARKETS).join(",")}`, key!)).data || {}; return json({ promos: d.promos || [], credits_left: creditsLeft }); }
    if (body.pickem !== undefined) {
      if (!Object.hasOwn(MARKETS, String(body.pickem))) return json({ error: "Unknown sport" }, 400);
      return json({ lines: (await call(`pickem?sport=${body.pickem}`, key!)).data || [], credits_left: creditsLeft });
    }
    if (body.closing) {
      const c = body.closing, own = [...Object.values(PLAYERS), ...Object.values(PLAYERS_PLUS)].flat().flatMap((k) => [k, k + "_ou"]), half: string[] = Object.values(MORE).flat();
      const ok = isId(c.event) && Array.isArray(c.markets) && c.markets.length >= 1 && c.markets.length <= 30 && c.markets.every((k: Any) => half.includes(k) || own.includes(k) || ["h2h", "spreads", "total_points_ou", "total_goals_ou"].includes(k));
      if (!ok) return json({ error: "That bet can't be checked." }, 400);
      if (!key) return noKey();
      if (c.markets.some((k: string) => half.includes(k)) && !isStarter(await getPlan(key))) return json({ error: NOT_ON }, 403);
      return json({ ...slim(await call(`events/${c.event}/closing?markets=${[...new Set(c.markets)].join(",")}&bookmakers=${BOOKS}`, key)), credits_left: creditsLeft });
    }
    const sport = String(body.sport || "");
    if (!body.quote && !Object.hasOwn(MARKETS, sport)) return json({ error: "Unknown sport" }, 400);
    const games = body.events ?? (body.event === undefined ? null : [body.event]);
    if (games && !(Array.isArray(games) && games.length >= 1 && games.length <= 3 && games.every(isId) && Object.hasOwn(PLAYERS, sport))) return json({ error: "No player markets for this game" }, 400);
    if (!key) return noKey();

    if (body.quote) return await quote(body.quote, key);

    const markets = !games ? MARKETS[sport] : body.more === true ? MORE[sport].join(",") : [...PLAYERS[sport], ...(body.full === true ? PLAYERS_PLUS[sport] : [])].flatMap((k) => [k, k + "_ou"]).join(",");
    const keep = isStarter(plan) ? KEEP_LIVE : KEEP_SECONDS;
    const path = `sports/${sport}/odds?markets=${markets}${games ? "&event_ids=" + [...games].sort().join(",") : ""}&bookmakers=${BOOKS}&include_links=true`;
    for (const [k, v] of kept) if (Date.now() - v.at > keep * 1000) kept.delete(k);
    let hit = kept.get(path);
    if (!hit) {
      hit = { at: Date.now(), body: call(path, key).then(slim) };
      kept.set(path, hit);
      const mine = hit;
      hit.body.catch(() => { if (kept.get(path) === mine) kept.delete(path); });
    }
    return json({ ...(await hit.body), delay_minutes: plan?.delay_s != null ? plan.delay_s / 60 : Number(Deno.env.get("ODDS_DELAY_MINUTES")) || 0, credits_left: creditsLeft });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
