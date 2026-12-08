// Fonction TEMPORAIRE « voice-samples » — extraits de voix à écouter sur l'iPad pour choisir
// le remplaçant de `gpt-4o-mini-tts`, qui ferme le 6 janvier 2027 (8 déc. 2026).
// À SUPPRIMER une fois la voix choisie.
//
// Chaque lien fabrique un extrait à la demande : la même réplique, lue par une voix donnée.
// Seules deux répliques fixes peuvent être lues (aucun texte libre) et un jeton est exigé :
// personne ne peut s'en servir pour faire lire autre chose aux frais du projet.
// Aucune donnée d'utilisateur ne passe ici, et rien n'est enregistré.
//
// GET ?k=<jeton>&p=leo|marcus&v=<voix>   (v : voir VOICES ci-dessous)

const TOKEN = "nl-ecoute-7f3k9q2m";

const GEMINI_MODEL = "gemini-3.8-flash-lite-tts";
const REALTIME_MODEL = "gpt-realtime-2.1-mini";
const CURRENT_MODEL = "gpt-4o-mini-tts";

// Mêmes répliques et mêmes consignes de diction que la fonction `speak`.
const PARTNERS: Record<string, { line: string; instructions: string }> = {
  leo: {
    line: "Oh, you went to London last weekend? That sounds lovely. What did you enjoy the most?",
    instructions:
      "Speak with a natural British English accent from southern England. Relaxed, friendly and curious, like chatting with a friend over a cup of tea. Articulate clearly for someone learning English, without sounding slow or robotic.",
  },
  marcus: {
    line: "Nice, so you've started running in the mornings? That's awesome. How far do you usually go?",
    instructions:
      "Speak with a natural General American English accent. Warm, upbeat and encouraging, like a friendly person who enjoys the conversation. Articulate clearly for someone learning English, without sounding slow or robotic.",
  },
};

type Engine = "current" | "realtime" | "gemini";
const VOICES: Record<string, { engine: Engine; voice: string }> = {
  "openai-actuelle": { engine: "current", voice: "cedar" },
  "openai-realtime-cedar": { engine: "realtime", voice: "cedar" },
  "openai-realtime-marin": { engine: "realtime", voice: "marin" },
  "gemini-achird": { engine: "gemini", voice: "Achird" },
  "gemini-umbriel": { engine: "gemini", voice: "Umbriel" },
  "gemini-charon": { engine: "gemini", voice: "Charon" },
  "gemini-puck": { engine: "gemini", voice: "Puck" },
};

function fail(status: number, message: string) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// PCM 16 bits mono -> fichier WAV lisible par Safari.
function wav(pcm: Uint8Array, rate = 24000): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function currentVoice(key: string, voice: string, line: string, instructions: string) {
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: CURRENT_MODEL, voice, input: line, instructions, response_format: "mp3" }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status} : ${await r.text()}`);
  return { body: new Uint8Array(await r.arrayBuffer()), type: "audio/mpeg" };
}

// Le modèle temps réel ne se parle que par une connexion WebSocket : on lui demande de lire
// la réplique mot pour mot, on récupère les morceaux de son, puis on ferme.
function realtimeVoice(key: string, voice: string, line: string, instructions: string) {
  return new Promise<{ body: Uint8Array; type: string }>((resolve, reject) => {
    const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${REALTIME_MODEL}`, [
      "realtime",
      `openai-insecure-api-key.${key}`,
    ]);
    const chunks: Uint8Array[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("délai dépassé (30 s)"));
    }, 30_000);
    const send = (event: unknown) => ws.send(JSON.stringify(event));

    ws.onopen = () => {
      send({
        type: "session.update",
        session: {
          type: "realtime",
          output_modalities: ["audio"],
          instructions: `${instructions} You are a text-to-speech voice: read the user's text aloud exactly as written, word for word, adding nothing.`,
          audio: { output: { voice, format: { type: "audio/pcm", rate: 24000 } } },
        },
      });
      send({
        type: "conversation.item.create",
        item: { type: "message", role: "user", content: [{ type: "input_text", text: line }] },
      });
      send({ type: "response.create" });
    };
    ws.onmessage = (m) => {
      const e = JSON.parse(String(m.data));
      if (e.type === "response.output_audio.delta" || e.type === "response.audio.delta") {
        chunks.push(fromBase64(e.delta));
      } else if (e.type === "error") {
        clearTimeout(timer);
        ws.close();
        reject(new Error(`OpenAI temps réel : ${JSON.stringify(e.error)}`));
      } else if (e.type === "response.done") {
        clearTimeout(timer);
        ws.close();
        const size = chunks.reduce((n, c) => n + c.length, 0);
        if (!size) return reject(new Error(`aucun son reçu : ${JSON.stringify(e.response?.status_details ?? {})}`));
        const pcm = new Uint8Array(size);
        let o = 0;
        for (const c of chunks) {
          pcm.set(c, o);
          o += c.length;
        }
        resolve({ body: wav(pcm), type: "audio/wav" });
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("connexion temps réel refusée"));
    };
  });
}

async function geminiVoice(key: string, voice: string, line: string, instructions: string) {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${instructions}\n\nSay exactly: "${line}"` }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
    },
  );
  if (!r.ok) throw new Error(`Gemini ${r.status} : ${await r.text()}`);
  const data = await r.json();
  const part = data?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: unknown }) => p.inlineData);
  if (!part) throw new Error(`Gemini : pas de son dans la réponse ${JSON.stringify(data).slice(0, 500)}`);
  const bytes = fromBase64(part.inlineData.data);
  const mime = String(part.inlineData.mimeType ?? "");
  // Selon la version, Gemini renvoie un WAV complet ou du PCM brut (24 kHz).
  if (mime.includes("wav")) return { body: bytes, type: "audio/wav" };
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
  return { body: wav(bytes, rate), type: "audio/wav" };
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  if (params.get("k") !== TOKEN) return fail(403, "jeton manquant");
  const partner = PARTNERS[params.get("p") ?? "leo"];
  const choice = VOICES[params.get("v") ?? ""];
  if (!partner || !choice) return fail(400, `voix inconnue. Voix possibles : ${Object.keys(VOICES).join(", ")}`);

  const openaiKey = Deno.env.get("OPENAI_API_KEY") ?? "";
  const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  if (choice.engine === "gemini" && !geminiKey) return fail(503, "GEMINI_API_KEY manquante dans les secrets Supabase");
  if (choice.engine !== "gemini" && !openaiKey) return fail(503, "OPENAI_API_KEY manquante");

  const started = Date.now();
  try {
    const audio =
      choice.engine === "gemini"
        ? await geminiVoice(geminiKey, choice.voice, partner.line, partner.instructions)
        : choice.engine === "realtime"
          ? await realtimeVoice(openaiKey, choice.voice, partner.line, partner.instructions)
          : await currentVoice(openaiKey, choice.voice, partner.line, partner.instructions);
    // Le délai de fabrication est donné dans l'en-tête, pour comparer aussi la rapidité.
    return new Response(audio.body, {
      headers: { "Content-Type": audio.type, "Cache-Control": "no-store", "X-Duree-Ms": String(Date.now() - started) },
    });
  } catch (e) {
    console.error("extrait impossible", params.get("v"), e instanceof Error ? e.message : e);
    return fail(502, `Extrait impossible : ${e instanceof Error ? e.message : String(e)}`);
  }
});
