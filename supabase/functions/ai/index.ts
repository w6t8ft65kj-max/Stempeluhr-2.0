import { createClient } from "jsr:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
const LIMIT = 40;
const SYS = "Du bist die KI in der App Stempeluhr. Der Nutzer ist ein Lehrling in Österreich (Arbeit und Berufsschule). Antworte auf Deutsch, freundlich, locker und kurz: höchstens 5 Sätze, ohne Überschriften und ohne Tabellen. **Fett** ist erlaubt. Nutze die Daten unten, wenn die Frage dazu passt, und erfinde keine Zahlen. Bei Fragen zu Schulstoff erkläre einfach und mit Beispiel. Bei Rechtsfragen (Arbeitszeit, Urlaub) gib eine allgemeine Auskunft und empfiehl, beim Ausbilder oder der Arbeiterkammer nachzufragen.";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", ...cors } });
Deno.serve(async (req) => {
if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
const { data: u } = await sb.auth.getUser(jwt);
if (!u?.user) return json({ error: "Bitte neu anmelden" }, 401);
const { q, ctx, history } = await req.json().catch(() => ({}));
if (typeof q !== "string" || !q.trim() || q.length > 1000) return json({ error: "Frage fehlt oder ist zu lang" }, 400);
const day = new Date().toISOString().slice(0, 10);
const { data: row } = await sb.from("ai_usage").select("n").eq("user_id", u.user.id).eq("day", day).maybeSingle();
const n = row?.n || 0;
if (n >= LIMIT) return json({ error: `Für heute sind deine ${LIMIT} KI-Fragen aufgebraucht. Morgen geht's weiter.` }, 429);
await sb.from("ai_usage").upsert({ user_id: u.user.id, day, n: n + 1 });
const msgs = (Array.isArray(history) ? history : []).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
msgs.push({ role: "user", content: q });
const contents = msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent", {
method: "POST",
headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY"), "content-type": "application/json" },
body: JSON.stringify({ system_instruction: { parts: [{ text: SYS + "\n\nDaten des Nutzers:\n" + String(ctx || "").slice(0, 6000) }] }, contents, generationConfig: { maxOutputTokens: 600 } }),
});
const j = await r.json().catch(() => ({}));
if (!r.ok) return json({ error: "Die KI ist gerade nicht erreichbar." + (j?.error?.message ? " (" + j.error.message + ")" : "") }, 502);
return json({ a: (j.candidates?.[0]?.content?.parts || []).map((c) => c.text || "").join("").trim() || "Dazu fällt mir gerade nichts ein." });
});
