# New Language

Application mobile pour pratiquer l'anglais à l'oral avec une IA qui prend l'initiative,
relance et corrige en douceur.

Le document de référence est le cahier des charges :
https://claude.ai/artifact/9xJQNBdQTj44qMyuFnav5Y

Les décisions prises, les questions en attente et la feuille de route sont dans
[`DECISIONS.md`](DECISIONS.md) — **à lire en premier au début de chaque séance.**

**État actuel : étape 5a terminée et testée** (1er décembre 2026). Le test de niveau et la
pratique de tous les jours fonctionnent à l'oral comme à l'écrit : un micro enregistre,
`supabase/functions/transcribe` transcrit via OpenAI, puis le texte part vers Claude
(`supabase/functions/conversation`), comme à l'étape 4a. Leo / Marcus répondent avec
les voix de l'iPad (`expo-speech`). La conversation quotidienne tourne sur Claude Haiku 5.5
(20 fois moins cher que Sonnet) et le bilan de fin de séance (sujets abordés, mots à
retenir) est désormais un vrai résumé généré par Claude, plus une maquette.
Les sources du logo sont dans `design/logo/`.

L'ancien squelette de septembre 2026 reste disponible sur la branche
`claude/mobile-app-github-project-fj79b2`.

## Ouvrir l'app sur l'iPad

L'app est publiée avec EAS Update sur le projet Expo
[`@prodigexcellences-team/english-conversation-app`](https://expo.dev/accounts/prodigexcellences-team/projects/english-conversation-app),
branche de mise à jour `refonte`. Avec Expo Go installé, ouvrir ce lien sur l'iPad :

```
exp://u.expo.dev/ea881a42-d033-4081-b16f-9bd946d08525?channel-name=refonte
```

Le même lien en QR code, à scanner avec l'appareil photo d'un iPhone ou d'un iPad :
`docs/qr-expo-go.png`. La publication ne vise que iOS (`--platform ios`) : sur Android,
il faudrait republier avec `--platform all`.

Après chaque changement, republier :

```bash
npx eas-cli@latest update --branch refonte --platform ios --environment preview --message "…"
```

`runtimeVersion` utilise la politique `sdkVersion` (`exposdk:58.0.0`) : c'est la seule
qu'Expo Go accepte. À changer le jour où l'app passera à un build EAS.

## Lancer l'app en local

```bash
npm install
npx expo start
```

Puis ouvrir l'app dans Expo Go sur l'iPad (QR code ou lien affiché par la commande).

## Vérifications avant chaque enregistrement

```bash
npx tsc --noEmit   # types
npx expo lint      # style du code
npx expo-doctor    # compatibilité des dépendances
```
