// Supabase Edge Function: odds-feed
// Coach-only. Fetches odds from the paid feed (Arbifold) for the Odds tab, so the feed's key never reaches a browser.
// It reads and writes nothing in the database except checking the coach list.
//
// Calls:
//   { sport }           every game's win, line and total prices
//   { sport, events: [up to 3 ids] }   those games' player markets (about 1 credit a game)
//   { quote: { event, legs: [{ market, label, line }] } }   each bookie's real same game multi price (25 credits)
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
// Every Australian bookie in the feed, and the sharp books. The feed charges by market, not by bookie, so one call for all of
// them costs half of what two calls did. The free /v1/bookmakers list shows any new ones to add.
const BOOKS = "123bet,allbets,bet365,bet777,betcha,betfocus,betnation,betr,betright,chasebet,colossalbet,dabble,elitebet,grsbet,hotbet,ladbrokes,neds,nextbet,palmerbet,pointsbet,puntsport,sportsbet,swiftbet,tab,tabtouch,teambet,topbet,unibet," +
  "pinnacle,kalshi,polymarket,novig,matchbook";
const KEEP_SECONDS = 90; // two coaches, or a double press, share one paid pull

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

let creditsLeft: number | null = null;

async function call(path: string, key: string, body?: unknown): Promise<Any> {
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
  if (left !== null && left !== "") creditsLeft = Number(left);
  if (!r.ok) {
    const text = await r.text();
    console.error("odds feed", path.split("?")[0], r.status, text.slice(0, 300));
    throw new Error(/sgm_daily_limit/.test(text) ? "Today's multi quotes are used up. The feed's plan sets how many you get a day."
      : /unknown_event/.test(text) ? "This game has started or is gone from the feed."
      : /unknown_leg|bad_legs/.test(text) ? "One of these legs can't be priced any more. Take it out, or refresh the game."
      : r.status === 401 || r.status === 403 ? "The odds feed refused the key. Check ODDS_API_KEY."
      : r.status === 402 || r.status === 429 ? "The odds feed's limit is reached. Try again later."
      : "The odds feed did not answer properly. Try again.");
  }
  return await r.json();
}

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    const caller = (u?.user?.email || "").toLowerCase();
    if (!caller) return json({ error: "Not logged in" }, 401);
    const { data: coaches, error: cErr } = await admin.from("coach_users").select("email");
    if (cErr) throw new Error("Could not check the coach list");
    if (!(coaches || []).some((c: { email: string }) => c.email.toLowerCase() === caller)) return json({ error: "Not authorised as coach" }, 403);

    const body = await req.json().catch(() => ({}));
    const sport = String(body.sport || "");
    if (!body.quote && !Object.hasOwn(MARKETS, sport)) return json({ error: "Unknown sport" }, 400);
    const games = body.events ?? (body.event === undefined ? null : [body.event]);
    if (games && !(Array.isArray(games) && games.length >= 1 && games.length <= 3 && games.every(isId) && Object.hasOwn(PLAYERS, sport))) return json({ error: "No player markets for this game" }, 400);
    const key = Deno.env.get("ODDS_API_KEY");
    if (!key) return json({ error: "The odds feed isn't connected yet." }, 503);

    if (body.quote) return await quote(body.quote, key);

    const markets = games ? PLAYERS[sport].flatMap((k) => [k, k + "_ou"]).join(",") : MARKETS[sport];
    const path = `sports/${sport}/odds?markets=${markets}${games ? "&event_ids=" + [...games].sort().join(",") : ""}&bookmakers=${BOOKS}&include_links=true`;
    for (const [k, v] of kept) if (Date.now() - v.at > KEEP_SECONDS * 1000) kept.delete(k);
    let hit = kept.get(path);
    if (!hit) {
      hit = { at: Date.now(), body: call(path, key).then(slim) };
      kept.set(path, hit);
      const mine = hit;
      hit.body.catch(() => { if (kept.get(path) === mine) kept.delete(path); });
    }
    return json({ ...(await hit.body), delay_minutes: Number(Deno.env.get("ODDS_DELAY_MINUTES")) || 0, credits_left: creditsLeft });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
