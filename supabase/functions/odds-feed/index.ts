// Supabase Edge Function: odds-feed
// Coach-only. Fetches odds for one sport from the paid feed (Arbifold) for the Odds tab, so the feed's key never reaches a browser.
// It reads and writes nothing in the database except checking the coach list.
//
// Call: { sport }   Returns the feed's own answer: { data, meta, delay_minutes }.
// Secrets: ODDS_API_KEY (the feed key). Optional: ODDS_DELAY_MINUTES (5 on the free plan, 1 on Hobby), shown on the screen.
// Provided automatically: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const FEED = "https://api.arbifold.com/v1/sports/";
// The markets the tab shows, by sport. Asking for only these costs fewer credits than "main".
const MARKETS: Record<string, string> = {
  nba: "h2h,spreads,total_points_ou",
  nbl: "h2h,spreads,total_points_ou",
  nfl: "h2h,spreads,total_points_ou",
  nhl: "h2h,spreads,total_goals_ou",
  afl: "h2h,spreads",
  nrl: "h2h,spreads",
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

async function pull(sport: string, extra: string, key: string): Promise<Any> {
  const r = await fetch(`${FEED}${sport}/odds?markets=${MARKETS[sport]}&include_links=true&${extra}`, {
    headers: { "X-Api-Key": key },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    console.error("odds feed", sport, r.status, (await r.text()).slice(0, 300));
    throw new Error(r.status === 401 || r.status === 403 ? "The odds feed refused the key. Check ODDS_API_KEY."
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
        name: o.name, label: o.label, line: o.line,
        prices: o.prices.map((p: Any) => ({ bookmaker: p.bookmaker, price: p.price, read_at: p.read_at, deep_link: p.deep_link, liquidity: p.liquidity, single_only: p.single_only })),
      })),
    }));
  }
  // Age is judged against the older of the two pulls
  const times = [au.meta?.snapshot_at, sharp.meta?.snapshot_at].filter(Boolean).sort();
  return { data: [...events.values()], meta: { snapshot_at: times[0] || new Date().toISOString() } };
}

async function both(sport: string, key: string): Promise<Any> {
  const au = await pull(sport, "region=au", key);
  await new Promise((r) => setTimeout(r, 1100)); // the free plan allows one call a second
  return merge(au, await pull(sport, "bookmakers=" + SHARPS, key));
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
    if (!Object.hasOwn(MARKETS, sport)) return json({ error: "Unknown sport" }, 400);
    const key = Deno.env.get("ODDS_API_KEY");
    if (!key) return json({ error: "The odds feed isn't connected yet." }, 503);

    let hit = kept.get(sport);
    if (!hit || Date.now() - hit.at > KEEP_SECONDS * 1000) {
      hit = { at: Date.now(), body: both(sport, key) };
      kept.set(sport, hit);
      const mine = hit;
      hit.body.catch(() => { if (kept.get(sport) === mine) kept.delete(sport); });
    }
    return json({ ...(await hit.body), delay_minutes: Number(Deno.env.get("ODDS_DELAY_MINUTES")) || 0 });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
