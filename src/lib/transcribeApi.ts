// Client léger de la fonction serveur « transcribe » (supabase/functions/transcribe).
//
// L'enregistrement part sur le serveur, qui le transcrit via OpenAI puis le jette tout
// de suite : aucune voix n'est jamais conservée. Erreurs traduites via le même
// mécanisme que `conversationApi.ts` (mêmes codes, voir `aiErrors` dans `src/i18n`).
//
// Envoi natif du fichier (`File.upload`), pas `fetch` + `ArrayBuffer` : sur Android, le
// `fetch` de React Native n'envoyait pas le son (14 octets reçus, refusés par OpenAI,
// 27 déc. 2026). L'envoi natif lit le fichier lui-même, sur iOS comme sur Android.

import { File } from "expo-file-system";

import { ConversationError } from "@/lib/conversationApi";
import { supabase, supabaseKey, supabaseUrl } from "@/lib/supabase";

export async function transcribe(fileUri: string): Promise<string> {
  const { data: auth } = await supabase.auth.getSession();
  const token = auth.session?.access_token;
  if (!token) throw new ConversationError("unauthorized");

  let status: number;
  let body: string;
  try {
    ({ status, body } = await new File(fileUri).upload(`${supabaseUrl}/functions/v1/transcribe`, {
      headers: { Authorization: `Bearer ${token}`, apikey: supabaseKey, "Content-Type": "audio/m4a" },
      mimeType: "audio/m4a",
    }));
  } catch {
    throw new ConversationError("network");
  }

  let result: { text?: string; error?: string } | null = null;
  try {
    result = JSON.parse(body);
  } catch {
    // Pas du JSON : traité plus bas comme une erreur générique.
  }
  if (status < 200 || status >= 300 || typeof result?.error === "string") {
    throw new ConversationError(typeof result?.error === "string" ? result.error : "network");
  }

  const text = result?.text?.trim();
  if (!text) throw new ConversationError("no_speech");
  return text;
}
