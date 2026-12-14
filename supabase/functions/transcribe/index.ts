// Fonction serveur « transcribe » — transforme un enregistrement vocal en texte.
//
// La clé OpenAI ne vit qu'ici, jamais dans l'app (même principe que la clé Claude dans
// `conversation`). L'enregistrement reçu n'est jamais écrit sur disque ni en base :
// il part directement vers OpenAI, puis il est oublié. L'app est faite pour le monde
// entier (voir DECISIONS.md, principe fondateur) : les erreurs sont des codes, traduits
// côté app dans la langue de l'utilisateur.

import { createClient } from "npm:@supabase/supabase-js@2.119.2";

// OpenAI retenu dans DECISIONS.md (même prix qu'ElevenLabs Scribe, documentation
// accessible depuis l'environnement de travail).
// Depuis le 12 déc. 2026 (version 2 déployée) : `gpt-transcribe`, à la place de
// `gpt-4o-mini-transcribe` qu'OpenAI arrête le 26 février 2027. Même API, mêmes réglages ;
// ~0,45 centime la minute au lieu de 0,3. Ancienne version :
// `archive/transcribe-v1-gpt-4o-mini-transcribe.ts`.
const MODEL = "gpt-transcribe";

// Les réponses sont en anglais, même imparfait : c'est la langue apprise, donc la
// langue parlée dans l'app, quelle que soit la langue maternelle de l'utilisateur.
const LANGUAGE = "en";

// Une réplique parlée dépasse rarement 1 minute ; 8 Mo couvrent large pour de l'AAC/M4A.
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function fail(status: number, code: string) {
  return new Response(JSON.stringify({ error: code }), { status, headers: JSON_HEADERS });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: JSON_HEADERS });
  if (req.method !== "POST") return fail(405, "method_not_allowed");

  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!openaiKey) return fail(503, "ai_not_configured");
  if (!supabaseUrl || !anonKey) return fail(503, "server_not_configured");

  const authorization = req.headers.get("Authorization");
  if (!authorization) return fail(401, "unauthorized");

  // On vérifie que c'est bien un utilisateur réel, pas seulement une clé publique,
  // même si rien de ses données n'est lu ni écrit ici — par cohérence avec
  // `conversation`, et pour qu'un appel anonyme ne consomme jamais de crédit OpenAI.
  const db = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  // Le forfait mensuel se lit en même temps que l'identité, pour ne pas ajouter d'attente.
  const [{ data: auth, error: authError }, quota] = await Promise.all([
    db.auth.getUser(),
    db.rpc("quota_status").maybeSingle(),
  ]);
  if (authError || !auth?.user) return fail(401, "unauthorized");
  // Forfait épuisé (32 séances de 30 min par mois) : pas la peine de payer la transcription.
  // Calcul en échec : on laisse passer, comme dans `conversation`.
  if (quota.error) console.error("forfait illisible", quota.error.message);
  const q = quota.data as { used_seconds: number; limit_seconds: number } | null;
  if (q && q.used_seconds >= q.limit_seconds) return fail(429, "monthly_limit");

  const audio = await req.arrayBuffer();
  if (audio.byteLength === 0) return fail(400, "bad_request");
  if (audio.byteLength > MAX_AUDIO_BYTES) return fail(413, "bad_request");

  const contentType = req.headers.get("content-type") || "audio/m4a";
  const form = new FormData();
  form.append("file", new Blob([audio], { type: contentType }), "speech.m4a");
  form.append("model", MODEL);
  form.append("language", LANGUAGE);

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}` },
      body: form,
    });
  } catch (e) {
    console.error("appel OpenAI impossible", e instanceof Error ? e.message : e);
    return fail(502, "transcription_failed");
  }

  if (!response.ok) {
    const body = await response.text();
    console.error("OpenAI a refusé la transcription", response.status, body);
    return fail(502, "transcription_failed");
  }

  const result = (await response.json()) as { text?: string };
  const text = result.text?.trim();
  if (!text) return fail(200, "no_speech");

  return new Response(JSON.stringify({ text }), { headers: JSON_HEADERS });
});
