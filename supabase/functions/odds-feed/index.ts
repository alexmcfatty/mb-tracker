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
//   { watch: { get | save: rules | notes: true/false | test | link | code } }   a coach's usual bets and whether to message them. { watch: { run: true } } is the schedule's call (see odds_watch_cron.sql).
//   { patterns: true }   what has been noted so far about which bookies slip up and when (see NOTES below; no credits)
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
  soccer: "result_match_3w,spreads,total_goals_ou",
  tennis: "h2h",
  cricket: "h2h",
  ufc: "h2h",
  ncaab: "h2h,spreads,total_points_ou",
  ncaaf: "h2h,spreads,total_points_ou",
};
// One "sport" here can be several of the feed's competitions, read in one call (ten at most).
const LEAGUES: Record<string, string> = { soccer: "epl,laliga,seriea,bundesliga,ligue1,aleague,ucl,uel,efl1,efl2" };
// Sports with a great many games are only read this many hours ahead, because the feed charges by the game.
const AHEAD: Record<string, number> = { soccer: 168, tennis: 168, ncaab: 48 };
const mainPath = (sport: string, hours?: number) => {
  const h = Math.min(hours ?? Infinity, AHEAD[sport] ?? Infinity);
  return `sports/${LEAGUES[sport] || sport}/odds?markets=${MARKETS[sport]}${h < Infinity ? "&commence_to=" + new Date(Math.ceil(Date.now() / 600000) * 600000 + h * 3600000).toISOString().slice(0, 19) + "Z" : ""}&bookmakers=${BOOKS}`;
};
// Pinnacle hardly prices these, so the exchanges set the fair price there
const ALT = new Set(["tennis", "cricket", "ufc", "ncaab", "ncaaf"]);
const EXCHANGES = ["kalshi", "polymarket", "novig", "matchbook", "smarkets", "sxbet"];
// Player markets, by sport. The Overs are in the plain key and the Unders in the "_ou" one. Ten keys cost one credit a call.
const PLAYERS: Record<string, string[]> = {
  nba: ["player_points", "player_rebounds", "player_assists", "player_made_threes", "player_points_rebounds_assists"],
  nbl: ["player_points", "player_rebounds", "player_assists", "player_made_threes", "player_points_rebounds_assists"],
  nfl: ["player_touchdowns", "player_passing_yards", "player_rushing_yards", "player_receiving_yards", "player_receptions"],
  nhl: ["player_goals", "player_assists", "player_points", "player_shots_on_goal"],
};
// also read for messages and the record: the softer markets that do have a fair price, mostly from their parts (COMBO) or another line
const PAIRS: Record<string, string[]> = { nba: ["player_points_assists", "player_points_rebounds", "player_rebounds_assists"],
  nfl: ["player_passing_completions", "player_passing_attempts", "player_rushing_attempts", "player_rushing_yards_receiving_yards", "player_interceptions_thrown"] };
const PLAYERS_PLUS: Record<string, string[]> = {
  nba: ["player_points_assists", "player_points_rebounds", "player_rebounds_assists", "player_steals", "player_blocks"],
  nbl: ["player_points_assists", "player_points_rebounds", "player_rebounds_assists", "player_steals", "player_blocks"],
  nfl: ["player_passing_touchdowns", "player_passing_completions", "player_passing_attempts", "player_rushing_attempts", "player_rushing_yards_receiving_yards", "player_interceptions_thrown", "player_field_goals_made"],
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
  "pinnacle,kalshi,polymarket,novig,matchbook,smarkets,sxbet";
const PROMO_SPORTS = "nba,nbl,nfl,nhl,afl,nrl,epl,tennis,cricket,ufc";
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
      id: e.id, sport: e.sport, home: e.home, away: e.away, commence_time: e.commence_time,
      markets: (e.markets || []).map((m: Any) => ({
        key: m.key, category: m.category, participant: m.participant,
        outcomes: (m.outcomes || []).map((o: Any) => ({
          name: o.name, label: o.label, line: o.line, player: o.player, fair: o.fair?.prob ?? null,
          prices: (o.prices || []).map((p: Any) => ({ bookmaker: p.bookmaker, price: p.price, read_at: p.read_at, deep_link: p.deep_link, link_type: p.link_type, single_only: p.single_only, ...(p.liquidity?.stake != null ? { liquidity: { stake: p.liquidity.stake } } : {}) })),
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
// "odds_watch" holds { notes, people: { [user id]: { the rules of one coach, on, chat_id, pending } } }
const getSetting = async (key: string) => {
  const { data, error } = await admin.from("coach_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error("Could not read the settings. Try again."); // never save over something that couldn't be read
  return data?.value as Any;
};
const saveWatch = async (value: Any, by: string | null) => {
  const { error } = await admin.from("coach_settings").upsert({ key: WATCH_KEY, value, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "key" });
  if (error) throw new Error("Could not save the alert settings.");
};
async function telegram(text: string, chat: number): Promise<void> {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token || !chat) throw new Error("Connect Telegram first.");
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3900), disable_web_page_preview: true }) });
  if (!r.ok) throw new Error("Telegram did not take the message.");
}
const NAMES: Record<string, string> = { tab: "TAB", tabtouch: "TABtouch", pointsbet: "PointsBet", betright: "BetRight", bet365: "bet365", palmerbet: "PalmerBet" };
const nameOf = (b: string) => NAMES[b] || b.replace(/_/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());
// Same margin removal as the tab (power method)
export function fairProbs(odds: number[]): number[] | null {
  if (odds.length < 2 || odds.some((o) => !(o > 1))) return null;
  const l = odds.map((o) => -Math.log(o)); let k = 1, p = l.map(Math.exp);
  for (let i = 0; i < 40; i++) {
    const g = p.reduce((a, x) => a + x, 0) - 1, d = g / p.reduce((a, x, j) => a + x * l[j], 0), n = Math.min(20, Math.max(0.05, k - d));
    const done = Math.abs(n - k) < 1e-13; k = n; p = l.map((x) => Math.exp(k * x)); if (done) break;
  }
  const t = p.reduce((a, x) => a + x, 0); return p.map((x) => x / t);
}
// ── A SECOND OPINION ── The same sums as crowdOf in odds.js: the other bookies' own fair chance, one answer for each platform, the middle
// one taken. null when fewer than 3 platforms price it. When it is lower than the sharp chance, the edge uses the point halfway between them.
const PLATFORM: Record<string, string> = { neds: "ladbrokes", betcha: "ladbrokes", tabtouch: "unibet", palmerbet: "sportsbet", teambet: "betfocus", chasebet: "betfocus" };
export function crowdOf(sides: { name: string; px: Map<string, number> }[], sharp: Set<string>): number[] | null {
  const g: Record<string, number[][]> = {};
  for (const b of new Set(sides.flatMap((s) => [...s.px.keys()]))) {
    if (sharp.has(b)) continue;
    const pr = sides.map((s) => s.px.get(b) || 0); let f: number[] | null = null;
    if (sides.length > 1 && pr.every(Boolean)) f = fairProbs(pr);
    else if (sides.length === 1) { if (pr[0] && /^(Over|Under)$/.test(sides[0].name)) f = [1 / pr[0] / 1.09]; }
    else if (sides.length === 2 && /^(Over|Under)$/.test(sides[0].name)) { const i = pr[0] ? 0 : 1, v = 1 / pr[i] / 1.09; f = i ? [1 - v, v] : [v, 1 - v]; }
    if (f) (g[PLATFORM[b] || b] ||= []).push(f);
  }
  const all = Object.values(g).map((v) => sides.map((_, i) => v.reduce((a, x) => a + x[i], 0) / v.length));
  if (all.length < 3) return null;
  return sides.map((_, i) => { const v = all.map((x) => x[i]).sort((a, b) => a - b), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; });
}
const base_ = (k: string) => k.split("|")[0];
const STAT = (k: string) => k.replace(/^player_/, "").replace(/_/g, " ");
// ── MONEY BEHIND THE FAIR PRICE ── US$: the most Pinnacle takes on it, or what can be bet at an exchange right now. The same sums as odds.js.
// Under these, or unknown, the stake is halved and the message says so. Pinnacle's usual limit on a player is $250 to $500.
const MONEY_MIN = { main: 1000, small: 250 };
// A bet this many hours off ties the money up, so those together never take more than half of what may ride at once, and a sooner
// bet goes first when the edges are close: each day past the first counts as 0.3% less edge. Only for the order, never the stake.
const FAR_H = 48;
export const rankOf = (edge: number, start: number, now: number) => edge - 0.003 * Math.max(0, (start - now) / 864e5 - 1);
const isSoccer = (e: Any) => (e.markets || []).some((m: Any) => m.key === "result_match_3w") && LEAGUES.soccer.split(",").includes(e.sport);
// one: lines with only an Over stay in too, where their fair price can come from another line (carried below)
// Every two-way (or win, draw, win) line of a game, with the prices that count: "market|player|line" and its sides
export function linesOf(e: Any, ok: (p: Any) => boolean, one = false): Map<string, { o: Any; stat: string; px: Map<string, number>; max: Map<string, number> }[]> {
  const lines = new Map<string, Any[]>(), soccer = isSoccer(e);
  for (const m of e.markets || []) {
    const base = m.key.replace(/_ou$/, ""), player = m.category === "player";
    if (!player && !["h2h", "spreads", "total_points_ou", "total_goals_ou"].includes(m.key) && !(soccer && m.key === "result_match_3w")) continue;
    for (const o of m.outcomes || []) {
      if (player && (!o.player || / [+&] /.test(o.player) || !/^(Over|Under)$/.test(o.name))) continue;
      const l = o.line == null ? "" : m.key === "spreads" && o.name === e.away ? 0 - o.line : +o.line;
      if (soccer && o.line != null && Math.abs(o.line % 1) !== 0.5) continue; // a goal line that can tie or half win isn't a plain bet
      const k = [base, player ? o.player : "", l].join("|"), px = new Map<string, number>(), max = new Map<string, number>();
      for (const p of o.prices || []) if (p.price > 1 && !p.single_only && ok(p)) { px.set(p.bookmaker, +p.price); if (p.liquidity?.stake > 0) max.set(p.bookmaker, +p.liquidity.stake); }
      if (!lines.has(k)) lines.set(k, []);
      lines.get(k)!.push({ o, stat: player ? STAT(base) : base, px, max });
    }
  }
  for (const [k, sides] of lines) if (one && sides.length === 1 && (CARRY[e.sport]?.[base_(k)] || COMBO[e.sport]?.[base_(k)])) continue; else if (sides.length !== (k.startsWith("result_match_3w") ? 3 : 2) || new Set(sides.map((s) => s.o.name)).size !== sides.length) lines.delete(k);
  return lines;
}
// The sharp fair chance of each side, and the money behind it (the best of the sources used)
function sharpFair(sides: { px: Map<string, number>; max: Map<string, number> }[], weights: Any, alt: boolean): { p: number[]; money: number | null } | null {
  let total = 0, money: number | null = null; const prob = sides.map(() => 0);
  const add = (b: string, w: number, tight: boolean) => {
    if (!(w > 0) || !sides.every((s) => s.px.has(b))) return;
    const odds = sides.map((s) => s.px.get(b)!), f = tight && odds.reduce((a, x) => a + 1 / x, 0) > 1.03 ? null : fairProbs(odds); if (!f) return;
    total += w; f.forEach((v, i) => prob[i] += v * w);
    if (sides.every((s) => s.max.has(b))) money = Math.max(money || 0, Math.min(...sides.map((s) => s.max.get(b)!)));
  };
  for (const b in weights || {}) add(b, +weights[b], false);
  if (!total) for (const b of alt ? EXCHANGES : ["kalshi", "novig"]) add(b, 1, true); // same as the page
  return total ? { p: prob.map((v) => v / total), money } : null;
}
// ── THE SAME BET ON ANOTHER LINE ── The same sums as carried in odds.js, where they are explained: Pinnacle's chance on one line, moved to the next.
// Each of CARRY: [a, b, safe, reach], or {sd, safe} for a game total. cut 0 leaves the safety margin out (for closing prices).
// How often an NFL game is won by 0, 1, 2, 3... points against a smooth bell: 3, 7, 10 and 14 stand out. 3,000 games since 2015, and then within
// 1.4 points of Kalshi's own lines in 91 games it was not fitted on.
const NFL_WIN = [.07,.4,.42,1.37,.44,.42,.7,.91,.48,.18,.59,.27,.26,.31,.84,.29,.45,.82,.57,.31,.64,.82,.47,.67,1.06,.79,.74,.69];
const CARRY: Record<string, Record<string, Any>> = {nba:{player_points:[4.034,.878,.02],player_assists:[1.156,1.026,.013],player_rebounds:[1.099,1.114,.015],player_made_threes:[1.174,.974,.012],player_points_rebounds_assists:[4.878,.807,.02],player_steals:[1.09,1,.013,1,.15],player_blocks:[1.15,1,.016,1,.15],totals:{sd:17.36,safe:.01},spreads:{sd:12.62,safe:.015}},
  nfl:{player_touchdowns:[1,1,.009,1,.15],player_receptions:[1.224,.992,.013],player_rushing_yards:[10.993,1.128,.018,.5],player_receiving_yards:[14.747,1.127,.022,.5],player_passing_yards:[1.532,1.484,.03,.5],player_passing_completions:[5.951,.5,.015,.5],player_passing_attempts:[1.531,1.032,.016,.35],player_rushing_attempts:[1.216,1.114,.02,.5],player_interceptions_thrown:[1,1,.016,1,.15],player_rushing_yards_receiving_yards:[21.089,.957,.013,1],totals:{sd:12.68,safe:.014},spreads:{sd:11,safe:.016,reach:10,w:NFL_WIN}},
  nhl:{player_points:[1,1,.013,1,.15],player_assists:[1,1,.013,1,.15],player_goals:[1,1,.01,1,.15]}};
const LG=[76.18009172947146,-86.50532032941677,24.01409824083091,-1.231739572450155,.001208650973866179,-.000005395239384953];
const lgam = (x: number) => { let y=x,t=x+5.5,s=1.000000000190015;t-=(x+.5)*Math.log(t);for(const c of LG)s+=c/++y;return Math.log(2.5066282746310005*s/x)-t};
function betaInc(a: number, b: number, x: number): number { // the share of a beta curve below x
  if(x<=0)return 0;if(x>=1)return 1;if(x>(a+1)/(a+b+2))return 1-betaInc(b,a,1-x);
  let c=1,d=1/(1-(a+b)*x/(a+1)),h=d;
  for(let m=1;m<200;m++){let u=m*(b-m)*x/((a+2*m-1)*(a+2*m));d=1/(1+u*d);c=1+u/c;h*=d*c;u=-(a+m)*(a+b+m)*x/((a+2*m)*(a+2*m+1));d=1/(1+u*d);c=1+u/c;h*=d*c;if(Math.abs(d*c-1)<1e-8)break}
  return Math.exp(lgam(a+b)-lgam(a)-lgam(b)+a*Math.log(x)+b*Math.log(1-x))*h/a}
// the chance of more than k when the average is mu (a negative binomial: counts that spread more than chance alone)
const moreThan = (k: number, mu: number, c: number[]) => {const v=Math.max(c[0]*mu**c[1],mu*1.0005),p=mu/v;return 1-betaInc(mu*p/(1-p),Math.floor(k)+1,p)};
const AVG = new Map<string, number>();
function averageFor(k: number, p: number, c: number[]) { const id=k+'|'+p+'|'+c[0],h=AVG.get(id);if(h)return h;let lo=-3,hi=6.5;for(let i=0;i<26;i++){const m=(lo+hi)/2;if(moreThan(k,Math.exp(m),c)<p)lo=m;else hi=m}const r=Math.exp((lo+hi)/2);if(AVG.size>4000)AVG.clear();AVG.set(id,r);return r}
// the chance of winning by more than L when the average is mu. Landing on L gives the money back, so it doesn't count
function winBy(L: number, mu: number, c: Any): number { let a=0,b=0;for(let m=-60;m<=60;m++){const q=Math.exp(-((m-mu)**2)/2/c.sd/c.sd)*(c.w[Math.abs(m)]||1);if(m>L)a+=q;else if(m<L)b+=q}return a/(a+b)}
export function carry(k0: number, p0: number, k1: number, c: Any): number { if(c.w){const id=k0+'|'+p0+'|w';let m=AVG.get(id);if(m==null){m=0;let lo=-40,hi=40;for(let i=0;i<24;i++){m=(lo+hi)/2;if(winBy(k0,m,c)<p0)lo=m;else hi=m}AVG.set(id,m)}return winBy(k1,m,c)}return c.sd?Phi(zOf(p0)-(k1-k0)/c.sd):moreThan(k1,averageFor(k0,p0,c),c)}
// Points + rebounds + assists and the like have no sharp price at all, but each part does. The averages add up, and the parts move together a little
// (LINK). On 3,046 Kalshi lines of later games this came within 1.7 points, as close as the sums above.
const LINK: Record<string, number> = {nba:.15,nhl:0,nfl:-.1},COMBO: Record<string, Record<string, string[]>> = {nba:{player_points_assists:['player_points','player_assists'],player_points_rebounds:['player_points','player_rebounds'],player_rebounds_assists:['player_rebounds','player_assists'],player_points_rebounds_assists:['player_points','player_rebounds','player_assists']},nhl:{player_points:['player_goals','player_assists']},nfl:{player_rushing_yards_receiving_yards:['player_rushing_yards','player_receiving_yards']}},COMBO_SAFE=.02;
const spread = (mu: number, c: number[]) => Math.max(c[0] * mu ** c[1], mu * 1.0005);
function comboOver(k: number, mus: number[], cs: number[][], link: number): number {
  const v = mus.map((m, i) => spread(m, cs[i])), mu = mus.reduce((a, x) => a + x, 0); let t = v.reduce((a, x) => a + x, 0);
  for (let i = 0; i < v.length; i++) for (let j = 0; j < i; j++) t += 2 * link * Math.sqrt(v[i] * v[j]);
  return moreThan(k, mu, [t / mu, 1]);
}
const safeOf = (c: Any) => c.sd ? c.safe : c[2];
const bell = (z: number): number => {const t=1/(1+.2316419*Math.abs(z)),d=.3989423*Math.exp(-z*z/2),p=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-p:p};
const Phi = (z: number) => z<-8?0:z>8?1:bell(z);
const zOf = (p: number) => {let lo=-8,hi=8;for(let i=0;i<46;i++){const m=(lo+hi)/2;if(Phi(m)<p)lo=m;else hi=m}return(lo+hi)/2};
const KIN = new WeakMap<object, Map<string, string[]>>();
// deno-lint-ignore no-explicit-any
type Lines = Map<string, any[]>;
type Moved = { p: number[]; money: number | null; from: number | string };
function kinOf(lines: Lines, g: string): string[] {
  let kin = KIN.get(lines); if (!kin) { KIN.set(lines, kin = new Map()); for (const q of lines.keys()) { const x = q.slice(0, q.lastIndexOf("|")); kin.has(x) ? kin.get(x)!.push(q) : kin.set(x, [q]); } }
  return kin.get(g) || [];
}
const lineOf = (k: string) => +k.slice(k.lastIndexOf("|") + 1);
export function carried(lines: Lines, k: string, sport: string, weights: Any, cut = 1, away = ""): Moved | null {
  return k.endsWith("|") ? null : moved(lines, k, sport, weights, cut, away) || added(lines, k, sport, weights, cut);
}
function moved(lines: Lines, k: string, sport: string, weights: Any, cut: number, away: string): Moved | null {
  const g = k.slice(0, k.lastIndexOf("|")), base = base_(k), c = CARRY[sport]?.[/^total_/.test(base) ? "totals" : base], sides = lines.get(k)!, line = lineOf(k), up = base === "spreads" ? away : "Over"; if (!c) return null;
  const bell = !Array.isArray(c), far = (x: number) => Math.abs(x - line); let a: { line: number; p: number; money: number | null } | null = null;
  if (!bell && line % 1 === 0) return null;
  for (const q of kinOf(lines, g)) {
    const s = lines.get(q)!, x = lineOf(q); if (q === k || s.length !== 2 || !bell && x % 1 === 0 || a && (far(x) - far(a.line) || x - a.line) >= 0) continue;
    const f = sharpFair(s, weights, false), p = f && f.p[s.findIndex((y) => y.o.name === up)]; if (p && p >= (c[4] || .25) && p <= .75) a = { line: x, p, money: f!.money };
  }
  if (!a || far(a.line) > (bell ? c.reach || c.sd : Math.max(1, a.line * (c[3] || 1)))) return null;
  const q = carry(a.line, a.p, line, c); if (!(q >= .1 && q <= .95)) return null;
  return { p: sides.map((s) => Math.max(.001, (s.o.name === up ? q : 1 - q) - cut * safeOf(c))), money: a.money, from: a.line };
}
function added(lines: Lines, k: string, sport: string, weights: Any, cut: number): Moved | null {
  const parts = COMBO[sport]?.[base_(k)], who = k.split("|")[1], line = lineOf(k); if (!parts || line % 1 === 0) return null;
  const got: { mu: number; money: number | null }[] = [];
  for (const part of parts) {
    let a: { line: number; p: number; money: number | null } | null = null;
    for (const q of kinOf(lines, part + "|" + who)) {
      const s = lines.get(q)!, x = lineOf(q); if (s.length !== 2 || x % 1 === 0) continue;
      const f = sharpFair(s, weights, false), p = f && f.p[s.findIndex((y) => y.o.name === "Over")];
      if (p && p >= (CARRY[sport][part][4] || .25) && p <= .75 && (!a || (Math.abs(p - .5) - Math.abs(a.p - .5) || x - a.line) < 0)) a = { line: x, p, money: f!.money };
    }
    if (!a) return null; got.push({ mu: averageFor(a.line, a.p, CARRY[sport][part]), money: a.money });
  }
  const q = comboOver(line, got.map((x) => x.mu), parts.map((x) => CARRY[sport][x]), LINK[sport]); if (!(q >= .1 && q <= .9)) return null;
  return { p: lines.get(k)!.map((s) => Math.max(.001, (s.o.name === "Over" ? q : 1 - q) - cut * COMBO_SAFE)), money: got.every((x) => x.money! > 0) ? Math.min(...got.map((x) => x.money!)) : null,
    from: parts.map((x) => x.slice(7).replace(/_/g, " ")).join(", ").replace(/, ([\w ]+)$/, " and $1") };
}
// Bets that beat the coach's own fair price, from one answer of the feed.
// cfg.minMoney: an exchange price with less than this (US$) behind it doesn't count. cfg.all: every bookie that beats fair, not just the best.
export function watchBets(res: Any, cfg: Any, now: number): Any[] {
  const out: Any[] = [], sharp = new Set(["pinnacle", ...EXCHANGES]), kinds = new Set(cfg.kinds || []), only = new Set(cfg.books || []), least = +cfg.minMoney || 0;
  for (const e of res.data || []) {
    const start = Date.parse(e.commence_time); if (!(start > now)) continue;
    const soccer = isSoccer(e);
    const lines = linesOf(e, (p) => now - Date.parse(p.read_at) <= STALE && !(least && EXCHANGES.includes(p.bookmaker) && !(p.liquidity?.stake >= least)), true);
    for (const [k, sides] of lines) {
      const sf: { p: number[]; money: number | null; from?: number | string } | null = (sides.length > 1 ? sharpFair(sides, cfg.weights, ALT.has(e.sport)) : null) || carried(lines, k, e.sport, cfg.weights, 1, e.away); if (!sf) continue;
      const prob = sf.p, money = sf.money, player = !!sides[0].o.player, low = !(money! >= (player ? MONEY_MIN.small : MONEY_MIN.main));
      let crowd: number[] | null | undefined; // only worked out for a line with a price worth checking: bookies can lower an edge, never raise it
      sides.forEach((s, i) => {
        const soft = [...s.px].filter(([b]) => !sharp.has(b)).sort((a, b) => b[1] - a[1]);
        for (const hit of (cfg.all ? soft : soft.filter(([b]) => !only.size || only.has(b)).slice(0, 1))) {
          if (hit[1] > cfg.maxOdds || hit[1] < (cfg.minOdds || 0) || hit[1] * prob[i] > 1.15 || (hit[1] * prob[i] - 1) * 100 < cfg.minEv) continue;
          if (crowd === undefined) crowd = crowdOf(sides.map((s) => ({ name: s.o.name, px: s.px })), sharp);
          const others = soft.filter(([b]) => b !== hit[0]).map((x) => x[1]), sh = prob[i], p = crowd ? Math.min(sh, (sh + crowd[i]) / 2) : sh, edge = hit[1] * p - 1;
          const kind = player ? "players" : s.stat === "h2h" || s.stat === "result_match_3w" ? "h2h" : s.stat === "spreads" ? "spreads" : "totals";
          if ((kinds.size && !kinds.has(kind)) || edge * 100 < cfg.minEv || (others.length > 1 && hit[1] > 1.15 * Math.max(...others))) continue;
          const win = s.stat === "h2h" || s.stat === "result_match_3w";
          const line = win ? (s.o.name === "Draw" ? "" : " to win") : s.stat === "spreads" ? ` ${s.o.line > 0 ? "+" : ""}${s.o.line}` : ` ${s.o.line}${s.o.player ? " " + s.stat : " " + (s.stat.includes("goals") ? "goals" : "points")}`;
          const least_ = Math.ceil((1 + cfg.minEv / 100) / p * 100 - 1e-6) / 100, at = (s.o.prices || []).find((x: Any) => x.bookmaker === hit[0]), link = at?.deep_link;
          const name = soccer || ["tennis", "cricket", "ufc"].includes(e.sport) ? e.home + " v " + e.away : e.away + " at " + e.home;
          const why = [sf.from != null ? `Worked out from ${typeof sf.from === "number" ? "the sharp price on " + (kind === "spreads" ? ((l: number) => (l > 0 ? "+" : "") + l)(s.o.name === e.away ? 0 - sf.from : sf.from) : sf.from) : "their " + sf.from}` : "", low ? (money ? "Only US$" + Math.round(money).toLocaleString("en-AU") + " can go on at the fair price" : "No word on how much money is behind the fair price") : "", crowd ? "" : "Too few other bookies to check this one against"].filter(Boolean);
          out.push({ key: `odds:${e.id}:${k}:${s.o.name}`.slice(0, 300), edge, rank: rankOf(edge, start, now), book: hit[0], start, kind, stat: s.o.player ? k.split("|")[0] : "", same: [e.id, kind, s.o.player ? base_(k) : "", s.o.player || ""].join("|"),
            odds: hit[1], fair: 1 / p, thin: (crowd ? 0 : 1) + (low ? 1 : 0) + (sf.from != null ? 1 : 0), money, far: start - now > FAR_H * 3600000, least: least_, game: String(e.id),
            text: (stake: number, lowStake = 0) => `Bet ${stake ? "$" + stake + " " : ""}at ${nameOf(hit[0])}\n${s.o.player ? s.o.player + " " : ""}${s.o.name}${line}\n${hit[1].toFixed(2)}, still good down to ${least_.toFixed(2)}${lowStake && lowStake < stake ? `, but only $${lowStake} there` : ""} (+${(edge * 100).toFixed(1)}%)${why.length ? "\n" + why.join(". ") + (stake ? ", so keep it small" : "") : ""}\n${name}, ${new Date(start).toLocaleString("en-AU", { timeZone: "Australia/Sydney", weekday: "short", ...(start - now > 6 * 864e5 ? { day: "numeric", month: "short" } as const : {}), hour: "numeric", minute: "2-digit" })}${start - now > FAR_H * 3600000 ? `\nYour stake is tied up for about ${Math.round((start - now) / 864e5)} days` : ""}${/^https:\/\//.test(link || "") ? "\n" + (at.link_type === "bet_slip" ? "In your slip: " : "Find it here: ") + link : ""}` });
        }
      });
    }
  }
  return out.sort((a, b) => b.edge - a.edge);
}
// ── KELLY ── The same sums as kellyStakes in odds.js: down the bets in order, each one counted as placed before the next. 0 = don't bet.
const roundStake = (x: number) => { if (x < 5) return 0; const st = x >= 200 ? 25 : x >= 100 ? 10 : 5; return Math.floor(x / st + 1e-9) * st; };
// thin: how many doubts there are (too few bookies to check against, too little money behind the fair price). Each one halves the stake
const wantStake = (k: Any, odds: number, fair: number, thin = 0) => odds > fair ? .5 ** +thin * Math.min((odds / fair - 1) / (odds - 1) / k.frac, (odds < 1.5 ? Math.min(k.cap, 2) : k.cap) / 100) * k.bank : 0;
function stakesFor(k: Any, bets: Any[], riding: Any[]): number[] {
  let room = Math.max(0, k.bank * 0.2 - (k.open || 0) - riding.filter((r) => r.at > (k.at || 0)).reduce((a, r) => a + r.stake, 0));
  const per: Record<string, number> = {}; for (const r of riding) per[r.game] = (per[r.game] || 0) + r.stake;
  return bets.map((b) => { const s = roundStake(Math.min(wantStake(k, b.odds, b.fair, b.thin), b.far ? room - k.bank * 0.1 : room, Math.max(0, k.bank * k.cap / 50 - (per[b.game] || 0)))); room -= s; per[b.game] = (per[b.game] || 0) + s; return s; });
}
// ── NOTES ── Every time prices are read, the bets that beat fair are noted with the bookie, the day and how long before the
// start it was, and so is how many games were checked. Over weeks that shows which bookies make the same slip, and when.
// Always measured the same way, whatever the coach's own settings are. Kept in odds_finds and odds_looks (supabase/odds_notes.sql).
const NOTE = { weights: { pinnacle: 100 }, minEv: 2, maxOdds: 6, minMoney: 250, all: true };
const bucket = (h: number) => h < 3 ? 0 : h < 12 ? 3 : h < 24 ? 12 : h < 48 ? 24 : h < 96 ? 48 : 96; // hours before the start, from
async function note(res: Any, sport: string): Promise<void> {
  const at = Date.parse(res?.meta?.snapshot_at) || Date.now(), looks = new Map<string, number>();
  for (const e of res?.data || []) {
    const h = (Date.parse(e.commence_time) - at) / 3600000; if (!(h > 0)) continue;
    const kinds = new Set((e.markets || []).map((m: Any) => m.category === "player" ? "players" : m.key === "h2h" || m.key === "result_match_3w" ? "h2h" : m.key === "spreads" ? "spreads" : /^total_(points|goals)_ou$/.test(m.key) ? "totals" : ""));
    for (const k of kinds) if (k) looks.set(k + "|" + bucket(h), (looks.get(k + "|" + bucket(h)) || 0) + 1);
  }
  if (!looks.size) return;
  const finds = watchBets(res, NOTE, at).slice(0, 400).map((f) => ({ key: f.key.slice(5) + ":" + f.book, sport, book: f.book, kind: f.kind, stat: f.stat, edge: +f.edge.toFixed(4), price: f.odds, fair: +f.fair.toFixed(4), money: f.money, bucket: bucket((f.start - at) / 3600000), start: new Date(f.start).toISOString() }));
  const { error } = await admin.rpc("odds_note", { p_sport: sport, p_at: new Date(at).toISOString(), p_finds: finds, p_looks: [...looks].map(([k, n]) => ({ kind: k.split("|")[0], bucket: +k.split("|")[1], n })) });
  if (error) console.error("odds note", error.message);
}
// The odds never wait for the note, and a note that fails is only a gap in the record
const noteSoon = (res: Any, sport: string) => {
  const p = note(res, sport).catch((e) => console.error("odds note", e instanceof Error ? e.message : e));
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(p);
};
// The first look at real paid prices. While coach_settings has an 'odds_sample' row, the schedule waits for the feed to say the
// account PAYS for Starter (never during the free 24 hours), then saves one answer of each kind the page uses and removes the row.
// Only the function can read them (supabase/odds_samples.sql). It is how the paid screens get tested on real prices.
async function takeSamples(key: string): Promise<void> {
  const ask = await getSetting("odds_sample");
  if (!ask) return;
  const { count: saved } = await admin.from("odds_samples").select("id", { count: "exact", head: true });
  if (Number(saved) > MOST_SAMPLES) return console.error("samples: empty the table first"); // about 30 MB a set
  const p = await getPlan(key, true);
  // { free: "nba" } saves that sport's ordinary prices once, which the free plan includes, then leaves the row waiting for Starter
  if (Object.hasOwn(MARKETS, String(ask.free))) {
    const { data: took } = await admin.from("coach_settings").update({ value: { on: true } }).eq("key", "odds_sample").eq("value->>free", ask.free).select("key");
    if (!took?.length) return;
    const body = await call(mainPath(ask.free) + "&include_links=true", key).then(slim).catch((e: Any) => ({ error: String(e?.message || e) }));
    await admin.from("odds_samples").insert({ name: "free:" + ask.free, body });
    return;
  }
  // { markets: true } saves the list of every market the feed has for each sport, which costs no credits
  if (ask.markets === true) {
    const { data: took } = await admin.from("coach_settings").delete().eq("key", "odds_sample").select("key");
    if (took?.length) for (const sport of Object.keys(MARKETS)) await admin.from("odds_samples").insert({ name: "markets:" + sport, body: await call(`markets?sport=${sport}`, key).catch((e: Any) => ({ error: String(e?.message || e) })) });
    return;
  }
  if (!isStarter(p) || p.unlock || !(Number(p.credits_remaining) > 20000)) return;
  // { try: { nfl: ["player_x", ...] } } saves those markets for the next 4 games, to see who prices them before the tab reads them
  if (ask.try && typeof ask.try === "object") {
    const { data: took } = await admin.from("coach_settings").delete().eq("key", "odds_sample").select("key");
    if (took?.length) for (const sport of Object.keys(ask.try).filter((s) => Object.hasOwn(MARKETS, s)).slice(0, 4)) {
      const keys = (Array.isArray(ask.try[sport]) ? ask.try[sport] : []).filter((k: Any) => /^[a-z0-9_]{2,60}$/.test(k)).slice(0, 40);
      const body = await (async () => {
        const main = await call(mainPath(sport, 72), key), ids = (main.data || []).filter((e: Any) => Date.parse(e.commence_time) > Date.now() + 3600000).slice(0, 4).map((e: Any) => e.id).join(",");
        return slim(await call(`sports/${sport}/odds?markets=${keys.join(",")}&event_ids=${ids}&bookmakers=${BOOKS}`, key));
      })().catch((e: Any) => ({ error: String(e?.message || e) }));
      await admin.from("odds_samples").insert({ name: "try:" + sport, body });
    }
    return;
  }
  const { data: mine } = await admin.from("coach_settings").delete().eq("key", "odds_sample").select("key");
  if (!mine?.length) return; // another run took it
  const save = async (name: string, get: () => Promise<Any>) => {
    let body: Any, out: Any = null;
    try { body = out = await get(); } catch (e) { body = { error: e instanceof Error ? e.message : "failed" }; }
    const { error } = await admin.from("odds_samples").insert({ name, body });
    if (error) console.error("sample", name, error.message);
    return out;
  };
  await save("usage", () => Promise.resolve(planOut(p)));
  await save("promos", async () => (await call(`promos?sport=${PROMO_SPORTS}`, key)).data);
  for (const sport of Object.keys(MARKETS)) {
    const main = await save("main:" + sport, async () => slim(await call(mainPath(sport) + "&include_links=true", key)));
    if (!PLAYERS[sport]) continue;
    await save("pickem:" + sport, async () => (await call(`pickem?sport=${sport}`, key)).data);
    const ids = (main?.data || []).filter((e: Any) => Date.parse(e.commence_time) > Date.now()).slice(0, 2).map((e: Any) => e.id).sort().join(",");
    if (!ids) continue;
    const at = (m: string[]) => async () => slim(await call(`sports/${sport}/odds?markets=${m.join(",")}&event_ids=${ids}&bookmakers=${BOOKS}&include_links=true`, key));
    await save("players:" + sport, at([...PLAYERS[sport], ...(PLAYERS_PLUS[sport] || [])].flatMap((k) => [k, k + "_ou"])));
    if (MORE[sport]) await save("more:" + sport, at(MORE[sport]));
  }
}
// The credits are for a whole month. True while there are at least as many left as a steady month would have by now, less a margin.
const onPace = (p: Any, now = Date.now()) => {
  const d = new Date(now), from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth()), to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1);
  return !(Number(p?.credits_limit) > 0) || Number(p.credits_remaining) >= Number(p.credits_limit) * (to - now) / (to - from) * 0.8;
};
// One sport, this many hours ahead: its main prices, then the players of the soonest games the bookies have up
async function readAhead(sport: string, hours: number, most: number, players: boolean, key: string, links: string, use: (res: Any) => void | Promise<void>): Promise<void> {
  const now = Date.now(), main = await call(mainPath(sport, hours) + links, key); await use(main);
  if (!players || !PLAYERS[sport]) return;
  const up = (e: Any) => (e.markets || []).some((m: Any) => (m.outcomes || []).some((o: Any) => (o.prices || []).some((p: Any) => p.bookmaker !== "pinnacle" && !EXCHANGES.includes(p.bookmaker))));
  const ids = (main.data || []).filter((e: Any) => Date.parse(e.commence_time) > now && Date.parse(e.commence_time) < now + hours * 3600000 && up(e)).sort((a: Any, b: Any) => Date.parse(a.commence_time) - Date.parse(b.commence_time)).slice(0, most).map((e: Any) => e.id);
  for (let i = 0; i < ids.length; i += 6) await use(await call(`sports/${sport}/odds?markets=${[...PLAYERS[sport], ...(PAIRS[sport] || [])].flatMap((k) => [k, k + "_ou"]).join(",")}&event_ids=${ids.slice(i, i + 6).join(",")}&bookmakers=${BOOKS}${links}`, key));
}
const NEAR_H = 24, NEAR_GAMES = 12, FAR_GAMES = 30;
// On the paid plan only, the schedule can read every sport once an hour just to keep the record going: the next day each time, and the whole
// week every third hour. Two sports a call, because one run of the function may only use 2 seconds of computing.
async function keepNotes(key: string): Promise<Response> {
  let n = 0, p: Any = null;
  for (const sport of Object.keys(MARKETS)) {
    if (n >= 2) break;
    if (!(await claim("odds_notes_" + sport, 60))) continue;
    p ||= await getPlan(key, true);
    if (!isStarter(p) || p.unlock?.until || !(Number(p.credits_remaining) > 20000) || !onPace(p)) return json({ off: true });
    const far = await claim("odds_notes_far_" + sport, 180); n++;
    await readAhead(sport, far ? 168 : NEAR_H, far ? FAR_GAMES : NEAR_GAMES, true, key, "", (res) => note(res, sport)).catch((e) => console.error("notes", sport, e instanceof Error ? e.message : e));
  }
  return json(n ? { noted: n } : { waiting: true });
}
// ── EARLY AGAINST CLOSING ── After a game has started, the last prices before it did are read once, and each noted bet gets the fair price it
// closed at. Over time that shows whether a bet found days ahead is really better than one found on the day. About 1 credit a game.
async function closeNotes(key: string): Promise<void> {
  if (!(await claim("odds_close_run", 10))) return;
  const { data: due, error } = await admin.rpc("odds_due"); if (error) return console.error("odds due", error.message);
  if (!due?.length) return;
  const p = await getPlan(key, true); if (!isStarter(p) || p.unlock?.until || !(Number(p.credits_remaining) > 20000)) return;
  for (const g of due as { event: string; bases: string[] }[]) {
    if (!isId(g.event)) continue;
    const close: Record<string, number> = {};
    try {
      const marks = [...new Set(g.bases.flatMap((b) => [b, ...Object.values(COMBO).flatMap((c) => c[b] || [])]))].flatMap((b) => b.startsWith("player_") ? [b, b + "_ou"] : /^total_(points|goals)$/.test(b) ? [b + "_ou"] : [b]).filter((b) => /^[a-z0-9_]{2,80}$/.test(b));
      const res = await call(`events/${g.event}/closing?markets=${marks.join(",")}&bookmakers=pinnacle,kalshi,novig,${EXCHANGES.filter((b) => b !== "kalshi" && b !== "novig").join(",")}`, key), e = Array.isArray(res.data) ? res.data[0] : res.data;
      const lines = e && linesOf(e, (p) => !(EXCHANGES.includes(p.bookmaker) && !(p.liquidity?.stake >= NOTE.minMoney)));
      if (lines) for (const [k, sides] of lines) { const f = sharpFair(sides, NOTE.weights, ALT.has(e.sport)); if (f) sides.forEach((s, i) => close[`${k}:${s.o.name}`] = +(1 / f.p[i]).toFixed(4)); }
      // a bet whose fair price came from another line gets its closing price the same way
      const { data: open } = lines ? await admin.from("odds_finds").select("key").like("key", g.event + ":%").is("closed_at", null).limit(600) : { data: [] };
      for (const { key: full } of open || []) { const id = full.split(":").slice(1, -1).join(":"), at = id.lastIndexOf(":"), k = id.slice(0, at); if (id in close || lines!.has(k)) continue;
        lines!.set(k, [{ o: { name: id.slice(at + 1) } } as Any]); const f = carried(lines!, k, e.sport, NOTE.weights, 0, e.away); lines!.delete(k); if (f) close[id] = +(1 / f.p[0]).toFixed(4); }
    } catch (e) { const m = e instanceof Error ? e.message : ""; console.error("closing", m); if (!/gone from the feed/.test(m)) continue; } // tried again later
    const { error: cErr } = await admin.rpc("odds_closed", { p_event: g.event, p_close: close }); if (cErr) console.error("odds closed", cErr.message);
  }
}
// Claim a turn in one step, so many calls at once still make only one run
async function claim(k: string, minutes: number): Promise<boolean> {
  const due = new Date(Date.now() - (minutes - 1) * 60000).toISOString(), at = new Date().toISOString();
  const { data } = await admin.from("coach_alert_log").update({ sent_at: at }).eq("key", k).lt("sent_at", due).select("key");
  if (data?.length) return true;
  // not due yet is the usual answer, so that is asked first: a refused insert every time would bury real errors in the database's log
  const { data: had } = await admin.from("coach_alert_log").select("key").eq("key", k).maybeSingle();
  return !had && !(await admin.from("coach_alert_log").insert({ key: k, sent_at: at })).error;
}
// ── LIMITS ── This database also holds students' bets, so nothing here may grow without end. Once a day: the record keeps 90 days (the page reads 84),
// fewer if it ever passes MOST_ROWS (about 60 MB), and saved price samples go after a day. Only this function's own three tables.
const MOST_ROWS = 120000, MOST_SAMPLES = 60;
const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
async function tidy(): Promise<void> {
  if (new Date().getUTCMinutes() >= 10 || !(await claim("odds_tidy", 1440))) return;
  const went = async (q: Any) => { const { error } = await q; if (error) throw new Error(error.message); };
  await went(admin.from("odds_samples").delete().lt("at", daysAgo(1)));
  await went(admin.from("odds_looks").delete().lt("day", daysAgo(90).slice(0, 10)));
  for (const d of [90, 60, 45, 30, 21]) {
    await went(admin.from("odds_finds").delete().lt("first_at", daysAgo(d)));
    const { count, error } = await admin.from("odds_finds").select("key", { count: "exact", head: true });
    if (error || !(Number(count) > MOST_ROWS)) break;
  }
}
const awake = (c: Any, now: number) => { const h = +new Date(now).toLocaleString("en-AU", { timeZone: "Australia/Sydney", hour: "2-digit", hourCycle: "h23" }), a = c.from ?? 7, b = c.to ?? 23; return a === b || (a < b ? h >= a && h < b : h >= a || h < b); };
async function runWatch(key: string): Promise<Response> {
  const cfg = await getSetting(WATCH_KEY), now = Date.now();
  await tidy().catch((e) => console.error("tidy", e instanceof Error ? e.message : e));
  await closeNotes(key).catch((e) => console.error("closing", e instanceof Error ? e.message : e));
  const notes = cfg?.notes === true ? await keepNotes(key) : null;
  const on = Object.entries(cfg?.people || {}).filter(([, c]: Any) => c?.on && c.chat_id) as [string, Any][], up = on.filter(([, c]) => awake(c, now));
  if (!on.length) return notes || json({ off: true });
  if (!up.length) return notes || json({ asleep: true });
  if (!(await claim(RUN_KEY, Math.max(5, Math.min(...up.map(([, c]) => +c.every || 10)))))) return json({ waiting: true });
  const p = await getPlan(key, true);
  if (!isStarter(p)) {
    for (const [, c] of on) c.on = false;
    await saveWatch(cfg, "odds-feed");
    for (const [, c] of on) await telegram("Your bet alerts are off: the odds feed is no longer on the Starter plan.", c.chat_id).catch(() => {});
    return json({ ended: true });
  }
  // each sport is read once, as far ahead as the coach who looks furthest, then checked against each coach's own rules
  const found = new Map<string, Any[]>(up.map(([id]) => [id, []]));
  const check = (res: Any, sport: string) => { for (const [id, c] of up) if ((c.sports || []).includes(sport)) found.get(id)!.push(...watchBets(res, c, now).filter((f) => f.start <= now + (c.hours || 168) * 3600000)); };
  // The next day is read every time. Further out moves slowly, so that is read once an hour for each sport, three sports a run, and every
  // six hours when the month's credits are going too fast.
  const pace = onPace(p); let farLeft = 3;
  for (const sport of Object.keys(MARKETS)) {
    const who = up.filter(([, c]) => (c.sports || []).includes(sport)); if (!who.length) continue;
    const ahead = Math.max(...who.map(([, c]) => c.hours || 168)), players = who.some(([, c]) => !c.kinds?.length || c.kinds.includes("players"));
    try {
      const far = ahead > NEAR_H && farLeft > 0 && await claim("odds_far_" + sport, pace ? 60 : 360); if (far) farLeft--;
      await readAhead(sport, far ? ahead : Math.min(NEAR_H, ahead), far ? FAR_GAMES : NEAR_GAMES, players, key, "&include_links=true", (res) => { noteSoon(res, sport); check(res, sport); });
    } catch (e) { console.error("watch", sport, e instanceof Error ? e.message : e); }
  }
  let sent = 0, all = 0;
  for (const [id, c] of up) {
    // the best line of each bet only, nothing the coach already has a bet on, and never the same bet to the same coach twice
    const best = new Map<string, Any>();
    for (const f of found.get(id)!.sort((a, b) => b.rank - a.rank)) if (!best.has(f.same) && !(c.have || []).includes(f.same)) best.set(f.same, { ...f, key: `odds:${id}:${f.same}`.slice(0, 300) });
    const top = [...best.values()].slice(0, 60); all += top.length; if (!top.length) continue;
    const { data: seen, error: sErr } = await admin.from("coach_alert_log").select("key").in("key", top.map((f) => f.key));
    if (sErr) { console.error("watch log"); continue; }
    const old = new Set((seen || []).map((x: Any) => x.key)), k = c.kelly; let fresh = top.filter((f) => !old.has(f.key));
    if (k) {
      // bets already sent and not started yet count as placed. One with no stake left isn't sent, and can come back later
      const { data: was, error: wErr } = await admin.from("coach_alert_log").select("key,note,sent_at").like("key", `odds:${id}:%`).gt("sent_at", new Date(now - 35 * 864e5).toISOString()).limit(1000);
      if (wErr) { console.error("watch stakes"); continue; }
      const riding = (was || []).map((x: Any) => { const [stake, start] = String(x.note || "").split("|").map(Number); return { stake, start, at: Date.parse(x.sent_at), game: x.key.split(":").slice(2).join(":").split("|")[0] }; }).filter((r: Any) => r.stake > 0 && r.start > now);
      const st = stakesFor(k, fresh, riding); fresh = fresh.map((f, i) => ({ ...f, stake: st[i] })).filter((f) => f.stake);
    } else fresh = fresh.map((f) => ({ ...f, stake: +c.stake || 0 }));
    // not worth picking up the phone for, and the ones that should make the most first
    const makes = (f: Any) => (f.odds / f.fair - 1) * f.stake; fresh = fresh.filter((f) => makes(f) >= (c.worth ?? 1)).sort((a, b) => makes(b) - makes(a)).slice(0, 6);
    if (!fresh.length) continue;
    try { await telegram(`${fresh.length === 1 ? "This bet fits" : `These ${fresh.length} bets fit`} what you normally take\n\n${fresh.map((f) => f.text(f.stake, k && f.least < f.odds - 0.005 ? roundStake(wantStake(k, f.least, f.fair, f.thin)) : 0)).join("\n\n")}\n\nCheck the price first. Skip it if it has dropped below the "good down to" price.`, c.chat_id); }
    catch (e) { console.error("watch send", e instanceof Error ? e.message : e); continue; } // one coach's trouble doesn't hold up the other
    await admin.from("coach_alert_log").upsert(fresh.map((f) => ({ key: f.key, sent_at: new Date().toISOString(), note: f.stake + "|" + f.start })));
    sent += fresh.length;
  }
  return json({ found: all, sent });
}
// What the page may see: never a chat id or a code
const shown = (cfg: Any, id: string) => { const { chat_id, pending, ...c } = cfg?.people?.[id] || {}; return { ...c, on: c.on === true, connected: !!chat_id, notes: cfg?.notes === true, set: Array.isArray(c.sports) }; };
// Only known fields, each within limits, are ever stored
function cleanWatch(v: Any): Any {
  const num = (x: Any, lo: number, hi: number, d: number) => Number.isFinite(+x) ? Math.min(hi, Math.max(lo, +x)) : d;
  const weights: Record<string, number> = {};
  for (const b of ["pinnacle", ...EXCHANGES]) if (+v?.weights?.[b] > 0) weights[b] = num(v.weights[b], 0, 100, 0);
  const list = (a: Any, ok: (x: string) => boolean) => (Array.isArray(a) ? a : []).filter((x: Any) => typeof x === "string" && ok(x)).slice(0, 40);
  const k = v?.kelly, kelly = k && +k.bank > 0 ? { bank: num(k.bank, 1, 1e7, 0), frac: num(k.frac, 1, 20, 4), cap: num(k.cap, 0.5, 5, 2), open: num(k.open, 0, 1e7, 0), at: Date.now() } : null;
  return { on: v?.on === true, kelly, kinds: list(v?.kinds, (x) => ["h2h", "spreads", "totals", "players"].includes(x)), who: v?.who === "any" ? "any" : "mine", stake: num(v?.stake, 0, 100000, 50), hours: num(v?.hours, 1, 720, 168), worth: num(v?.worth, 0, 1000, 1), minOdds: num(v?.minOdds, 1, 1000, 1.5), from: num(v?.from, 0, 23, 7), to: num(v?.to, 0, 23, 23), minMoney: num(v?.minMoney, 0, 100000, 0), sports: list(v?.sports, (x) => Object.hasOwn(MARKETS, x)), every: num(v?.every, 5, 60, 10), minEv: num(v?.minEv, 0.5, 50, 2), maxOdds: num(v?.maxOdds, 1.1, 1000, 4), weights: Object.keys(weights).length ? weights : { pinnacle: 100 }, books: list(v?.books, (x) => /^[a-z0-9_]{2,30}$/.test(x)),
    have: (Array.isArray(v?.have) ? v.have : []).filter((x: Any) => typeof x === "string" && x.length < 160 && x.split("|").length === 4).slice(-100) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({})) || {};
    const key = Deno.env.get("ODDS_API_KEY");
    // The schedule has no coach signed in. This does nothing while alerts are off, and holds itself back while they are on.
    if (body.watch?.run === true) {
      if (key) { const w = takeSamples(key).catch((e) => console.error("samples", e instanceof Error ? e.message : e)); (globalThis as any).EdgeRuntime?.waitUntil?.(w); }
      return key ? await runWatch(key) : json({ off: true });
    }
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
      const id = String(u?.user?.id || ""), w = body.watch, cfg = await getSetting(WATCH_KEY) || {}, me = cfg.people?.[id] || {};
      if (!id) return json({ error: "Not logged in" }, 401);
      const put = async (next: Any, more: Any = {}) => { const all = { ...cfg, ...more, people: { ...(cfg.people || {}), [id]: next } }; await saveWatch(all, caller); return json({ watch: shown(all, id) }); };
      const paidUp = async () => !!key && isStarter(await getPlan(key));
      if (w.test === true) { await telegram("Test from your odds alerts. They work.", me.chat_id); return json({ ok: true }); }
      // Connecting a coach's own Telegram: the chat that last messaged the bot gets a code, and only whoever can read it can finish
      if (w.link === true) {
        const { data: last } = await admin.from("coach_alert_log").select("note,sent_at").eq("key", "tg_last_chat").maybeSingle();
        const chat = last && Date.now() - Date.parse(last.sent_at) < 15 * 60000 ? Number(last.note) : 0;
        if (!chat) {
          const bot = await fetch(`https://api.telegram.org/bot${Deno.env.get("TELEGRAM_BOT_TOKEN")}/getMe`).then((r) => r.json()).then((r) => r.result?.username).catch(() => "");
          return json({ bot: /^\w+$/.test(bot || "") ? "https://t.me/" + bot : "" });
        }
        const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
        await telegram(`Your code is ${code}. Type it into the Odds tab to get your bets here. If you didn't ask for this, ignore it.`, chat);
        await put({ ...me, pending: { chat, code, at: Date.now(), tries: 0 } }); return json({ ok: true });
      }
      if (w.code !== undefined) {
        const pd = me.pending, { pending: _, ...rest } = me;
        if (!pd || Date.now() - pd.at > 15 * 60000 || pd.tries >= 5) return json({ error: "That code has run out. Get a new one." }, 400);
        if (String(w.code).replace(/\D/g, "") !== pd.code) { await put({ ...me, pending: { ...pd, tries: pd.tries + 1 } }); return json({ error: "That isn't the code. Check the message and try again." }, 400); }
        return await put({ ...rest, chat_id: pd.chat });
      }
      if (typeof w.notes === "boolean") { if (w.notes && !(await paidUp())) return json({ error: NOT_ON }, 403); return await put(me, { notes: w.notes }); }
      if (w.save) {
        const c = cleanWatch(w.save);
        if (c.on && !(await paidUp())) return json({ error: NOT_ON }, 403);
        if (c.on && !me.chat_id) return json({ error: "Connect your Telegram first." }, 400);
        return await put({ ...c, ...(me.chat_id ? { chat_id: me.chat_id } : {}), ...(me.pending ? { pending: me.pending } : {}) });
      }
      return json({ watch: shown(cfg, id) });
    }
    if (body.patterns === true) {
      const { data, error } = await admin.rpc("odds_patterns");
      if (error) throw new Error("Could not read the record yet.");
      return json({ patterns: data });
    }
    const paid = body.promos === true || body.pickem !== undefined || body.full === true || body.more === true;
    if (paid && !(key && isStarter(await getPlan(key)))) return json({ error: NOT_ON }, 403);
    if (body.promos === true) { const d = (await call(`promos?sport=${PROMO_SPORTS}`, key!)).data || {}; return json({ promos: d.promos || [], credits_left: creditsLeft }); }
    if (body.pickem !== undefined) {
      if (!Object.hasOwn(MARKETS, String(body.pickem))) return json({ error: "Unknown sport" }, 400);
      return json({ lines: (await call(`pickem?sport=${body.pickem}`, key!)).data || [], credits_left: creditsLeft });
    }
    if (body.closing) {
      const c = body.closing, own = [...Object.values(PLAYERS), ...Object.values(PLAYERS_PLUS)].flat().flatMap((k) => [k, k + "_ou"]), half: string[] = Object.values(MORE).flat();
      const ok = isId(c.event) && Array.isArray(c.markets) && c.markets.length >= 1 && c.markets.length <= 30 && c.markets.every((k: Any) => half.includes(k) || own.includes(k) || ["h2h", "spreads", "total_points_ou", "total_goals_ou", "result_match_3w"].includes(k));
      if (!ok) return json({ error: "That bet can't be checked." }, 400);
      if (!key) return noKey();
      if (c.markets.some((k: string) => half.includes(k)) && !isStarter(await getPlan(key))) return json({ error: NOT_ON }, 403);
      return json({ ...slim(await call(`events/${c.event}/closing?markets=${[...new Set(c.markets)].join(",")}&bookmakers=${BOOKS}`, key)), credits_left: creditsLeft });
    }
    // Results for bets logged from the Odds tab. The feed charges 1 credit for every 10 it can settle, nothing for the rest.
    if (body.grade !== undefined) {
      const l = Array.isArray(body.grade) ? body.grade : [];
      const ok = l.length >= 1 && l.length <= 100 && l.every((b: Any) => b && typeof b.id === "string" && b.id.length <= 80 && isId(b.event_id) && typeof b.market === "string" && /^[a-z0-9_]{2,80}$/.test(b.market) &&
        typeof b.label === "string" && b.label.length > 0 && b.label.length <= 120 && (b.line == null || Number.isFinite(b.line)) && (b.price === undefined || +b.price > 1));
      if (!ok) return json({ error: "Those bets can't be checked." }, 400);
      if (!key) return noKey();
      const d = await call("grade", key, { bets: l.map((b: Any) => ({ id: b.id, event_id: b.event_id, market: b.market, label: b.label, ...(b.line == null ? {} : { line: b.line }), ...(b.price ? { price: +b.price } : {}) })) });
      return json({ graded: (d.data || []).map((r: Any) => ({ id: r.id, status: r.status, result: r.result, closing: r.closing ? { clv_fair_pct: r.closing.clv_fair_pct ?? null } : null })), credits_left: creditsLeft });
    }
    const sport = String(body.sport || "");
    if (!body.quote && !Object.hasOwn(MARKETS, sport)) return json({ error: "Unknown sport" }, 400);
    const games = body.events ?? (body.event === undefined ? null : [body.event]);
    if (games && !(Array.isArray(games) && games.length >= 1 && games.length <= 3 && games.every(isId) && Object.hasOwn(PLAYERS, sport))) return json({ error: "No player markets for this game" }, 400);
    if (!key) return noKey();

    if (body.quote) return await quote(body.quote, key);

    const markets = !games ? "" : body.more === true ? MORE[sport].join(",") : [...PLAYERS[sport], ...(body.full === true ? PLAYERS_PLUS[sport] : [])].flatMap((k) => [k, k + "_ou"]).join(",");
    const keep = isStarter(plan) ? KEEP_LIVE : KEEP_SECONDS;
    const path = (games ? `sports/${sport}/odds?markets=${markets}&event_ids=${[...games].sort().join(",")}&bookmakers=${BOOKS}` : mainPath(sport)) + "&include_links=true";
    for (const [k, v] of kept) if (Date.now() - v.at > keep * 1000) kept.delete(k);
    let hit = kept.get(path);
    if (!hit) {
      hit = { at: Date.now(), body: call(path, key).then((raw) => { if (!body.more) noteSoon(raw, sport); return slim(raw); }) };
      kept.set(path, hit);
      const mine = hit;
      hit.body.catch(() => { if (kept.get(path) === mine) kept.delete(path); });
    }
    return json({ ...(await hit.body), delay_minutes: plan?.delay_s != null ? plan.delay_s / 60 : Number(Deno.env.get("ODDS_DELAY_MINUTES")) || 0, credits_left: creditsLeft });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
