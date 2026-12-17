// Client léger de la fonction serveur « transcribe » (supabase/functions/transcribe).
//
// L'enregistrement part sur le serveur, qui le transcrit via OpenAI puis le jette tout
// de suite : aucune voix n'est jamais conservée. Erreurs traduites via le même
// mécanisme que `conversationApi.ts` (mêmes codes, voir `aiErrors` dans `src/i18n`).

import { ConversationError, errorCode } from "@/lib/conversationApi";
import { supabase } from "@/lib/supabase";

export async function transcribe(fileUri: string): Promise<string> {
  // Un fichier local se lit comme une requête réseau ordinaire sur `file://`.
  const audio = await (await fetch(fileUri)).arrayBuffer();

  const { data, error } = await supabase.functions.invoke("transcribe", {
    body: audio,
    headers: { "Content-Type": "audio/m4a" },
  });
  if (error) throw new ConversationError(await errorCode(error));

  const text = (data as { text?: string } | null)?.text?.trim();
  if (!text) throw new ConversationError("no_speech");
  return text;
}
