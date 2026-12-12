// Fait parler les partenaires. D'abord avec une voix naturelle d'OpenAI, produite par la
// fonction serveur `speak` (la clé OpenAI n'est jamais dans l'app) ; si elle ne répond
// pas, avec les voix de l'iPad (`expo-speech`), pour qu'une conversation ne reste jamais
// muette. Le son est joué au fil de l'eau, pendant qu'il arrive (12 déc. 2026) : avec le
// moteur Realtime d'OpenAI, `speak` l'envoie morceau par morceau, et attendre la fin du
// téléchargement retardait la voix de toute la durée de la phrase. Rien n'est écrit sur
// le téléphone.
//
// Voix de l'iPad : on ne suppose jamais qu'une voix précise est installée. On demande
// juste une LANGUE à l'OS, qui choisit lui-même une voix installée dans cette langue ;
// en cas d'échec (langue absente de l'appareil), on retombe sur l'anglais sans accent.

import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from "expo-audio";
import * as Speech from "expo-speech";

import type { Accent } from "@/data/partners";
import { supabase, supabaseKey, supabaseUrl } from "@/lib/supabase";
import type { VoiceSpeed } from "@/state/profile";

const ACCENT_LANGUAGE: Record<Accent, string> = { uk: "en-GB", us: "en-US" };

const SPEED_RATE: Record<VoiceSpeed, number> = { lente: 0.8, normale: 1.0, rapide: 1.2 };

// Si la voix naturelle n'a pas commencé au bout de ce délai (serveur en panne, réseau
// coupé…), on passe à la voix de l'iPad. `speak` répond d'habitude en 1,5 à 2,5 s.
const NATURAL_START_TIMEOUT_MS = 10_000;

// Chaque nouvelle réplique (ou un arrêt) invalide la précédente, même si celle-ci est
// encore en train de se télécharger : elle ne sera alors jamais jouée.
let turn = 0;
let stopCurrent: (() => void) | null = null;

export type SpeakInput = {
  // Séance dont la DERNIÈRE réplique du partenaire doit être dite (voir la fonction `speak`).
  sessionId: string;
  // Texte de cette réplique, pour la voix de l'iPad si la voix naturelle échoue.
  text: string;
  accent: Accent;
  speed: VoiceSpeed;
  // Appelé quand le son démarre vraiment (environ 1,5 à 2,5 s après la demande).
  onStart: () => void;
  onDone: () => void;
};

export function speak(input: SpeakInput) {
  stopSpeaking();
  const mine = ++turn;
  void speakNatural(input, mine).catch(() => {
    if (mine === turn) speakWithDevice(input);
  });
}

async function speakNatural({ sessionId, speed, onStart, onDone }: SpeakInput, mine: number) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("no_session");

  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  if (mine !== turn) return;

  // La promesse se résout quand le son démarre, et échoue s'il ne démarre pas : `speak`
  // passe alors à la voix de l'iPad. Une erreur APRÈS le démarrage termine simplement la
  // réplique (on ne la relit pas une seconde fois avec une autre voix).
  await new Promise<void>((resolve, reject) => {
    const player: AudioPlayer = createAudioPlayer(
      {
        uri: `${supabaseUrl}/functions/v1/speak?session=${encodeURIComponent(sessionId)}`,
        headers: { Authorization: `Bearer ${token}`, apikey: supabaseKey },
      },
      { updateInterval: 100 },
    );
    let started = false;
    let cleaned = false;
    const cleanUp = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(timer);
      subscription.remove();
      player.remove();
      if (stopCurrent === cleanUp) stopCurrent = null;
    };
    const failBeforeStart = () => {
      if (cleaned) return;
      cleanUp();
      reject(new Error("voice_unavailable"));
    };
    const timer = setTimeout(() => {
      if (!started) failBeforeStart();
    }, NATURAL_START_TIMEOUT_MS);
    const subscription = player.addListener("playbackStatusUpdate", (status) => {
      if (!started) {
        if (status.error) {
          failBeforeStart();
          return;
        }
        if (status.playing) {
          started = true;
          clearTimeout(timer);
          onStart();
          resolve();
        }
      }
      if (started && (status.didJustFinish || status.error)) {
        cleanUp();
        onDone();
      }
    });
    stopCurrent = cleanUp;
    player.setPlaybackRate(SPEED_RATE[speed]);
    player.play();
  });
}

function speakWithDevice({ text, accent, speed, onStart, onDone }: SpeakInput) {
  const rate = SPEED_RATE[speed];
  onStart();
  Speech.speak(text, {
    language: ACCENT_LANGUAGE[accent],
    rate,
    onDone,
    onError: () => {
      // Repli : l'appareil n'a peut-être pas cette langue installée.
      Speech.speak(text, { rate, onDone, onError: onDone });
    },
  });
}

// Coupe la voix en cours, quelle qu'elle soit. N'appelle pas `onDone` : on s'arrête parce
// qu'on quitte l'écran ou qu'une nouvelle réplique commence.
export function stopSpeaking() {
  turn++;
  stopCurrent?.();
  Speech.stop();
}
