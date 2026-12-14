// Routine-App – Mitteilungen. Wird alle 5 Min. vom Zeitplan aufgerufen (mit x-cron-secret)
// oder von der App für eine Test-Mitteilung (mit Login). Deploy: supabase functions deploy routine-notify --no-verify-jwt
import webpush from "npm:web-push@3.6.7";
import { createClient } from "jsr:@supabase/supabase-js@2";

// ---- reine Logik (testbar) ----
const TZ = "Europe/Vienna";
function local(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, h: +p.hour, m: +p.minute };
}
const addDay = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const wdOf = (day) => new Date(day + "T12:00:00Z").getUTCDay();
const isDone = (S, day, key) => (S.done?.[day] || []).includes(key);
function stepDue(S, r, s, day) {
  if (!(s.every > 1)) return true;
  const key = r.id + ":" + s.id;
  if (isDone(S, day, key)) return true;
  for (let i = 1; i < s.every; i++) if (isDone(S, addDay(day, -i), key)) return false;
  return true;
}
function openSteps(S, day, time) {
  const out = [];
  for (const r of S.routines || []) {
    if (r.time !== time || !(r.days || []).includes(wdOf(day))) continue;
    for (const s of r.steps || []) if (stepDue(S, r, s, day) && !isDone(S, day, r.id + ":" + s.id)) out.push(s.t);
  }
  return out;
}
const toM = (hm, def) => { const m = /^(\d\d):(\d\d)$/.exec(hm || def); return +m[1] * 60 + +m[2]; };
function due(S, now) {
  const n = S.set?.notify || {}, L = local(now), mins = L.h * 60 + L.m, out = [];
  if (!n.on) return out;
  for (const [t, label, key, def] of [["m", "Morgenroutine", "mT", "08:00"], ["a", "Abendroutine", "aT", "21:00"]]) {
    if (n[t] === false) continue;
    const at = toM(n[key], def);
    if (mins < at || mins >= at + 120) continue;
    const open = openSteps(S, L.day, t);
    if (open.length) out.push({ kind: "routine-" + t, title: label, body: `${open.length} ${open.length === 1 ? "Schritt" : "Schritte"} offen: ${open.slice(0, 3).join(", ")}${open.length > 3 ? " …" : ""}` });
  }
  if (n.prod !== false && mins >= toM(n.mT, "08:00")) {
    for (const p of S.products || []) {
      if (!p.opened || !(p.months > 0)) continue;
      const e = new Date(p.opened + "T12:00:00Z"); e.setUTCMonth(e.getUTCMonth() + +p.months);
      const left = Math.round((e.getTime() - Date.parse(L.day + "T12:00:00Z")) / 864e5);
      if (left === 7 || left === 0) out.push({ kind: `routine-prod-${p.id}-${left}`, title: p.name, body: left ? "Läuft in 7 Tagen ab." : "Läuft heute ab – Zeit für ein neues." });
    }
  }
  return out.map((o) => ({ ...o, day: L.day, url: "./" }));
}
// ---- Ende reine Logik ----

if (typeof Deno !== "undefined") {
  const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT"), Deno.env.get("VAPID_PUBLIC_KEY"), Deno.env.get("VAPID_PRIVATE_KEY"));
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
  const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", ...cors } });
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    const body = await req.json().catch(() => ({}));
    let only = null;
    if (body.test) {
      const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
      const { data, error } = await sb.auth.getUser(jwt);
      if (error || !data.user) return json({ error: "Bitte neu anmelden" }, 401);
      only = data.user.id;
    } else if (!Deno.env.get("CRON_SECRET") || req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) {
      return json({ error: "forbidden" }, 403);
    }
    let q = sb.from("routine_push_subs").select("*");
    if (only) q = q.eq("user_id", only);
    const { data: subs, error } = await q;
    if (error) return json({ error: error.message }, 500);
    if (!subs?.length) return json({ sent: 0 });
    const ids = [...new Set(subs.map((s) => s.user_id))];
    const { data: states } = await sb.from("routine_state").select("user_id,data").in("user_id", ids);
    const now = Date.now();
    let sent = 0;
    for (const uid of ids) {
      const S = states?.find((s) => s.user_id === uid)?.data;
      const msgs = only ? [{ kind: "probe", title: "Routine", body: "Mitteilungen funktionieren." }] : S ? due(S, now) : [];
      for (const m of msgs) {
        if (!only) {
          // jede Art höchstens einmal pro Tag (gleiche Tabelle wie die Stempeluhr, eigene Namen)
          const { data: ins } = await sb.from("push_log").upsert({ user_id: uid, kind: m.kind, day: m.day }, { onConflict: "user_id,kind,day", ignoreDuplicates: true }).select();
          if (!ins?.length) continue;
        }
        for (const s of subs.filter((x) => x.user_id === uid)) {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: m.title, body: m.body, tag: m.kind, url: m.url }));
            sent++;
          } catch (e) {
            if (e.statusCode === 404 || e.statusCode === 410) await sb.from("routine_push_subs").delete().eq("endpoint", s.endpoint);
          }
        }
      }
    }
    return json({ sent });
  });
}
