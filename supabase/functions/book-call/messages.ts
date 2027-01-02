// Every message a call booking sends. The coach dashboard preview and the tests read this file too.
import { type Coach, type Settings, when } from "./times.ts";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Anyone can type any name next to anyone's email, so emails only ever use a plain first name: no links, no message
export const firstName = (v: string) => {
  const w = v.trim().split(/\s+/)[0] || "";
  return /^[\p{L}\p{M}'’-]{1,20}$/u.test(w) ? w : "there";
};
export const STAGES: Record<string, string> = { new: "New to matched betting", course: "Doing the free course", finished: "Finished the free course", own: "Already doing it on their own" };

export type Booking = { id: string; token: string; coach: string; starts_at: string; ends_at: string; status: string; name: string; email: string; phone: string | null; tz: string; stage: string | null; note: string | null; source: string | null; confirmed: string | null; seq: number; created_at: string; updated_at: string };
export type Mail = { subject: string; text: string; html: string };
export type Kind = "booked" | "day" | "hour" | "moved" | "cancelled" | "coach_cancelled" | "no_show";

// The app's look for an email, with room for the details of the call. Started from emailHtml() in free-signup.
function emailHtml(title: string, intro: string, rows: [string, string][], button: string, link: string, alt: [string, string] | null, notes: string[]) {
  const font = "font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#0a0b0e"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0b0e" style="background:#0a0b0e"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px">
<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="https://matchedbtracker.com/icon-192.png?v=3" width="34" height="34" alt="" style="display:block;border-radius:10px"></td><td style="${font}padding-left:10px;font-size:20px;font-weight:800;letter-spacing:-.6px;color:#ffffff">Profit<span style="color:#ff4a3d">Lab</span></td></tr></table></td></tr>
<tr><td bgcolor="#15171c" style="${font}background:#15171c;border:1px solid #292d35;border-radius:22px;padding:30px 26px">
<div style="font-size:24px;line-height:1.25;font-weight:800;letter-spacing:-.6px;color:#f6f7f9">${title}</div>
<div style="font-size:16px;line-height:1.6;color:#d9dce1;padding:12px 0 22px">${intro}</div>
${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1d2026" style="background:#1d2026;border:1px solid #2c3038;border-radius:16px;margin:0 0 22px">${rows.map(([k, v], i) => `<tr><td style="${font}padding:${i ? 0 : 16}px 0 ${i === rows.length - 1 ? 16 : 10}px 18px;font-size:14px;line-height:1.5;color:#aab0ba;width:76px;vertical-align:top">${k}</td><td style="${font}padding:${i ? 0 : 16}px 18px ${i === rows.length - 1 ? 16 : 10}px 10px;font-size:${i ? 15 : 17}px;line-height:1.45;font-weight:${i ? 600 : 800};color:#f6f7f9">${v}</td></tr>`).join("")}</table>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#f1f3f6" style="background:#f1f3f6;border-radius:14px"><a href="${link}" style="${font}display:block;padding:16px 20px;font-size:16px;font-weight:700;color:#0b0c0e;text-decoration:none">${button}</a></td></tr></table>
${alt ? `<div style="text-align:center;padding-top:16px"><a href="${alt[1]}" style="${font}font-size:15px;font-weight:600;color:#d9dce1">${alt[0]}</a></div>` : ""}
${notes.map((n, i) => `<div style="font-size:14px;line-height:1.6;color:#aab0ba;padding-top:${i ? 12 : 24}px">${n}</div>`).join("")}
</td></tr>
<tr><td style="${font}padding:20px 6px 0;font-size:13px;line-height:1.6;color:#969ca7">Need to change something? Use the link above. Replies to this email aren't read.</td></tr>
</table></td></tr></table></body></html>`;
}

const SITE = "https://matchedbtracker.com/book/";
const SMALL = "18+ only. Profit is not guaranteed. Gambling Help Online is free, 24/7: 1800 858 858.";

export function mailFor(kind: Kind, b: Booking, c: Coach, s: Settings, now: number, reason = ""): Mail {
  const start = Date.parse(b.starts_at), w = when(start, b.tz), hi = firstName(b.name), mins = Math.round((Date.parse(b.ends_at) - start) / 60000);
  const mine = `${SITE}#t=${b.token}`, yes = `${mine}&yes=1`, again = SITE;
  const phone = s.method === "phone", how = phone ? `We'll call you on ${b.phone}` : c.link || "We'll send you the link";
  const where: [string, string] = phone ? ["How", how] : ["Join", c.link ? `<a href="${esc(c.link)}" style="color:#f6f7f9">${esc(c.link)}</a>` : how];
  const rows: [string, string][] = [["When", `${w.day}, ${w.time}<br><span style="font-size:14px;font-weight:600;color:#aab0ba">${esc(w.zone)}</span>`], ["Length", `${mins} minutes`], phone ? ["How", esc(how)] : where];
  const facts = `When: ${w.day}, ${w.time} (${w.zone})\nLength: ${mins} minutes\n${phone ? "How" : "Join"}: ${how}`;
  const make = (subject: string, title: string, intro: string, r: boolean, button: string, link: string, alt: [string, string] | null, notes: string[]): Mail => ({
    subject,
    text: [`Hi ${hi},`, intro, r ? facts : "", `${button}: ${link}`, alt ? `${alt[0]}: ${alt[1]}` : "", ...notes].filter(Boolean).join("\n\n"),
    html: emailHtml(esc(title), `Hi ${esc(hi)}, ${esc(intro)}`, r ? rows : [], button, link, alt, notes.map(esc)),
  });
  const near = (a: number) => new Date(a).toLocaleDateString("en-CA", { timeZone: b.tz });
  const tomorrow = near(start) !== near(now);
  switch (kind) {
    case "booked": return make(`Your call is booked: ${w.day}, ${w.time}`, "Your call is booked", "here are the details. The calendar file is attached.", true, "View or change your call", mine, null, [
      "On the call, we'll ask how you're going and what you want out of it, then explain how the coaching works and what it costs. You decide in your own time.",
      "Didn't book this? Open the link and press Cancel, and we won't call.", SMALL]);
    case "moved": return make(`Your call has moved: ${w.day}, ${w.time}`, "Your new time", "your call has moved. The old time is gone, and the new calendar file is attached.", true, "View or change your call", mine, null, [SMALL]);
    case "day": return make(`${tomorrow ? "Tomorrow" : "Today"} at ${w.time}: your call with ProfitLab`, `Still good for ${tomorrow ? "tomorrow" : "today"}?`, "a quick reminder about your call.", true, "Yes, I'll be there", yes, ["Move or cancel it", mine], [
      "Jot down anything you want to ask. There are no silly questions.", SMALL]);
    case "hour": return make(`Your ProfitLab call is at ${w.time}`, `Talk at ${w.time}`, phone ? `we'll call you at ${w.time}. The number might be one you don't know, so please pick up.` : `your call is at ${w.time}. Use the link below to join.`, true,
      phone || !c.link ? "View your call" : "Join the call", phone || !c.link ? mine : c.link, ["Can't make it? Move it here", mine], [SMALL]);
    case "cancelled": return make("Your call is cancelled", "Your call is cancelled", `your call on ${w.day} at ${w.time} is cancelled. Nothing else to do, apart from taking it out of your calendar.`, false, "Pick another time", again, null, [SMALL]);
    case "coach_cancelled": return make(`We have to cancel your call on ${w.day}`, "Sorry, we have to cancel", `we can't make your call on ${w.day} at ${w.time}.${reason ? " " + reason : ""} Please pick another time that suits you.`, false, "Pick another time", again, null, [SMALL]);
    case "no_show": return make("Sorry we missed you", "Sorry we missed you", `we tried you for your call on ${w.day} at ${w.time} but didn't catch you. If you still want a chat, pick a new time. If not, no worries, and we won't chase you.`, false, "Pick a new time", again, null, [SMALL]);
  }
}

// Texts: short and plain, because one fancy character (or going past 160) doubles what each one costs. Never anything the person typed.
export const mobile = (v: string | null) => { const d = (v || "").replace(/[^\d+]/g, "").replace(/^(\+?61|0061)0?/, "0"); return /^04\d{8}$/.test(d) ? "+61" + d.slice(1) : null; };
export function textFor(kind: "day" | "hour" | "coach_cancelled", b: Booking, s: Settings, now: number) {
  const start = Date.parse(b.starts_at), w = when(start, b.tz), mine = `${SITE}#t=${b.token}`, near = (a: number) => new Date(a).toLocaleDateString("en-CA", { timeZone: b.tz });
  const t = w.time.replace(/\s/g, " "), d = near(start) === near(now) ? "today" : "tomorrow";
  return kind === "day" ? `ProfitLab: your call is ${d} at ${t}. Coming? ${mine}&yes=1`
    : kind === "hour" ? `ProfitLab: ${s.method === "phone" ? "we'll call you" : "your call is"} at ${t}. Change it: ${mine}`
    : `ProfitLab: sorry, we have to cancel your ${t} call. Pick a new time: ${SITE}`;
}

// To the coach. Names and notes are whatever the person typed, so everything is escaped.
export function coachMail(kind: "booked" | "moved" | "cancelled", b: Booking, c: Coach): Mail {
  const w = when(Date.parse(b.starts_at), "Australia/Sydney");
  const title = { booked: "New call booked", moved: "A call has moved", cancelled: "A call was cancelled" }[kind];
  const lines: [string, string][] = [["When", `${w.day}, ${w.time}`], ["Who", b.name], ["Phone", b.phone || "not given"], ["Email", b.email], ["Up to", STAGES[b.stage || ""] || "not given"]];
  if (b.note) lines.push(["Wants", b.note]);
  return {
    subject: `${title}: ${b.name.slice(0, 40)}, ${w.day}, ${w.time}`, text: lines.map(([k, v]) => `${k}: ${v}`).join("\n"),
    html: emailHtml(title, `${esc(c.name)}, ${kind === "cancelled" ? "this one is off." : "it's in your calls list."}`, lines.map(([k, v]) => [k, esc(v)]), "Open your calls", "https://matchedbtracker.com/coach/", null, []),
  };
}

export function coachText(kind: "booked" | "moved" | "cancelled" | "soon" | "after", b: Booking, c: Coach) {
  const w = when(Date.parse(b.starts_at), "Australia/Sydney"), who = `${b.name} with ${c.name}`;
  const more = [b.phone, STAGES[b.stage || ""], b.note ? `"${b.note.slice(0, 300)}"` : ""].filter(Boolean).join("\n");
  if (kind === "booked") return `📞 New call: ${who}\n${w.day}, ${w.time}\n${more}`;
  if (kind === "moved") return `🔁 Call moved: ${who}\nNow ${w.day}, ${w.time}`;
  if (kind === "cancelled") return `❌ Call cancelled: ${who}\nWas ${w.day}, ${w.time}`;
  if (kind === "soon") return `⏰ Call at ${w.time}: ${who}\n${more}${b.confirmed ? "\nThey said they'll be there." : ""}`;
  return `How did the call go? ${who}, ${w.time}.\nMark it done or no-show in the dashboard, under Leads, Calls.`;
}
