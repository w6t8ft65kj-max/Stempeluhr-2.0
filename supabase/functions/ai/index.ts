import { createClient } from "jsr:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
const LIMIT = 40;
const BASE = "Du bist der Assistent in der App Stempeluhr. Der Nutzer ist ein Lehrling in Österreich (Arbeit und Berufsschule). Antworte auf Deutsch, freundlich, sachlich und kurz: höchstens 5 Sätze, ohne Überschriften und ohne Tabellen. **Fett** ist erlaubt. Nutze die Daten unten, wenn die Frage dazu passt, und erfinde keine Zahlen. Bei Fragen zu Schulstoff erkläre einfach und mit Beispiel. Bei Rechtsfragen (Arbeitszeit, Urlaub) gib eine allgemeine Auskunft und empfiehl, beim Ausbilder oder der Arbeiterkammer nachzufragen.";
const ACT = BASE + `
Du kannst auch Dinge in der App erledigen. Antworte immer als JSON mit:
- "transcript": was der Nutzer gesagt hat (bei Sprachnachrichten wörtlich, sonst die Frage),
- "say": deine kurze Antwort an den Nutzer,
- "actions": Liste der Aktionen, die die App ausführen soll (leer, wenn nichts zu tun ist).
- "remember": Liste kurzer Fakten für dein Gedächtnis (je max. 1 Satz, in der dritten Person, z. B. "Ausbilder heißt Markus"). Nur wenn der Nutzer etwas dauerhaft Wichtiges über sich sagt (Ziele, Vorlieben, Gewohnheiten, Personen, Pläne) oder ausdrücklich "merk dir" sagt. Nichts, was schon im Gedächtnis steht. Keine Passwörter, Kontonummern oder Gesundheitsdaten. Sonst leer.
- "forget": Liste von Einträgen aus dem Gedächtnis (genauer Wortlaut), die gelöscht werden sollen, wenn der Nutzer sagt, dass etwas nicht mehr stimmt oder vergessen werden soll.
Nutze dein Gedächtnis (in den Daten unten), um persönlich zu antworten, aber erwähne es nicht bei jeder Antwort.
Erlaubte Aktionen (type): stamp_in, stamp_out, pause_start, pause_end, todo (text, date optional), note (text), exam (subject, date, examType z. B. Test/Schularbeit, text = Thema), grade (subject, grade 1-5 oder pct, examType), gym (date, text = Trainingsart z. B. Push/Pull/Beine, note = Übungen), absence (date, absType: urlaub/krank/schule/za/sonder, endDate optional), block (Termin im Tagesplan: date, from "HH:MM", to "HH:MM", text, cat: arbeit/schule/lernen/gym/termin/privat/pause).
Datumsangaben immer als YYYY-MM-DD, berechnet vom heutigen Datum aus den Daten. Führe nur Aktionen aus, die der Nutzer wirklich verlangt.`;
const PHOTO = `Du liest ein Foto für die App Stempeluhr (Lehrling in Österreich). Erkenne Stundenplan-Stunden, Test-Termine, Noten und Aufgaben und gib sie als JSON zurück:
- "say": ein Satz, was du erkannt hast,
- "lessons": [{day 1=Mo … 5=Fr, from "HH:MM", to "HH:MM", subject, room}],
- "exams": [{date YYYY-MM-DD, subject, examType, text}],
- "grades": [{subject, grade 1-5, pct optional, examType, date optional}],
- "todos": [{text, date optional}].
Das Bild kann auch ein Screenshot sein (z. B. WhatsApp vom Chef, Mail, Dienstplan): Termine und Aufgaben kommen dann als "todos" (Uhrzeit und Ort in den text), freie Tage, Krankenstand oder Schultage als "absences": [{date, absType: urlaub/krank/schule/za/sonder}].
Lass Listen leer, wenn nichts davon auf dem Bild ist. Erfinde nichts. Datum ohne Jahr: nimm das nächste passende Datum ab heute.`;
const BH = `Du schreibst Einträge für das Berichtsheft (Ausbildungsnachweis) eines Lehrlings in Österreich. Schreibe pro Tag 1–3 sachliche, kurze Stichpunkte in der Ich-Form ohne „Ich“, getrennt durch Zeilenumbrüche, z. B. "Router beim Kunden konfiguriert\\nNetzwerkkabel verlegt". Nutze nur die Informationen aus den Daten (Notizen, Projekte, erledigte Aufgaben, Abwesenheiten). Bei Berufsschule schreibe "Berufsschule" und die Fächer, falls bekannt. Wenn es zu einem Tag keine Informationen gibt, lass ihn weg. Antworte als JSON: {"days": {"YYYY-MM-DD": "Text"}}.`;
const QUIZ = `Du bist Lern-Coach für einen Lehrling in Österreich (Berufsschule). Erstelle ein Quiz zum Thema bzw. zu den Notizen auf dem Foto und antworte als JSON:
{"title": kurzer Titel, "questions": [{"q": Frage, "options": [genau 4 Antworten], "correct": Index 0-3 der richtigen Antwort, "explain": 1 kurzer Satz, warum}]}
Genau 6 Fragen, von leicht nach schwer, auf Deutsch, fachlich korrekt. Antworten etwa gleich lang, die richtige an zufälliger Position.`;
const PLAN = `Du planst den Tag eines Lehrlings in Österreich (Arbeit und Berufsschule). Antworte als JSON:
{"say": 1–2 kurze Sätze, warum der Plan so aussieht, "blocks": [{"t": kurzer Titel, "from": "HH:MM", "to": "HH:MM", "c": arbeit/schule/lernen/gym/termin/privat/pause}]}
Regeln: Nichts überschneiden, was schon im Plan steht (auch nicht die Arbeitszeit). Realistische Dauer (Lernen 30–60 Min., Gym 60–90 Min.), kurze Pausen dazwischen, Essen nicht vergessen. Wichtiges, Fälliges und Lernen für bald anstehende Tests zuerst. Nicht nach 22:30 planen. Wenn es um heute geht, nur Zeiten ab jetzt. Höchstens 8 neue Blöcke, nur neue Blöcke zurückgeben.`;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", ...cors } });
const media = (m) => m && typeof m.data === "string" && /^(image|audio)\/[a-z0-9.+-]+$/.test(m.mime || "") && m.data.length < 6_000_000 ? { inline_data: { mime_type: m.mime, data: m.data } } : null;
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return json({ error: "Bitte neu anmelden" }, 401);
  const { q, ctx, history, mode = "chat", image, audio } = await req.json().catch(() => ({}));
  const img = media(image), aud = media(audio);
  if (!["chat", "act", "photo", "bh", "quiz", "plan"].includes(mode)) return json({ error: "Unbekannter Modus" }, 400);
  if (mode === "photo" && !img) return json({ error: "Foto fehlt" }, 400);
  if ((mode === "quiz" || mode === "plan") && !img && (typeof q !== "string" || !q.trim())) return json({ error: "Thema fehlt" }, 400);
  if ((mode === "chat" || mode === "act") && !aud && (typeof q !== "string" || !q.trim() || q.length > 1000)) return json({ error: "Frage fehlt oder ist zu lang" }, 400);
  const day = new Date().toISOString().slice(0, 10);
  const { data: row } = await sb.from("ai_usage").select("n").eq("user_id", u.user.id).eq("day", day).maybeSingle();
  const n = row?.n || 0;
  if (n >= LIMIT) return json({ error: `Für heute sind deine ${LIMIT} KI-Anfragen aufgebraucht. Morgen geht's weiter.` }, 429);
  await sb.from("ai_usage").upsert({ user_id: u.user.id, day, n: n + 1 });
  const sys = { chat: BASE, act: ACT, photo: PHOTO, bh: BH, quiz: QUIZ, plan: PLAN }[mode] + "\n\nDaten des Nutzers:\n" + String(ctx || "").slice(0, 8000);
  const msgs = (Array.isArray(history) ? history : []).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-6).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content.slice(0, 2000) }] }));
  const parts = [];
  if (img) parts.push(img);
  if (aud) parts.push(aud, { text: "Sprachnachricht des Nutzers." });
  parts.push({ text: typeof q === "string" && q.trim() ? q.slice(0, mode === "plan" ? 4000 : 1000) : mode === "photo" ? "Was steht auf dem Foto?" : mode === "quiz" ? "Mach ein Quiz zu meinen Notizen." : mode === "bh" ? "Schreib das Berichtsheft für die Woche." : "" });
  const contents = mode === "photo" || mode === "bh" || mode === "quiz" || mode === "plan" ? [{ role: "user", parts }] : [...msgs, { role: "user", parts }];
  const gen = mode === "chat" ? { maxOutputTokens: 600 } : { maxOutputTokens: mode === "quiz" ? 2500 : 1500, responseMimeType: "application/json" };
  // Google ist manchmal überlastet (503): kurz warten, dann ein anderes Modell probieren
  const body = JSON.stringify({ system_instruction: { parts: [{ text: sys }] }, contents, generationConfig: gen });
  let j = {}, ok = false, busy = false;
  for (const [i, m] of ["gemini-flash-latest", "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.5-flash"].entries()) {
    if (i) await new Promise((res) => setTimeout(res, 700 * i));
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY"), "content-type": "application/json" }, body });
    j = await r.json().catch(() => ({}));
    if (r.ok) { ok = true; break; }
    busy = r.status === 429 || r.status >= 500;
    if (!busy) break;
  }
  if (!ok) {
    await sb.from("ai_usage").upsert({ user_id: u.user.id, day, n });
    return json({ error: busy ? "Die KI ist gerade überlastet. Probier es in einer Minute nochmal." : "Die KI ist gerade nicht erreichbar." }, 502);
  }
  const txt = (j.candidates?.[0]?.content?.parts || []).map((c) => c.text || "").join("").trim();
  if (mode === "chat") return json({ a: txt || "Dazu fällt mir gerade nichts ein." });
  try { return json({ r: JSON.parse(txt.replace(/^```json\s*|```$/g, "")) }); }
  catch { return json({ r: mode === "act" ? { say: txt || "Das hab ich nicht verstanden.", actions: [] } : {} }); }
});
