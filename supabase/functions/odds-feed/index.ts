// Supabase Edge Function: odds-feed
// Coach-only. Fetches odds from the paid feed (Arbifold) for the Odds tab, so the feed's key never reaches a browser.
// It reads and writes nothing in the database except checking the coach list.
//
// Calls:
//   { sport }           every game's win, line and total prices
//   { sport, event }    one game's player markets (about 2 credits)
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
const SHARPS = "pinnacle,kalshi,polymarket,novig,matchbook";
const KEEP_SECONDS = 45; // two coaches, or a double press, share one paid pull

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
  const r = await fetch(FEED + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Api-Key": key, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(body ? 30000 : 15000),
  });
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

// The Australian bookies and the sharp books come from two calls. Put them together, matching on event, market and outcome.
function merge(au: Any, sharp: Any): Any {
  const events = new Map<string, Any>((au.data || []).map((e: Any) => [e.id, e]));
  for (const e of sharp.data || []) {
    const mine = events.get(e.id);
    if (!mine) continue; // no Australian price, so nothing to bet on
    for (const m of e.markets || []) {
      const mm = mine.markets.find((x: Any) => x.key === m.key && x.participant === m.participant);
      if (!mm) { mine.markets.push(m); continue; }
      for (const o of m.outcomes || []) {
        const oo = mm.outcomes.find((x: Any) => x.label === o.label && x.line === o.line && x.player === o.player);
        if (!oo) { mm.outcomes.push(o); continue; }
        const have = new Set(oo.prices.map((p: Any) => p.bookmaker));
        for (const p of o.prices || []) if (!have.has(p.bookmaker)) oo.prices.push(p);
      }
    }
  }
  // Leave out what the tab doesn't use, so it loads quickly on a phone
  for (const e of events.values()) {
    e.markets = e.markets.map((m: Any) => ({
      key: m.key, category: m.category, participant: m.participant,
      outcomes: m.outcomes.map((o: Any) => ({
        name: o.name, label: o.label, line: o.line, player: o.player,
        prices: o.prices.map((p: Any) => ({ bookmaker: p.bookmaker, price: p.price, read_at: p.read_at, deep_link: p.deep_link, liquidity: p.liquidity, single_only: p.single_only })),
      })),
    }));
  }
  // Age is judged against the older of the two pulls
  const times = [au.meta?.snapshot_at, sharp.meta?.snapshot_at].filter(Boolean).sort();
  return { data: [...events.values()], meta: { snapshot_at: times[0] || new Date().toISOString() } };
}

async function both(path: string, key: string): Promise<Any> {
  // one game comes back as an object, a sport as a list
  const list = (x: Any) => ({ ...x, data: Array.isArray(x.data) ? x.data : x.data ? [x.data] : [] });
  const au = list(await call(path + "&region=au", key));
  await new Promise((r) => setTimeout(r, 1100)); // the free plan allows one call a second
  return merge(au, list(await call(path + "&bookmakers=" + SHARPS, key)));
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
    if (body.event !== undefined && !(isId(body.event) && Object.hasOwn(PLAYERS, sport))) return json({ error: "No player markets for this game" }, 400);
    const key = Deno.env.get("ODDS_API_KEY");
    if (!key) return json({ error: "The odds feed isn't connected yet." }, 503);

    if (body.quote) return await quote(body.quote, key);

    const path = body.event
      ? `events/${body.event}/odds?markets=${PLAYERS[sport].flatMap((k) => [k, k + "_ou"]).join(",")}&include_links=true`
      : `sports/${sport}/odds?markets=${MARKETS[sport]}&include_links=true`;
    for (const [k, v] of kept) if (Date.now() - v.at > KEEP_SECONDS * 1000) kept.delete(k);
    let hit = kept.get(path);
    if (!hit) {
      hit = { at: Date.now(), body: both(path, key) };
      kept.set(path, hit);
      const mine = hit;
      hit.body.catch(() => { if (kept.get(path) === mine) kept.delete(path); });
    }
    return json({ ...(await hit.body), delay_minutes: Number(Deno.env.get("ODDS_DELAY_MINUTES")) || 0, credits_left: creditsLeft });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
