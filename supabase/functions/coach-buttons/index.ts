// Supabase Edge Function: coach-buttons
// Telegram calls this when the coach taps a button under a student message from coach-alerts: "Messaged them",
// "Away", or "Undo". It only writes coach_contacts and coach_checkins, never a student's own data, and never
// messages a student.
//
// Deploy with "Verify JWT" OFF: Telegram can't sign in. Instead every call must carry the secret that coach-alerts
// gives Telegram when it sets this address up (made from TELEGRAM_BOT_TOKEN), and come from the connected chat.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
const ok = () => new Response("ok"); // anything else makes Telegram try the same tap again and again

async function hookSecret() {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("coach-buttons:" + TOKEN));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function tg(method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) console.error(method, r.status, (await r.text()).slice(0, 200));
}
const day = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
const nice = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });

// Keep in step with checkinButtons() in coach-alerts
const buttons = (kind: string, id: string) => [
  [{ text: "✓ Messaged them", callback_data: `ok:${kind}:${id}` }],
  ...(kind === "c" ? [[{ text: "Away 2 weeks", callback_data: `aw:${kind}:${id}:14` }, { text: "Away a month", callback_data: `aw:${kind}:${id}:30` }]] : []),
];

Deno.serve(async (req) => {
  if (req.method !== "POST" || !TOKEN || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== await hookSecret()) return new Response("no", { status: 403 });
  const u = await req.json().catch(() => ({}));
  // Someone pressed Start: remember the chat for a moment, so Connect in the dashboard can find it
  const chat = u.message?.chat;
  if (chat?.type === "private") {
    await admin.from("coach_alert_log").upsert({ key: "tg_last_chat", sent_at: new Date().toISOString(), note: String(chat.id) });
    return ok();
  }
  const q = u.callback_query;
  if (!q) return ok();
  const say = (text: string) => tg("answerCallbackQuery", { callback_query_id: q.id, text });
  const { data: s } = await admin.from("coach_settings").select("value").eq("key", "alerts").maybeSingle();
  const mine = (s?.value as { chat_id?: number } | null)?.chat_id;
  const m = /^(ok|aw|un|ub):([cr]):([0-9a-f-]{36})(?::(\d{1,10}))?$/.exec(String(q.data || ""));
  if (!mine || q.message?.chat?.id !== mine || !m) { await say("That button can't be used here."); return ok(); }
  const [, act, kind, id, num] = m, now = Date.now();
  const fail = async (e: { message: string }) => { console.error(e.message); await say("That didn't save. Try again in a minute."); return ok(); };
  const show = (rows: unknown) => tg("editMessageReplyMarkup", { chat_id: mine, message_id: q.message.message_id, reply_markup: { inline_keyboard: rows } });

  if (act === "ok") {
    const { data: was, error: e1 } = await admin.from("coach_contacts").select("contacted_at").eq("user_id", id).maybeSingle();
    if (e1) return await fail(e1);
    const before = was ? Math.floor(new Date(was.contacted_at).getTime() / 1000) : 0;
    if (now / 1000 - before < 60) { await say("Already marked."); return ok(); } // the same tap delivered twice
    const { error } = await admin.from("coach_contacts").upsert({ user_id: id, contacted_at: new Date(now).toISOString(), contacted_by: null }, { onConflict: "user_id" });
    if (error) return await fail(error);
    await say("Marked as messaged.");
    await show([[{ text: "✓ Messaged · tap to undo", callback_data: `un:${kind}:${id}:${before}` }]]);
  } else if (act === "un") {
    const before = Number(num || 0);
    const { error } = before
      ? await admin.from("coach_contacts").update({ contacted_at: new Date(before * 1000).toISOString() }).eq("user_id", id)
      : await admin.from("coach_contacts").delete().eq("user_id", id);
    if (error) return await fail(error);
    await say("Undone.");
    await show(buttons(kind, id));
  } else {
    const until = act === "aw" ? day(now + Math.min(Number(num || 14), 60) * 86400000) : null;
    const { error } = await admin.from("coach_checkins").upsert({ user_id: id, away_until: until }, { onConflict: "user_id" });
    if (error) return await fail(error);
    await say(until ? `Away until ${nice(until)}. No reminders before then.` : "Undone.");
    await show(until ? [[{ text: `Away until ${nice(until)} · tap to undo`, callback_data: `ub:${kind}:${id}` }]] : buttons(kind, id));
  }
  return ok();
});
