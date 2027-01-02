// Working out free times, reading a calendar, and writing calendar files. No database or network here, so it is easy to test.
import ICAL from "https://esm.sh/ical.js@2.1.0";

export const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
export const HOME = "Australia/Sydney";

export type Coach = { id: string; name: string; email: string; on: boolean; hours: Record<string, [string, string][]>; off: string[]; link?: string };
export type Settings = { on: boolean; length: number; every: number; gap: number; notice: number; ahead: number; perDay: number; method: "phone" | "video"; texts: boolean; coaches: Coach[] };
export const DEFAULTS: Settings = { on: false, length: 20, every: 30, gap: 10, notice: 4, ahead: 14, perDay: 6, method: "phone", texts: false, coaches: [] };

const num = (v: unknown, lo: number, hi: number, d: number) => Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d;
export function readSettings(v: unknown): Settings {
  const s = (v || {}) as Partial<Settings>, d = DEFAULTS;
  return {
    on: s.on === true, length: num(s.length, 10, 120, d.length), every: num(s.every, 10, 120, d.every), gap: num(s.gap, 0, 120, d.gap),
    notice: num(s.notice, 1, 72, d.notice), ahead: num(s.ahead, 2, 60, d.ahead), perDay: num(s.perDay, 1, 30, d.perDay),
    method: s.method === "video" ? "video" : "phone", texts: s.texts === true,
    coaches: (Array.isArray(s.coaches) ? s.coaches : []).filter((c) => c && /^[a-z]{2,20}$/.test(c.id) && c.name && c.email)
      .map((c) => ({ ...c, on: c.on !== false, hours: c.hours || {}, off: Array.isArray(c.off) ? c.off : [] })),
  };
}

const dayKey = (t: number, tz = HOME) => new Date(t).toLocaleDateString("en-CA", { timeZone: tz });
function offset(t: number, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
// A clock time in Sydney as an exact moment, right on both sides of daylight saving
export function at(date: string, hm: string, tz = HOME) {
  const wall = Date.parse(`${date}T${hm}:00Z`);
  let t = wall - offset(wall, tz);
  t = wall - offset(t, tz);
  return t;
}

export type Span = [number, number];
const hits = (a: number, b: number, list: Span[]) => list.some(([x, y]) => a < y && b > x);

// Every time a call could start: [start, [coach ids free then]]
export function freeTimes(s: Settings, booked: Record<string, Span[]>, busy: Record<string, Span[]>, now: number) {
  const out = new Map<number, string[]>();
  const from = now + s.notice * HOUR, today = dayKey(now);
  for (const c of s.coaches) {
    if (!c.on) continue;
    const mine = booked[c.id] || [], other = busy[c.id] || [];
    for (let i = 0; i <= s.ahead; i++) {
      const noon = new Date(Date.parse(today + "T12:00:00Z") + i * DAY), date = noon.toISOString().slice(0, 10);
      if (c.off.includes(date)) continue;
      if (mine.filter(([a]) => dayKey(a) === date).length >= s.perDay) continue;
      for (const [a, b] of c.hours[String(noon.getUTCDay())] || []) {
        if (!/^\d\d:\d\d$/.test(a) || !/^\d\d:\d\d$/.test(b)) continue;
        const end = at(date, b);
        for (let t = at(date, a); t + s.length * MIN <= end; t += s.every * MIN) {
          const e = t + s.length * MIN;
          if (t < from || hits(t - s.gap * MIN, e + s.gap * MIN, mine) || hits(t, e, other)) continue;
          const had = out.get(t) || [];
          if (!had.includes(c.id)) out.set(t, [...had, c.id]);
        }
      }
    }
  }
  return [...out].sort((a, b) => a[0] - b[0]);
}

// When a coach is busy, from their own calendar. Keeps start and end only, never what the event is.
export function readCalendar(text: string, email: string, now: number, days: number): Span[] {
  const end = now + (days + 1) * DAY;
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
  // Old one-off events are dropped first, so a calendar with years in it stays quick
  const cut = new Date(now - 32 * DAY).toISOString().slice(0, 10).replace(/-/g, "");
  const kept = lines.replace(/BEGIN:VEVENT[\s\S]*?END:VEVENT\r?\n?/g, (ev) => {
    if (/^(RRULE|RDATE|RECURRENCE-ID)/m.test(ev)) return ev;
    const d = /^DTSTART[^:\n]*:(\d{8})/m.exec(ev)?.[1];
    return d && d < cut ? "" : ev;
  });
  const cal = new ICAL.Component(ICAL.parse(kept));
  for (const z of cal.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(z);
  const all = cal.getAllSubcomponents("vevent");
  const main = new Map<string, any>(), changed: any[] = [];
  for (const v of all) {
    const e = new ICAL.Event(v);
    if (e.isRecurrenceException()) changed.push(e); else main.set(e.uid, e);
  }
  for (const e of changed) main.get(e.uid)?.relateException(e);
  const out: Span[] = [];
  const counts = (e: any) => {
    const c = e.component;
    if (/@matchedbtracker\.com$/.test(e.uid || "")) return false; // our own bookings, already counted
    if (String(c.getFirstPropertyValue("status") || "").toUpperCase() === "CANCELLED") return false;
    if (String(c.getFirstPropertyValue("transp") || "").toUpperCase() === "TRANSPARENT") return false; // marked Free
    return !c.getAllProperties("attendee").some((a: any) => String(a.getFirstValue() || "").toLowerCase() === "mailto:" + email.toLowerCase() && a.getParameter("partstat") === "DECLINED");
  };
  // All-day and no-zone times mean Sydney
  const ms = (t: any) => {
    const p = (n: number) => String(n).padStart(2, "0");
    return t.isDate || t.zone === ICAL.Timezone.localTimezone ? at(`${t.year}-${p(t.month)}-${p(t.day)}`, t.isDate ? "00:00" : `${p(t.hour)}:${p(t.minute)}`) : t.toJSDate().getTime();
  };
  const add = (e: any, s: any, f: any) => { if (!counts(e)) return; const a = ms(s), b = ms(f); if (b > now && a < end && b > a) out.push([a, b]); };
  for (const e of main.values()) {
    if (!e.isRecurring()) { add(e, e.startDate, e.endDate); continue; }
    const it = e.iterator();
    for (let n = 0, t; n < 20000 && (t = it.next()); n++) {
      if (ms(t) > end) break;
      if (ms(t) < now - 32 * DAY) continue;
      const d = e.getOccurrenceDetails(t);
      add(d.item, d.startDate, d.endDate);
    }
  }
  for (const e of changed) if (!main.has(e.uid)) add(e, e.startDate, e.endDate);
  return out.sort((a, b) => a[0] - b[0]);
}

export const when = (t: number, tz: string) => {
  const d = new Date(t), f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-AU", { timeZone: tz, ...o });
  const time = f({ hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, " ").toLowerCase();
  return { day: f({ weekday: "long", day: "numeric", month: "long" }), time, zone: place(tz) };
};
const place = (tz: string) => (tz.split("/").pop() || tz).replace(/_/g, " ") + " time";
export const goodZone = (tz: unknown) => { try { new Intl.DateTimeFormat("en", { timeZone: String(tz) }); return /^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(String(tz)) ? String(tz) : HOME; } catch { return HOME; } };

const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (l: string) => { // 75 bytes a line, never splitting a letter
  const out: string[] = []; let cur = "", n = 0;
  for (const ch of l) { const b = new TextEncoder().encode(ch).length; if (n + b > 73) { out.push(cur); cur = " "; n = 1; } cur += ch; n += b; }
  return [...out, cur].join("\r\n");
};
export function calendarFile(o: { id: string; seq: number; start: number; end: number; title: string; text: string; where: string; method: "PUBLISH" | "REQUEST" | "CANCEL"; from?: string; to?: string; now: number }) {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ProfitLab//Calls//EN", "CALSCALE:GREGORIAN", "METHOD:" + o.method, "BEGIN:VEVENT",
    `UID:${o.id}@matchedbtracker.com`, "SEQUENCE:" + o.seq, "DTSTAMP:" + stamp(o.now), "DTSTART:" + stamp(o.start), "DTEND:" + stamp(o.end),
    "SUMMARY:" + icsText(o.title), "DESCRIPTION:" + icsText(o.text), "LOCATION:" + icsText(o.where), "STATUS:" + (o.method === "CANCEL" ? "CANCELLED" : "CONFIRMED"),
    ...(o.from ? [`ORGANIZER;CN=ProfitLab:mailto:${o.from}`] : []), ...(o.to ? [`ATTENDEE;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${o.to}`] : []),
    ...(o.method === "CANCEL" ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText(o.title), "TRIGGER:-PT15M", "END:VALARM"]),
    "END:VEVENT", "END:VCALENDAR", ""].map(fold).join("\r\n");
}
