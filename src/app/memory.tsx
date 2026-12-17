import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { BackButton, Body, Button, Card, Chips, Label, Screen, Title } from "@/components/ui";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/state/profile";
import { fonts, useColors } from "@/theme";

// « Ce dont mon partenaire se souvient » (RGPD) : l'apprenant lit les notes de mémoire
// que son partenaire a écrites à la fin des séances (droit d'accès), les efface une à une
// ou toutes (droit d'effacement), et peut couper la mémoire (droit d'opposition : la
// fonction `conversation` ne relit ni n'écrit plus aucune note).
//
// Effacer une note la vide (`memo = ''`) plutôt que de supprimer la séance : le bilan et le
// forfait du mois restent justes. Une note vide n'est plus jamais relue.

type Note = { id: string; startedAt: string; memo: string };

// Notes de l'apprenant, de la plus récente à la plus ancienne ; `null` si la lecture
// échoue. La Row Level Security ne renvoie que ses propres séances.
async function fetchNotes(): Promise<Note[] | null> {
  const { data, error } = await supabase
    .from("sessions")
    .select("id, started_at, memo")
    .eq("mode", "conversation")
    .not("memo", "is", null)
    .neq("memo", "")
    .order("started_at", { ascending: false });
  if (error) return null;
  return ((data ?? []) as { id: string; started_at: string; memo: string }[]).map((r) => ({
    id: r.id,
    startedAt: r.started_at,
    memo: r.memo,
  }));
}

export default function MemoryScreen() {
  const c = useColors();
  const { t, language } = useI18n();
  const { profile, update } = useProfile();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    void fetchNotes().then((list) => {
      if (!alive) return;
      if (list) setNotes(list);
      else setError(t.memory.loadFailed);
    });
    return () => {
      alive = false;
    };
  }, [t]);

  const erase = async (ids: string[]) => {
    const { error: deleteError } = await supabase.from("sessions").update({ memo: "" }).in("id", ids);
    if (deleteError) {
      setError(t.memory.deleteFailed);
      return;
    }
    setNotes((list) => (list ?? []).filter((n) => !ids.includes(n.id)));
  };

  const eraseAll = () =>
    Alert.alert(t.memory.deleteAllTitle, t.memory.deleteAllBody, [
      { text: t.common.cancel, style: "cancel" },
      { text: t.memory.deleteAll, style: "destructive", onPress: () => void erase((notes ?? []).map((n) => n.id)) },
    ]);

  const date = new Intl.DateTimeFormat(language, { day: "numeric", month: "long", year: "numeric" });

  return (
    <Screen>
      <View style={styles.top}>
        <BackButton />
      </View>
      <Title>{t.memory.title}</Title>
      <Body muted>{t.memory.intro}</Body>

      <Label>{t.memory.toggleLabel}</Label>
      <Chips
        options={[
          { value: "on", label: t.memory.on },
          { value: "off", label: t.memory.off },
        ]}
        value={profile.memoryEnabled ? "on" : "off"}
        onChange={(v) => update({ memoryEnabled: v === "on" })}
      />
      {profile.memoryEnabled ? null : <Body muted>{t.memory.offExplained}</Body>}

      <Label>{t.memory.notes}</Label>
      {error ? <Body>{error}</Body> : null}
      {notes && notes.length === 0 ? <Body muted>{t.memory.empty}</Body> : null}
      {(notes ?? []).map((n) => (
        <Card key={n.id} style={styles.note}>
          <View style={styles.noteHead}>
            <Text style={[styles.noteDate, { color: c.textMuted }]}>{date.format(new Date(n.startedAt))}</Text>
            <Pressable onPress={() => void erase([n.id])} accessibilityRole="button" hitSlop={8}>
              <Text style={[styles.noteDelete, { color: c.danger }]}>{t.memory.delete}</Text>
            </Pressable>
          </View>
          <Text style={[styles.noteText, { color: c.text }]}>{n.memo}</Text>
        </Card>
      ))}
      {notes && notes.length > 0 ? <Button title={t.memory.deleteAll} variant="danger" onPress={eraseAll} /> : null}
      <View style={styles.bottom} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { paddingTop: 8 },
  note: { gap: 6, paddingVertical: 14 },
  noteHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  noteDate: { fontFamily: fonts.medium, fontSize: 13 },
  noteDelete: { fontFamily: fonts.semibold, fontSize: 14 },
  noteText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bottom: { height: 24 },
});
