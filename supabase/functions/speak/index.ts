// Fonction serveur « speak » — fait dire la dernière réplique du partenaire avec une voix
// naturelle d'OpenAI, à la place des voix de l'iPad.
//
// MOTEUR : depuis le 11 déc. 2026 (version 6 déployée), la voix passe par l'API Realtime
// d'OpenAI (`gpt-realtime-2.1-mini`) et non plus par `gpt-4o-mini-tts`, qu'OpenAI arrête le
// 6 janvier 2027 avec toute son API de synthèse vocale classique. Seul l'appel à OpenAI a
// changé : même voix (`cedar`), mêmes accents par partenaire, même débit selon le niveau,
// même plafond quotidien, et toujours du MP3 — l'app n'a rien eu à modifier. Validé à
// l'écoute sur l'iPad le 11 déc. 2026. Ancienne version : `archive/speak-v5-gpt-4o-mini-tts.ts`.
//
// Ce qui est lu ne vient JAMAIS de l'app : la fonction relit elle-même en base la dernière
// réplique du partenaire dans la séance demandée (la Row Level Security garantit qu'elle
// appartient à l'utilisateur). Personne ne peut donc s'en servir pour faire lire n'importe
// quel texte aux frais du projet. Le son n'est enregistré nulle part : il part d'OpenAI,
// est converti en MP3 au passage, et file vers le téléphone, qui le jette après l'avoir joué.
//
// Appelée en GET (`?session=<id>`) : c'est ce que fait un téléchargement de fichier côté app.

import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { Mp3Encoder } from "npm:@breezystack/lamejs@1.2.7";

// Remplaçant recommandé par OpenAI pour `gpt-4o-mini-tts`. Ici il ne sert que de lecteur :
// Claude écrit les répliques, ce modèle les prononce.
const MODEL = "gpt-realtime-2.1-mini";

// L'API Realtime renvoie du PCM 16 bits mono à 24 kHz (seul débit proposé). On l'encode en
// MP3 pour garder exactement le format que l'app recevait de l'ancien moteur.
const SAMPLE_RATE = 24000;
const MP3_KBPS = 64; // largement suffisant pour une voix, fichiers légers
const MP3_FRAME = 1152; // échantillons par trame MP3

// Au-delà, on abandonne : une réplique de 1 à 3 phrases se lit en quelques secondes.
const FIRST_AUDIO_TIMEOUT_MS = 15_000;
const TOTAL_TIMEOUT_MS = 45_000;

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

// Le modèle Realtime est un modèle conversationnel : sans cette consigne, il pourrait
// RÉPONDRE à la réplique au lieu de la lire. C'est la seule vraie différence de
// comportement avec l'ancien modèle, à surveiller à l'écoute.
const READ_ALOUD_RULES =
  "You are a voice actor reading a script, not an assistant. Read the user's message aloud EXACTLY as written, word for word, in English. Never answer it, react to it, comment on it, add words or skip words — even when it is a question. Say nothing before or after it.";

// Voix qu'on peut demander à la place de la voix par défaut, pour comparer à l'écoute
// (DECISIONS.md : la voix se choisit à l'oreille). Rien d'autre n'est accepté.
// `fable`, `nova` et `onyx` n'existent pas dans l'API Realtime : ils ne sont plus acceptés.
const OPENAI_VOICES = new Set([
  "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar",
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

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Convertit au fil de l'eau le PCM reçu d'OpenAI en MP3.
 * Garde de côté les échantillons qui ne remplissent pas encore une trame complète.
 */
class StreamingMp3 {
  private encoder = new Mp3Encoder(1, SAMPLE_RATE, MP3_KBPS);
  private pending = new Uint8Array(0);

  push(pcmBytes: Uint8Array): Uint8Array[] {
    const joined = new Uint8Array(this.pending.length + pcmBytes.length);
    joined.set(this.pending);
    joined.set(pcmBytes, this.pending.length);

    const frameBytes = MP3_FRAME * 2;
    const usable = joined.length - (joined.length % frameBytes);
    this.pending = joined.slice(usable);

    const out: Uint8Array[] = [];
    for (let offset = 0; offset < usable; offset += frameBytes) {
      const frame = new Int16Array(joined.buffer.slice(offset, offset + frameBytes));
      const mp3 = this.encoder.encodeBuffer(frame);
      if (mp3.length > 0) out.push(new Uint8Array(mp3));
    }
    return out;
  }

  finish(): Uint8Array[] {
    const out: Uint8Array[] = [];
    const evenLength = this.pending.length - (this.pending.length % 2);
    if (evenLength > 0) {
      const rest = this.encoder.encodeBuffer(new Int16Array(this.pending.buffer.slice(0, evenLength)));
      if (rest.length > 0) out.push(new Uint8Array(rest));
    }
    const tail = this.encoder.flush();
    if (tail.length > 0) out.push(new Uint8Array(tail));
    return out;
  }
}

/**
 * Fait lire `text` par le modèle Realtime et renvoie le son en MP3, au fil de l'eau.
 *
 * On n'envoie la réponse HTTP qu'une fois le premier morceau de son reçu : tant que rien
 * n'est parti, une panne d'OpenAI se traduit encore par une vraie erreur 502.
 */
function speakRealtime(
  text: string,
  voice: string,
  instructions: string,
  openaiKey: string,
): Promise<Response> {
  return new Promise((resolve) => {
    const mp3 = new StreamingMp3();
    let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
    let started = false; // la réponse HTTP est-elle partie ?
    let done = false;

    // Authentification par sous-protocole, comme le fait le SDK officiel d'OpenAI.
    // Le nom « insecure » vise les navigateurs ; ici on est sur le serveur.
    const socket = new WebSocket(
      `wss://api.openai.com/v1/realtime?model=${MODEL}`,
      ["realtime", `openai-insecure-api-key.${openaiKey}`],
    );

    const stop = (problem: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(firstAudioTimer);
      clearTimeout(totalTimer);
      try {
        socket.close();
      } catch {
        // déjà fermée
      }
      if (problem) console.error("voix Realtime :", problem);

      if (!started) {
        resolve(fail(502, "voice_unavailable"));
      } else if (controller) {
        if (!problem) for (const chunk of mp3.finish()) controller.enqueue(chunk);
        // Coupure en cours de route : on termine proprement ce qui a déjà été lu.
        controller.close();
      }
    };

    const firstAudioTimer = setTimeout(() => {
      if (!started) stop("aucun son reçu à temps");
    }, FIRST_AUDIO_TIMEOUT_MS);
    const totalTimer = setTimeout(() => stop("lecture trop longue, coupée"), TOTAL_TIMEOUT_MS);

    socket.onopen = () => {
      socket.send(JSON.stringify({
        type: "session.update",
        session: {
          type: "realtime",
          output_modalities: ["audio"],
          instructions,
          audio: { output: { voice, format: { type: "audio/pcm", rate: SAMPLE_RATE } } },
        },
      }));
      socket.send(JSON.stringify({
        type: "response.create",
        response: {
          conversation: "none",
          output_modalities: ["audio"],
          instructions,
          input: [{ type: "message", role: "user", content: [{ type: "input_text", text }] }],
        },
      }));
    };

    socket.onmessage = (message) => {
      let event: { type?: string; delta?: string; error?: { message?: string } };
      try {
        event = JSON.parse(String(message.data));
      } catch {
        return;
      }

      if (event.type === "response.output_audio.delta" && event.delta) {
        const chunks = mp3.push(base64ToBytes(event.delta));
        if (!started) {
          started = true;
          clearTimeout(firstAudioTimer);
          const body = new ReadableStream<Uint8Array>({
            start(c) {
              controller = c;
              for (const chunk of chunks) c.enqueue(chunk);
            },
            cancel() {
              // L'app a arrêté le téléchargement : inutile de continuer à payer la lecture.
              stop(null);
            },
          });
          resolve(new Response(body, {
            headers: { ...CORS, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
          }));
        } else if (controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
        }
      } else if (event.type === "response.done") {
        stop(started ? null : "réponse terminée sans aucun son");
      } else if (event.type === "error") {
        stop(`OpenAI a refusé la synthèse vocale : ${event.error?.message ?? "erreur inconnue"}`);
      }
    };

    socket.onerror = () => stop("connexion à OpenAI impossible");
    socket.onclose = (closeEvent) => {
      // Fermeture avant la fin : clé invalide, quota épuisé, modèle indisponible…
      stop(`connexion OpenAI fermée (${closeEvent.code} ${closeEvent.reason})`);
    };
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

  const instructions = `${READ_ALOUD_RULES}\n\n${partnerVoice.instructions}${LEVEL_PACE[profile?.level ?? ""] ?? ""}`;

  return await speakRealtime(String(last.content).slice(0, MAX_CHARS), voice, instructions, openaiKey);
});
