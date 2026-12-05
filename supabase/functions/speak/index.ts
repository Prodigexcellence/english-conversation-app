// Fonction serveur « speak » — fait dire la dernière réplique du partenaire avec une voix
// naturelle d'OpenAI (synthèse vocale), à la place des voix de l'iPad.
//
// Ce qui est lu ne vient JAMAIS de l'app : la fonction relit elle-même en base la dernière
// réplique du partenaire dans la séance demandée (la Row Level Security garantit qu'elle
// appartient à l'utilisateur). Personne ne peut donc s'en servir pour faire lire n'importe
// quel texte aux frais du projet. Le son n'est enregistré nulle part : il part directement
// d'OpenAI vers le téléphone, qui le jette après l'avoir joué.
//
// Appelée en GET (`?session=<id>`) : c'est ce que fait un téléchargement de fichier côté app.

import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const MODEL = "gpt-4o-mini-tts";

// Chaque partenaire a sa voix, et une consigne de diction : ce modèle sait prendre un
// accent et un ton qu'on lui décrit. Pensé pour un apprenant : articulé, jamais pressé.
// Voix choisies à l'écoute le 5 déc. 2026 : `cedar` pour les deux, l'accent et le ton
// donnés dans la consigne suffisant à les distinguer.
const PARTNER_VOICES: Record<string, { voice: string; instructions: string }> = {
  leo: {
    voice: "cedar",
    instructions:
      "Speak with a natural British English accent from southern England. Relaxed, friendly and curious, like chatting with a friend over a cup of tea. Articulate clearly for someone learning English, without sounding slow or robotic.",
  },
  marcus: {
    voice: "cedar",
    instructions:
      "Speak with a natural General American English accent. Warm, upbeat and encouraging, like a friendly person who enjoys the conversation. Articulate clearly for someone learning English, without sounding slow or robotic.",
  },
};

// Le rythme suit le niveau, comme le vocabulaire et les phrases (voir `LEVEL_GUIDES` dans
// la fonction `conversation`). Le réglage « Vitesse de la voix » de l'app s'y ajoute.
const LEVEL_PACE: Record<string, string> = {
  A1: " The listener is a complete beginner: speak noticeably slower than usual, with short clear pauses between phrases.",
  A2: " The listener is a beginner: speak a little slower than usual, with clear pauses between phrases.",
  C1: " The listener is advanced: speak at a natural, fluent pace.",
  C2: " The listener is near-native: speak at a natural native pace.",
};

// Voix qu'on peut demander à la place de la voix par défaut, pour comparer à l'écoute
// (DECISIONS.md : la voix se choisit à l'oreille). Rien d'autre n'est accepté.
const OPENAI_VOICES = new Set([
  "alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse", "marin", "cedar",
]);

// Une réplique fait 1 à 3 phrases ; au-delà, c'est anormal et on coupe.
const MAX_CHARS = 1000;

// Même plafond quotidien que `conversation` : une fois atteint, plus de voix non plus.
const DAILY_TOKEN_LIMIT = 300_000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function fail(status: number, code: string) {
  return new Response(JSON.stringify({ error: code }), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "GET") return fail(405, "method_not_allowed");

  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!openaiKey) return fail(503, "ai_not_configured");
  if (!supabaseUrl || !anonKey) return fail(503, "server_not_configured");

  const authorization = req.headers.get("Authorization");
  if (!authorization) return fail(401, "unauthorized");

  // Pas d'appel séparé pour vérifier qui appelle : la passerelle Supabase a déjà refusé tout
  // jeton invalide (`verify_jwt`), et la Row Level Security limite chacune des lectures
  // ci-dessous aux données de cet utilisateur. Mesuré le 5 déc. 2026 : cette vérification
  // en double et les lectures faites l'une après l'autre coûtaient 0,7 à 1,4 s avant que la
  // voix puisse partir. Les trois lectures se font donc en même temps.
  const db = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });

  const params = new URL(req.url).searchParams;
  const sessionId = params.get("session");
  if (!sessionId) return fail(400, "bad_request");

  const today = new Date().toISOString().slice(0, 10);
  const [{ data: usage }, { data: last }, { data: profile }] = await Promise.all([
    db.from("usage_daily").select("tokens_in, tokens_out").eq("day", today).maybeSingle(),
    db
      .from("messages")
      .select("content")
      .eq("session_id", sessionId)
      .eq("role", "assistant")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from("profiles").select("partner_id, level").maybeSingle(),
  ]);
  if (usage && usage.tokens_in + usage.tokens_out >= DAILY_TOKEN_LIMIT) return fail(429, "daily_limit");
  if (!last?.content) return fail(404, "session_not_found");
  const partnerVoice = PARTNER_VOICES[profile?.partner_id ?? "leo"] ?? PARTNER_VOICES.leo;
  const requested = params.get("voice");
  const voice = requested && OPENAI_VOICES.has(requested) ? requested : partnerVoice.voice;

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        voice,
        input: String(last.content).slice(0, MAX_CHARS),
        instructions: partnerVoice.instructions + (LEVEL_PACE[profile?.level ?? ""] ?? ""),
        response_format: "mp3",
      }),
    });
  } catch (e) {
    console.error("appel OpenAI impossible", e instanceof Error ? e.message : e);
    return fail(502, "voice_unavailable");
  }

  if (!response.ok || !response.body) {
    console.error("OpenAI a refusé la synthèse vocale", response.status, await response.text());
    return fail(502, "voice_unavailable");
  }

  // Le son est renvoyé au fil de l'eau, sans être gardé ni écrit nulle part ici.
  return new Response(response.body, {
    headers: { ...CORS, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
  });
});
