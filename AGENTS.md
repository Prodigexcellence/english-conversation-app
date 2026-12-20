This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Product context — read `DECISIONS.md` first

`DECISIONS.md` holds the decisions already taken, the open questions and the roadmap. Read
it before answering or coding, and update it whenever a decision is made.

**This app is built for users worldwide, not only French speakers.** Assume every answer,
design and piece of code must hold for a user anywhere on Earth, on any device locale. In
particular: no user-facing string hardcoded in one language; the user's native language
(`profiles.native_language`) decides both the interface language and the language the AI
explains mistakes in; never assume a device has a given TTS voice installed; data-protection
duties span several jurisdictions (GDPR, CCPA and others); and daily usage caps need one
explicit time zone. The person this project is built with writes in French — answer them in
French — but the product itself is multilingual.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
- **Users' private data**: never read the content of conversations (`messages`), memory notes (`sessions.memo`) or session summaries in the database unless the person explicitly asks for that specific check. Otherwise work from counts, durations and technical logs only. Never copy such content into commits, docs or chat beyond what the check requires. (GDPR, `DECISIONS.md` point 9.)
- **Quality bar: excellent, not just working.** The person wants an app that feels polished and premium on every screen: typography, spacing, alignment, animations, wording and error messages. Before shipping any screen, check it against that bar, fix what looks average, and propose improvements when something could be better.
