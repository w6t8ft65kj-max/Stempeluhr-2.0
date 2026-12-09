// Stempeluhr – Kalender-Abo (webcal). Liefert Tagesplan, Arbeitszeiten, Tests und Abwesenheiten als .ics.
// Ohne Login (Kalender-Apps senden keinen), geschützt durch das geheime Token im Link.
import { createClient } from "jsr:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
const TZ = "Europe/Vienna", D = 864e5;
const CI = { arbeit: "💼", schule: "📚", lernen: "🧠", gym: "💪", termin: "📅", privat: "🏠", pause: "☕" };
const AB = { urlaub: "🌴 Urlaub", krank: "🤒 Krank", schule: "🏫 Berufsschule", za: "⏱️ Zeitausgleich", sonder: "📌 Sonderurlaub" };
// Wiener Ortszeit (YYYY-MM-DD + HH:MM) → UTC-Zeitstempel
function vienna(day, hm) {
  const [y, mo, d] = day.split("-").map(Number), [h, mi] = hm.split(":").map(Number), guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  return guess - (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - guess);
}
const utc = (t) => new Date(t).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
const dd = (k) => k.replace(/-/g, "");
const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const hmOk = (x) => /^\d\d:\d\d$/.test(x || ""), dayOk = (x) => /^\d{4}-\d\d-\d\d$/.test(x || "");
function ics(S, now) {
  const ev = [], from = now - 30 * D, stamp = utc(now);
  const add = (uid, a) => ev.push(["BEGIN:VEVENT", `UID:${uid}@stempeluhr`, `DTSTAMP:${stamp}`, ...a, "END:VEVENT"].join("\r\n"));
  for (const [k, d] of Object.entries(S.plan?.days || {})) {
    if (!dayOk(k)) continue;
    for (const b of d.blocks || []) {
      if (!hmOk(b.from)) continue;
      const s = vienna(k, b.from), e = hmOk(b.to) && b.to > b.from ? vienna(k, b.to) : s + 30 * 6e4;
      if (e < from) continue;
      add(`b${b.id}`, [`DTSTART:${utc(s)}`, `DTEND:${utc(e)}`, `SUMMARY:${esc((b.done ? "✓ " : "") + (CI[b.c] || "🗓️") + " " + b.t)}`]);
    }
  }
  for (const e of Array.isArray(S.entries) ? S.entries : []) {
    if (!e?.s || (e.e || now) < from) continue;
    add(`w${e.id}`, [`DTSTART:${utc(e.s)}`, `DTEND:${utc(e.e || Math.max(now, e.s + 6e4))}`, `SUMMARY:${esc("💼 Arbeit" + (e.e ? "" : " (läuft)"))}`, ...(e.note ? [`DESCRIPTION:${esc(e.note)}`] : [])]);
  }
  const subj = (id) => (S.school?.subjects || []).find((x) => x.id === id)?.name || "";
  for (const x of S.school?.exams || []) {
    if (!dayOk(x.date)) continue;
    const nx = dd(new Date(Date.parse(x.date) + D).toISOString().slice(0, 10));
    add(`e${x.id}`, [`DTSTART;VALUE=DATE:${dd(x.date)}`, `DTEND;VALUE=DATE:${nx}`, `SUMMARY:${esc(`📝 ${x.type || "Test"} ${subj(x.subj)}${x.title ? " – " + x.title : ""}`)}`]);
  }
  for (const [k, t] of Object.entries(S.abs || {})) {
    if (!dayOk(k) || Date.parse(k) < from || !AB[t]) continue;
    add(`a${k}`, [`DTSTART;VALUE=DATE:${dd(k)}`, `DTEND;VALUE=DATE:${dd(new Date(Date.parse(k) + D).toISOString().slice(0, 10))}`, `SUMMARY:${esc(AB[t])}`, "TRANSP:TRANSPARENT"]);
  }
  // shortcut: Zeilen werden nicht auf 75 Zeichen umgebrochen; iOS/macOS lesen das trotzdem.
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stempeluhr//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Stempeluhr", `X-WR-TIMEZONE:${TZ}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", ...ev, "END:VCALENDAR", ""].join("\r\n");
}
Deno.serve(async (req) => {
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!/^[A-Za-z0-9]{24,64}$/.test(t)) return new Response("not found", { status: 404 });
  const { data } = await sb.from("app_state").select("data").eq("data->>calTok", t).limit(1);
  const S = data?.[0]?.data;
  if (!S) return new Response("not found", { status: 404 });
  return new Response(ics(S, Date.now()), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" } });
});
