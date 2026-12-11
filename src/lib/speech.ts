// Fait parler les partenaires. D'abord avec une voix naturelle d'OpenAI, produite par la
// fonction serveur `speak` (la clé OpenAI n'est jamais dans l'app) ; si elle ne répond
// pas, avec les voix de l'iPad (`expo-speech`), pour qu'une conversation ne reste jamais
// muette. Le son reçu n'est gardé que le temps de le jouer, puis effacé du téléphone.
//
// Voix de l'iPad : on ne suppose jamais qu'une voix précise est installée. On demande
// juste une LANGUE à l'OS, qui choisit lui-même une voix installée dans cette langue ;
// en cas d'échec (langue absente de l'appareil), on retombe sur l'anglais sans accent.

import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { File, Paths } from "expo-file-system";
import * as Speech from "expo-speech";

import type { Accent } from "@/data/partners";
import { supabase, supabaseKey, supabaseUrl } from "@/lib/supabase";
import type { VoiceSpeed } from "@/state/profile";

const ACCENT_LANGUAGE: Record<Accent, string> = { uk: "en-GB", us: "en-US" };

const SPEED_RATE: Record<VoiceSpeed, number> = { lente: 0.8, normale: 1.0, rapide: 1.2 };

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
  // Appelé quand le son démarre vraiment (le téléchargement prend environ une seconde).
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

  const file = await File.downloadFileAsync(
    `${supabaseUrl}/functions/v1/speak?session=${encodeURIComponent(sessionId)}`,
    new File(Paths.cache, `voix-${Date.now()}-${mine}.mp3`),
    { headers: { Authorization: `Bearer ${token}`, apikey: supabaseKey }, idempotent: true },
  );
  if (mine !== turn) {
    deleteQuietly(file);
    return;
  }

  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  const player: AudioPlayer = createAudioPlayer(file.uri);
  let cleaned = false;
  const cleanUp = () => {
    if (cleaned) return;
    cleaned = true;
    subscription.remove();
    player.remove();
    deleteQuietly(file);
    if (stopCurrent === cleanUp) stopCurrent = null;
  };
  const subscription = player.addListener("playbackStatusUpdate", (status) => {
    if (!status.didJustFinish) return;
    cleanUp();
    onDone();
  });
  stopCurrent = cleanUp;
  player.setPlaybackRate(SPEED_RATE[speed]);
  player.play();
  onStart();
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

function deleteQuietly(file: File) {
  try {
    file.delete();
  } catch {
    // Déjà effacé : rien à faire, le cache du téléphone sera nettoyé par l'OS au besoin.
  }
}

// Coupe la voix en cours, quelle qu'elle soit. N'appelle pas `onDone` : on s'arrête parce
// qu'on quitte l'écran ou qu'une nouvelle réplique commence.
export function stopSpeaking() {
  turn++;
  stopCurrent?.();
  Speech.stop();
}
