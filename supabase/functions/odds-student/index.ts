// Supabase Edge Function: odds-student
// NOT DEPLOYED YET. The students' side of the Odds tab. Needs supabase/odds_students.sql run first.
// Every student reads ONE shared copy of the prices. Only when that copy is old does one person's press read the feed again.
// The feed's key stays here. Coaches keep their own function (odds-feed), which students can't use.
//
// Calls:  { sport }   or   { sport, events: [up to 3 game ids] } for those games' player prices
// Answer: { data, meta, note }   the feed's own shape, cut down to what the two student pages need
// Secret: ODDS_API_KEY (the same one odds-feed uses)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

// ---- Easy-to-change settings ----
const FRESH = { games: 3 * 60, players: 10 * 60 }; // seconds before a shared copy is read again
const DAILY = 200;         // new reads one student can cause in a day. Looking at the shared copy is never counted
const MONTH = 300_000;     // the students' share of the month's 500,000 credits
const COACHES = 100_000;   // students stop once this few are left on the account, so coaches never run out

const FEED = "https://api.arbifold.com/v1/";
const MARKETS: Record<string, string> = {
  nba: "h2h,spreads,total_points_ou", nbl: "h2h,spreads,total_points_ou", nfl: "h2h,spreads,total_points_ou",
  nhl: "h2h,spreads,total_goals_ou", afl: "h2h,spreads", nrl: "h2h,spreads",
};
const PLAYERS: Record<string, string[]> = {
  nba: ["player_points", "player_rebounds", "player_assists", "player_made_threes", "player_points_rebounds_assists"],
  nbl: ["player_points", "player_rebounds", "player_assists", "player_made_threes", "player_points_rebounds_assists"],
  nfl: ["player_touchdowns", "player_passing_yards", "player_rushing_yards", "player_receiving_yards", "player_receptions"],
  nhl: ["player_goals", "player_assists", "player_points", "player_shots_on_goal"],
};
// Australian bookies only. The sharp prices stay with the coaches.
const BOOKS = "123bet,allbets,bet365,bet777,betcha,betfocus,betnation,betr,betright,chasebet,colossalbet,dabble,elitebet,grsbet,hotbet,ladbrokes,neds,nextbet,palmerbet,pointsbet,puntsport,sportsbet,swiftbet,tab,tabtouch,teambet,topbet,unibet";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// deno-lint-ignore no-explicit-any
type Any = any;
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{6,80}$/.test(v);

async function feed(path: string, key: string): Promise<{ body: Any; cost: number }> {
  const r = await fetch(FEED + path, { headers: { "X-Api-Key": key }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) { console.error("odds-student", path.split("?")[0], r.status, (await r.text()).slice(0, 200)); throw new Error("feed"); }
  const used = Number(r.headers.get("x-credits-used"));
  return { body: await r.json(), cost: Number.isFinite(used) && used >= 0 ? Math.ceil(used) : 3 };
}

// Only ever runs on a paid plan. On the free plan students would use up its 500 credits, and that starts the one-off free day.
let plan: Any = null, planAt = 0;
async function paid(key: string): Promise<boolean> {
  if (!plan || Date.now() - planAt > 60000) { plan = (await feed("usage", key)).body.data || {}; planAt = Date.now(); }
  return Array.isArray(plan.categories) && plan.categories.includes("alternate") && !(Date.parse(plan.unlock?.until) > Date.now()) && Number(plan.credits_remaining) > COACHES;
}

function slim(res: Any): Any {
  const list = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
  return {
    at: res.meta?.snapshot_at || new Date().toISOString(),
    data: list.map((e: Any) => ({
      id: e.id, home: e.home, away: e.away, commence_time: e.commence_time,
      markets: (e.markets || []).map((m: Any) => ({
        key: m.key, category: m.category, participant: m.participant,
        outcomes: (m.outcomes || []).map((o: Any) => ({
          name: o.name, label: o.label, line: o.line, player: o.player,
          prices: (o.prices || []).map((p: Any) => ({ bookmaker: p.bookmaker, price: p.price, read_at: p.read_at, ...(p.single_only ? { single_only: true } : {}) })),
        })),
      })),
    })),
  };
}

type Row = { body: Any; read_at: string } | null;
const row = async (k: string): Promise<Row> => (await admin.from("odds_shared").select("body,read_at").eq("key", k).maybeSingle()).data as Row;
const age = (r: Row) => r?.body ? (Date.now() - Date.parse(r.read_at)) / 1000 : Infinity;

const SAY: Record<string, string> = {
  student: "You've refreshed a lot today, so these are the last shared prices. New ones are back tomorrow.",
  month: "Odds are resting until next month, so these are the last prices.",
  off: "New prices aren't on right now, so these are the last ones.",
  feed: "Couldn't get new prices just now, so these are the last ones.",
};

// the shared copy, read again first if it is old and this person is allowed to cause that
async function shared(k: string, max: number, path: string, key: string, user: string): Promise<{ r: Row; why: string }> {
  let r = await row(k);
  if (age(r) <= max) return { r, why: "" };
  if (!(await paid(key).catch(() => false))) return { r, why: "off" };
  const { data: turn, error } = await admin.rpc("odds_claim", { p_key: k, p_user: user, p_daily: DAILY, p_month: MONTH });
  if (error) return { r, why: "feed" };
  if (turn === "wait") { // someone else is reading it right now: give them a few seconds
    for (let i = 0; i < 6 && age(r) > max; i++) { await new Promise((ok) => setTimeout(ok, 700)); r = await row(k); }
    return { r, why: age(r) > max ? "feed" : "" };
  }
  if (turn !== "go") return { r, why: turn };
  try {
    const { body, cost } = await feed(path, key), kept = slim(body);
    await admin.rpc("odds_keep", { p_key: k, p_body: kept, p_cost: cost });
    return { r: { body: kept, read_at: new Date().toISOString() }, why: "" };
  } catch { return { r, why: "feed" }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({})) || {}, key = Deno.env.get("ODDS_API_KEY");
    const { data: u } = await admin.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""));
    const user = u?.user;
    if (!user?.id) return json({ error: "Sign in first." }, 401);
    const { data: coaches, error: cErr } = await admin.from("coach_users").select("email");
    if (cErr) return json({ error: "Something went wrong. Try again." }, 500);
    const coach = (coaches || []).some((c: { email: string }) => c.email.toLowerCase() === (user.email || "").toLowerCase());
    if (!coach) {
      if (user.app_metadata?.plan === "free") return json({ error: "Odds are for coaching students." }, 403);
      const { data: s } = await admin.from("coach_settings").select("value").eq("key", "odds_students").maybeSingle();
      if (s?.value?.on !== true) return json({ error: "Odds aren't open yet." }, 403);
    }
    const sport = String(body.sport || ""), ids = body.events;
    if (!Object.hasOwn(MARKETS, sport)) return json({ error: "Unknown sport" }, 400);
    if (!key) return json({ error: "Odds aren't connected yet." }, 503);
    const base = `sports/${sport}/odds?bookmakers=${BOOKS}&markets=`;

    if (ids === undefined) {
      const { r, why } = await shared(sport, FRESH.games, base + MARKETS[sport], key, user.id);
      if (!r?.body) return json({ error: why === "student" ? "You've used today's refreshes. Back tomorrow." : "No prices right now. Try again in a few minutes." }, 503);
      return json({ data: r.body.data, meta: { snapshot_at: r.body.at }, note: SAY[why] || "" });
    }

    if (!(Array.isArray(ids) && ids.length >= 1 && ids.length <= 3 && ids.every(isId) && Object.hasOwn(PLAYERS, sport))) return json({ error: "No player prices for this game" }, 400);
    // only games already in the shared list, so made-up ids can't cost anything
    const games = new Map<string, Any>(((await row(sport))?.body?.data || []).map((g: Any) => [g.id, g]));
    const good = [...new Set(ids)].filter((id) => Date.parse(games.get(id)?.commence_time) > Date.now());
    const keys = PLAYERS[sport].flatMap((k) => [k, k + "_ou"]).join(",");
    const got = await Promise.all(good.map((id) => shared(`${sport}:${id}`, FRESH.players, `${base}${keys}&event_ids=${id}`, key, user.id)));
    const has = got.filter((g) => g.r?.body);
    if (!has.length) return json({ error: "No player prices right now." }, 503);
    return json({
      data: has.flatMap((g) => g.r!.body.data),
      meta: { snapshot_at: has.map((g) => g.r!.body.at).sort()[0] }, // the oldest, so nothing looks newer than it is
      note: SAY[got.find((g) => g.why)?.why || ""] || "",
    });
  } catch (e) {
    console.error("odds-student", e instanceof Error ? e.message : e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
