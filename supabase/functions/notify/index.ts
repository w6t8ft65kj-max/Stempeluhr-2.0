// Stempeluhr – Mitteilungen. Wird alle 5 Min. vom Zeitplan aufgerufen (mit x-cron-secret)
// oder von der App für eine Test-Mitteilung (mit Login).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Entscheidet, welche Mitteilungen für einen Nutzer jetzt fällig sind. Reine Funktion → testbar.
const TZ = "Europe/Vienna", M = 6e4, H = 36e5;
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function local(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, h: +p.hour, m: +p.minute, wd: WD.indexOf(p.weekday) };
}
const clk = (t) => new Intl.DateTimeFormat("de-AT", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(t));
function due(S, now) {
  const n = S.notify || {}, L = local(now), out = [];
  const es = Array.isArray(S.entries) ? S.entries : [];
  const pz = (e, end) => (e.p || []).reduce((a, p) => a + (Math.min(p.e ?? end, end) - p.s), 0);
  const run = es.find((e) => e.e == null);
  if (run) {
    const w = now - run.s - pz(run, now);
    if (n.long !== false && now - run.s > (n.longH || 10) * H)
      out.push({ kind: "long", title: "Ausstempeln vergessen?", body: `Du bist seit ${clk(run.s)} Uhr eingestempelt.` });
    if (n.pause !== false && w > 6 * H && pz(run, now) < 30 * M)
      out.push({ kind: "pause", title: "Zeit für eine Pause", body: "Du arbeitest seit über 6 Stunden ohne 30 Min. Pause." });
    const soll = ((S.soll || [])[L.wd] || 0) * M;
    if (n.end !== false && soll > 0 && !(S.abs || {})[L.day]) {
      const worked = es.filter((e) => local(e.s).day === L.day).reduce((a, e) => a + ((e.e ?? now) - e.s) - pz(e, e.e ?? now), 0);
      const left = soll - worked;
      if (left > 0 && left <= 15 * M)
        out.push({ kind: "end", title: "Gleich Feierabend", body: `Um ${clk(now + left)} hast du dein Soll für heute.` });
    }
  }
  if (n.test !== false && L.h >= 18) {
    const morgen = local(now + 24 * H).day;
    const name = (id) => (S.school?.subjects || []).find((s) => s.id === id)?.name || "Test";
    const ex = (S.school?.exams || []).filter((x) => x.date === morgen && !x.graded);
    if (ex.length)
      out.push({ kind: "test", title: "Morgen: " + ex.map((x) => name(x.subj) + (x.type && x.type !== "Test" ? ` (${x.type})` : "")).join(", "), body: "Viel Erfolg! Noch kurz wiederholen?" });
  }
  // Tagesplan: kurz vor jedem Block erinnern, morgens planen, abends Rückblick
  const P = S.plan || {}, pd = (P.days || {})[L.day], nowM = L.h * 60 + L.m;
  const CI = { arbeit: "💼", schule: "📚", lernen: "🧠", gym: "💪", termin: "📅", privat: "🏠", pause: "☕" };
  if (n.plan !== false && (P.remind ?? 10) > 0)
    for (const b of pd?.blocks || []) {
      const mm = /^(\d\d):(\d\d)$/.exec(b.from || "");
      if (!mm || b.done) continue;
      const diff = +mm[1] * 60 + +mm[2] - nowM;
      if (diff > 0 && diff <= (P.remind ?? 10)) out.push({ kind: "plan:" + b.id, title: `${CI[b.c] || "🗓️"} ${b.t}`, body: `In ${diff} Min. · ${b.from}${b.to ? " – " + b.to : ""}`, url: "./#heute" });
    }
  const planned = Object.keys(P.days || {}).length > 0;
  if (n.plan !== false && planned && P.amPush !== false && L.h === 7 && L.wd < 5 && !pd?.am)
    out.push({ kind: "plan-am", title: "Guten Morgen ☀️", body: "Plan deinen Tag – was sind heute deine 3 wichtigsten Dinge?", url: "./#heute" });
  if (n.plan !== false && P.pmPush !== false && L.h === 20 && pd?.blocks?.length && !pd.pm) {
    const dn = pd.blocks.filter((b) => b.done).length;
    out.push({ kind: "plan-pm", title: "Wie war dein Tag? 🌙", body: `${dn} von ${pd.blocks.length} erledigt – kurz abhaken?`, url: "./#heute" });
  }
  return out.map((o) => ({ ...o, day: L.day }));
}

const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT"), Deno.env.get("VAPID_PUBLIC_KEY"), Deno.env.get("VAPID_PRIVATE_KEY"));
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", ...cors } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  let only = null;
  if (body.test) {
    // Test-Mitteilung: nur an den angemeldeten Nutzer selbst
    const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data, error } = await sb.auth.getUser(jwt);
    if (error || !data.user) return json({ error: "Bitte neu anmelden" }, 401);
    only = data.user.id;
  } else if (!Deno.env.get("CRON_SECRET") || req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) {
    return json({ error: "forbidden" }, 403);
  }
  let q = sb.from("push_subs").select("*");
  if (only) q = q.eq("user_id", only);
  const { data: subs, error } = await q;
  if (error) return json({ error: error.message }, 500);
  if (!subs?.length) return json({ sent: 0 });
  const ids = [...new Set(subs.map((s) => s.user_id))];
  const { data: states } = await sb.from("app_state").select("user_id,data").in("user_id", ids);
  const now = Date.now();
  let sent = 0;
  for (const uid of ids) {
    const S = states?.find((s) => s.user_id === uid)?.data;
    const msgs = only ? [{ kind: "probe", title: "Stempeluhr", body: "Mitteilungen funktionieren 🎉" }] : S ? due(S, now) : [];
    for (const m of msgs) {
      if (!only) {
        // jede Art höchstens einmal pro Tag
        const { data: ins } = await sb.from("push_log").upsert({ user_id: uid, kind: m.kind, day: m.day }, { onConflict: "user_id,kind,day", ignoreDuplicates: true }).select();
        if (!ins?.length) continue;
      }
      for (const s of subs.filter((x) => x.user_id === uid)) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: m.title, body: m.body, tag: m.kind, url: m.url }));
          sent++;
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) await sb.from("push_subs").delete().eq("endpoint", s.endpoint);
        }
      }
    }
  }
  return json({ sent });
});
