// Enregistrement du micro (étape 4b), via `expo-audio` — inclus dans Expo Go, pas
// besoin d'une version de développement. L'enregistrement est envoyé à la fonction
// serveur `transcribe` puis jeté tout de suite : aucune voix n'est jamais conservée.

import { requestRecordingPermissionsAsync, RecordingPresets, setAudioModeAsync, useAudioRecorder } from "expo-audio";
import { useRef } from "react";

export function useRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  // On ne redemande la permission et le mode audio qu'une fois par visite de l'écran.
  const ready = useRef(false);

  async function ensureReady(): Promise<boolean> {
    if (ready.current) return true;
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) return false;
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    ready.current = true;
    return true;
  }

  // Rend `false` si la permission micro a été refusée : l'écran doit alors prévenir,
  // pas rester silencieusement bloqué.
  async function start(): Promise<boolean> {
    const okay = await ensureReady();
    if (!okay) return false;
    await recorder.prepareToRecordAsync();
    recorder.record();
    return true;
  }

  // Rend l'adresse du fichier enregistré, ou `null` si rien n'a été capté.
  async function stop(): Promise<string | null> {
    await recorder.stop();
    return recorder.uri;
  }

  return { start, stop };
}
