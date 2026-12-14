import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { SymbolView } from "expo-symbols";
import { Pressable, type StyleProp, StyleSheet, Text, type TextStyle, useWindowDimensions, View } from "react-native";

import { Body, Card, IconButton, Screen, Title } from "@/components/ui";
import { partners } from "@/data/partners";
import { useI18n } from "@/i18n";
import { currentSessionMinutesLeft, fetchQuota, monthMinutesLeft, type Quota } from "@/lib/quota";
import { useProfile } from "@/state/profile";
import { fonts, useColors } from "@/theme";

// E4 — Accueil : Converser (actif) et Apprendre (bientôt).
export default function HomeScreen() {
  const c = useColors();
  const { t, language } = useI18n();
  const { profile } = useProfile();
  const partner = partners.find((p) => p.id === profile.partnerId) ?? partners[0];
  // Forfait du mois, relu à chaque retour sur l'accueil (après une séance, il a bougé).
  const [quota, setQuota] = useState<Quota | null>(null);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void fetchQuota().then((q) => {
        if (alive) setQuota(q);
      });
      return () => {
        alive = false;
      };
    }, []),
  );
  const sessionLeft = quota ? currentSessionMinutesLeft(quota) : 0;
  const monthLeftMin = quota ? monthMinutesLeft(quota) : 0;
  const monthLeft = t.home.duration(Math.floor(monthLeftMin / 60), monthLeftMin % 60);
  const monthTotalMin = quota ? Math.floor(quota.limitSeconds / 60) : 0;
  const monthTotal = t.home.duration(Math.floor(monthTotalMin / 60), monthTotalMin % 60);
  const renewal = quota
    ? new Intl.DateTimeFormat(language, { day: "numeric", month: "short" }).format(quota.periodEnd)
    : "";
  // Titre le plus grand possible sans être coupé : 30 sur iPad, un peu moins sur un téléphone étroit.
  const { width } = useWindowDimensions();
  const cardInner = (Math.min(width, 560) - 40 - 12) / 2 - 32;
  const titleSize = Math.max(22, Math.min(30, Math.floor(cardInner / 5.6)));

  return (
    <Screen fill>
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Title>{t.home.greeting}</Title>
          <Body muted>{t.home.subtitle}</Body>
        </View>
        <IconButton
          name={{ ios: "gearshape", android: "settings", web: "settings" }}
          label={t.home.settings}
          onPress={() => router.push("/settings")}
        />
      </View>

      <View style={styles.middle}>
        <View style={styles.cards}>
          <Pressable
            onPress={() => router.push("/conversation")}
            accessibilityRole="button"
            accessibilityLabel={t.home.converseWith(partner.name)}
            style={({ pressed }) => [styles.card, { backgroundColor: c.primary }, pressed && { opacity: 0.85 }]}
          >
            <View style={styles.cardTop}>
              <View style={[styles.portrait, { borderColor: c.onPrimary }]}>
                <Image source={partner.image} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" />
              </View>
            </View>
            <Text style={[styles.cardTitle, { color: c.onPrimary, fontSize: titleSize, lineHeight: titleSize + 6 }]} numberOfLines={1} adjustsFontSizeToFit>
              {t.home.converse}
            </Text>
            <Text style={[styles.cardSubtitle, { color: c.onPrimary }]}>{t.home.converseWith(partner.name)}</Text>
            <Text style={[styles.cardText, { color: c.onPrimary }]}>{t.home.converseDesc}</Text>
            <View style={styles.spacer} />
            <View style={[styles.go, { backgroundColor: c.onPrimary }]}>
              <SymbolView name={{ ios: "mic.fill", android: "mic", web: "mic" }} size={18} tintColor={c.primary} />
              <Text style={[styles.goText, { color: c.primary }]}>{t.home.start}</Text>
            </View>
          </Pressable>

          <View
            style={[styles.card, styles.learn, { backgroundColor: c.surface, borderColor: c.border }]}
            accessibilityState={{ disabled: true }}
          >
            <View style={styles.cardTop}>
              <Text style={[styles.soon, { backgroundColor: c.field, color: c.textMuted }]}>{t.common.soon}</Text>
            </View>
            <Text style={[styles.cardTitle, { color: c.text, fontSize: titleSize, lineHeight: titleSize + 6 }]} numberOfLines={1} adjustsFontSizeToFit>
              {t.home.learn}
            </Text>
            <Text style={[styles.cardSubtitle, { color: c.text }]}>{t.home.learnSubtitle}</Text>
            <Text style={[styles.cardText, { color: c.textMuted }]}>{t.home.learnDesc}</Text>
          </View>
        </View>

        <Card style={styles.quotaCard}>
          {quota ? (
            <>
              <View style={styles.row}>
                <Text style={[styles.progressTitle, { color: c.text }]}>{t.home.currentSession}</Text>
                <Text style={[styles.cardValue, { color: c.textMuted }]}>{t.home.sessionMinutesLeft(sessionLeft)}</Text>
              </View>
              <View style={[styles.track, { backgroundColor: c.field }]}>
                <View style={[styles.bar, { backgroundColor: c.primary, width: `${(sessionLeft / 30) * 100}%` }]} />
              </View>
              <Text style={[styles.small, { color: c.textMuted }]}>{t.home.monthSummary(monthLeft, monthTotal, renewal)}</Text>
            </>
          ) : null}
          <BoldText
            text={t.home.levelAndAccent(profile.level ?? t.home.levelUnset, t.accents[partner.accent])}
            style={[styles.small, { color: c.textMuted }]}
            boldStyle={{ fontFamily: fonts.semibold, color: c.text }}
          />
        </Card>
      </View>
    </Screen>
  );
}

// Affiche en gras les passages entre ** d'un texte traduit : chaque langue garde son
// propre ordre des mots (« Niveau B1 · accent britannique », « Level B1 · British accent »).
function BoldText({ text, style, boldStyle }: { text: string; style: StyleProp<TextStyle>; boldStyle: TextStyle }) {
  return (
    <Text style={style}>
      {text.split("**").map((part, i) => (i % 2 === 1 ? <Text key={i} style={boldStyle}>{part}</Text> : part))}
    </Text>
  );
}

const styles = StyleSheet.create({
  quotaCard: { gap: 8, paddingVertical: 14 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 16 },
  // Les cartes et la progression se centrent dans l'espace sous le « Bonjour ! ».
  middle: { flexGrow: 1, justifyContent: "center", gap: 16 },
  cards: { flexDirection: "row", gap: 12 },
  card: { flex: 1, borderRadius: 24, padding: 16, gap: 6, overflow: "hidden" },
  cardTop: { height: 76, alignItems: "flex-start", justifyContent: "flex-start", marginBottom: 6 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 30, lineHeight: 36 },
  cardSubtitle: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 21 },
  cardText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, opacity: 0.9 },
  spacer: { flex: 1, minHeight: 8 },
  go: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 22,
  },
  goText: { fontFamily: fonts.semibold, fontSize: 16 },
  portrait: { width: 76, height: 76, borderRadius: 38, overflow: "hidden", borderWidth: 3 },
  learn: { borderWidth: 1, opacity: 0.75 },
  soon: { fontFamily: fonts.medium, fontSize: 13, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, overflow: "hidden" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  progressTitle: { fontFamily: fonts.semibold, fontSize: 15 },
  cardValue: { fontFamily: fonts.regular, fontSize: 14, fontVariant: ["tabular-nums"] },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4 },
});
