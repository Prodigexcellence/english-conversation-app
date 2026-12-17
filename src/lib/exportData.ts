// Export de toutes ses données (RGPD, droit d'accès et à la portabilité, art. 15 et 20).
// Tout est lu au nom de l'utilisateur : la Row Level Security garantit qu'on n'exporte
// que ses propres données. Le fichier est un JSON lisible, partagé par la feuille de
// partage du téléphone (e-mail, Fichiers, AirDrop…), puis effacé du cache.

import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { supabase } from "@/lib/supabase";

// Supabase renvoie au plus 1000 lignes par requête : on lit les messages par pages.
const PAGE = 1000;

async function allMessages() {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("messages")
      .select("session_id, role, content, input_type, created_at")
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function exportMyData(dialogTitle: string): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) throw new Error("not_signed_in");

  const [profile, sessions, usage, messages] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase
      .from("sessions")
      .select("id, mode, topic, started_at, ended_at, summary, memo, corrections")
      .order("started_at", { ascending: true }),
    supabase.from("usage_daily").select("*").order("day", { ascending: true }),
    allMessages(),
  ]);
  if (profile.error) throw profile.error;
  if (sessions.error) throw sessions.error;

  const payload = {
    exported_at: new Date().toISOString(),
    account: { email: user.email, created_at: user.created_at },
    profile: profile.data,
    sessions: sessions.data,
    messages,
    usage: usage.data ?? [],
  };

  const file = new File(Paths.cache, `new-language-data-${new Date().toISOString().slice(0, 10)}.json`);
  if (file.exists) file.delete();
  await file.write(JSON.stringify(payload, null, 2));
  try {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle });
  } finally {
    if (file.exists) file.delete();
  }
}
