# Décisions et feuille de route

Mémoire du projet. À lire en premier au début de chaque séance, et à mettre à jour dès
qu'une décision est prise. Le but : ne jamais reposer deux fois la même question.

Le cahier des charges reste le document de référence :
https://claude.ai/artifact/9xJQNBdQTj44qMyuFnav5Y

---

## 0. Principe fondateur

**L'app est faite pour des utilisateurs du monde entier**, pas seulement francophones.
Toute réponse, tout choix de conception et tout bout de code doit tenir pour quelqu'un
n'importe où sur Terre, sur un appareil configuré dans n'importe quelle langue.

Conséquences permanentes :

- **Aucun texte visible écrit en dur** dans une seule langue. L'interface doit être
  traduisible.
- **La langue maternelle de l'utilisateur** (`profiles.native_language`) décide à la fois de
  la langue de l'interface **et** de la langue dans laquelle l'IA explique les fautes.
- **Les fautes typiques dépendent de la langue maternelle** : un francophone et un
  japonophone ne se trompent pas sur les mêmes choses. La consigne donnée à l'IA doit en
  tenir compte.
- **Les messages d'erreur du serveur sont des codes**, jamais des phrases : c'est l'app
  qui les traduit (`ai_not_configured`, `daily_limit`, `refused`…).
- **Ne jamais supposer qu'une voix est installée** sur l'appareil : demander la liste des
  voix disponibles et prévoir un repli.
- **Protection des données dans plusieurs juridictions** : RGPD (UE), CCPA (Californie) et
  autres. Donc : aucun fournisseur qui s'entraîne sur les données des utilisateurs.
- **Règle absolue (2 déc. 2026) : le RGPD d'abord.** Avant de coder ou de lancer quoi que
  ce soit, vérifier que c'est conforme au RGPD (données collectées, base légale, durée de
  conservation, droits d'accès / correction / effacement / opposition, sous-traitants et
  transferts hors UE, données sensibles). Si ce n'est pas conforme, on le règle d'abord.
  Écarts connus à corriger : voir « Conformité RGPD » dans les questions en attente.
- **Les plafonds journaliers** doivent se référer à un fuseau horaire explicite, sinon
  « par jour » ne veut rien dire à l'échelle mondiale.
- **Forfait mensuel (décidé le 14 déc. 2026)** : **32 séances de 30 minutes, soit 16 h de
  conversation par mois**, renouvelé chaque mois à la **date anniversaire de l'inscription**
  (donc sans question de fuseau horaire). Une séance n'est **jamais coupée** à 30 minutes :
  une séance de 45 minutes consomme 1,5 séance. Forfait épuisé : plus de conversation
  jusqu'au renouvellement. Le test de niveau ne compte pas. Temps mesuré dans la base
  (`quota_status`, migration `forfait_mensuel`) : somme des écarts entre deux répliques,
  chacun plafonné à 3 minutes (une app laissée ouverte sans parler ne consomme presque
  rien). Vérifié par `conversation` (version 20) et `transcribe` (version 3) avant de
  répondre (code `monthly_limit`) ; l'accueil affiche les séances restantes et la date de
  renouvellement. Coût maximal par utilisateur : 16 h × ~46 centimes ≈ **7,40 $/mois**,
  à comparer au prix de l'abonnement (encore à fixer). Le plafond quotidien en jetons
  reste en place comme garde-fou contre les abus.
- **Les prix doivent pouvoir varier par pays** : 10 $/mois n'a pas le même poids en Inde,
  au Brésil ou en Suisse.

---

## 1. Décisions prises

### Technique

| Sujet | Décision | Depuis |
|---|---|---|
| Application | Expo / React Native, SDK 58, Expo Router | étape 1 |
| Test | iPad, dans Expo Go, via EAS Update (branche `refonte`) | étape 1 |
| Serveur | Supabase, projet `ryeluvtovfpujuzihywk` (eu-west-1) | étape 3 |
| Branches | travail sur une branche `claude/…`, référence `refonte`. **Ne jamais fusionner dans `refonte` sans accord explicite.** | étape 3 |
| Clés secrètes | uniquement dans les secrets Supabase. Jamais dans l'app, jamais dans la conversation. | étape 3 |
| Traductions | `src/i18n/`. `fr.ts` est la référence et exporte le type `Translations` ; toute autre langue doit le satisfaire, donc `npx tsc --noEmit` refuse une traduction incomplète. **Ajouter une langue = traduire une copie de `fr.ts` + deux lignes dans `languages.ts`.** Aucun écran à modifier. | étape 3b |
| Langue de l'interface | profil (`native_language`), sinon langue de l'appareil (`expo-localization`), sinon **anglais** — pas français : repli mondial. | étape 3b |

### Partenaires de conversation

| Partenaire | Accent |
|---|---|
| **Leo** | britannique (`uk`) |
| **Marcus** | américain (`us`) |

Défini dans `src/data/partners.ts`. L'accent détermine la voix et l'anglais de l'IA
(orthographe, vocabulaire).

### Comptes et e-mails

- La **confirmation d'e-mail est désactivée** pendant le développement : pas de service
  d'envoi d'e-mails pour l'instant. Une inscription donne directement une session.
- « Mot de passe oublié » n'est donc **pas testable** pour le moment.
- Avant la sortie de l'app, il faudra : acheter un **nom de domaine** (pas encore fait),
  brancher un **service d'envoi d'e-mails** (Resend, ou Brevo si l'on préfère le français),
  remplacer le lien de confirmation par un **code à 6 chiffres** (c'est ce que l'app attend),
  puis réactiver la confirmation.

### Intelligence artificielle

- **Conversation et estimation du niveau : Claude** (Anthropic), via `supabase/functions/conversation`
  — la seule pièce qui détient la clé. Jamais de mélange avec un autre fournisseur pour la
  conversation : Claude Haiku 5.5 et le moins cher des Gemini coûtent le même prix au
  centime près, donc un deuxième fournisseur n'économiserait rien et doublerait la
  maintenance, la facturation et les endroits où vivent les données des utilisateurs.
- **Comparaison Claude / OpenAI faite le 7 déc. 2026** (étape 5 du cahier des charges) :
  mêmes conversations fictives (A2, B1, C1, 8 échanges chacune), même consigne, Claude
  Haiku 5.5 contre `gpt-5-mini` et `gpt-4.1-mini`. **Choix confirmé : Claude Haiku 5.5.**
  - Délai médian par réplique : Claude 0,8 s ; `gpt-4.1-mini` 1,0 s ; `gpt-5-mini` 1,5 s
    (jusqu'à 3 s, et une réponse vide sur la conversation C1).
  - Qualité : Claude est le plus naturel et chaleureux, s'adapte le mieux au niveau et
    change de sujet avec des passerelles. `gpt-4.1-mini` pose souvent deux questions à la
    fois (15 répliques sur 27, contre 6 sur 45 pour Claude) et sonne plus « interview ».
  - Points faibles de Claude vus au passage : répliques parfois trop longues en C1 (jusqu'à
    52 mots) et une correction inutile en C1 ; tous les modèles répètent parfois une
    correction (déjà filtré côté serveur en production).
  - Coût : Claude Haiku 5.5 est le moins cher des trois (0,10 $ / 0,50 $ par million de
    jetons, prix vérifiés). Les prix OpenAI n'ont pas pu être vérifiés ici (site bloqué),
    mais d'après les prix connus, `gpt-5-mini` et `gpt-4.1-mini` coûteraient environ 2 fois plus.
  - Après le test, la permission « Chat completions » ajoutée à la clé OpenAI pour ce test
    n'est plus nécessaire : **retirée le 12 déc. 2026** (clé limitée au strict nécessaire).
- **Modèle** : `claude-sonnet-5-5` pour le test de niveau (il n'a lieu qu'une fois par
  utilisateur et doit être juste). Pour les conversations de tous les jours,
  `claude-haiku-5-5` (20 fois moins cher) — **basculé et testé le 1er déc. 2026**. Pour le
  bilan de fin de séance (sujets abordés, mots à retenir), `claude-haiku-5-5` aussi : ce
  n'est qu'un résumé de ce qui s'est déjà dit, une tâche d'extraction, pas de jugement.
  **Piège vérifié : une version plus ancienne coûte plus cher, pas moins** (Opus 5 et
  Opus 4.8 sont à 5 $/25 $, Opus 5.5, plus récent et meilleur, à 4 $/20 $). Baisser le
  coût = changer de **gamme** (Opus → Sonnet → Haiku), jamais reculer dans le temps.
  **Haiku moins fiable sur une consigne fine** : vérifié en testant, Haiku répète parfois
  une correction déjà donnée plus tôt dans la même conversation, même avec une consigne
  très explicite l'interdisant (répété deux fois malgré un renforcement du texte). La
  consigne seule ne suffisait pas ; corrigé en déplaçant la vérification côté code,
  déterministe : `supabase/functions/conversation` garde la liste des corrections déjà
  données pour une session (`sessions.corrections`) et écarte toute nouvelle correction
  dont le texte « said » ou « better » recoupe une correction déjà donnée (comparaison par
  inclusion de sous-chaîne, pas d'égalité stricte — Haiku reformule parfois légèrement la
  même faute d'une fois à l'autre).
- **Le niveau est écrit par le serveur**, jamais par l'app : à la fin du test, l'app ne
  fait qu'afficher ce que le serveur a déjà enregistré dans `profiles.level`.
- **Test de niveau : à l'écrit d'abord (fait), à l'oral ensuite (étape 4b).** Décision du
  24 nov. 2026 : le micro demande un compte OpenAI de plus ; mieux valait d'abord valider
  que Claude juge bien, sur le même écran, avant d'ajouter une pièce.
- **Voix** : **les voix de l'iPad**, via `expo-speech` (inclus dans Expo Go, donc gratuit et
  sans version de développement). Vérifié dans la doc du SDK 58 : le module accepte un code
  de langue (`en-GB` pour Leo, `en-US` pour Marcus), un choix de voix parmi celles de
  l'appareil, et une vitesse — ce qui fait enfin marcher le réglage « Vitesse de la voix ».
  **ElevenLabs est écarté** : trois fois plus cher qu'OpenAI, et jamais indispensable. À
  reconsidérer seulement comme avantage pour abonnés payants. Le code garde malgré tout la
  voix **interchangeable** (iPad / OpenAI / ElevenLabs), pour décider à l'écoute.
- **Voix naturelles OpenAI** (2 déc. 2026, étape 6) : le partenaire parle avec une voix
  OpenAI (`gpt-4o-mini-tts`), produite par la fonction serveur `speak`, avec une voix et
  une consigne d'accent par partenaire (Leo britannique, Marcus américain, tous deux avec
  la voix `cedar` — choisie à l'écoute le 5 déc. 2026 ; Marcus était d'abord en `onyx`).
  Le rythme suit aussi le niveau : plus lent et posé en A1-A2, naturel en C1-C2. La fonction ne
  lit que la dernière réplique du partenaire, relue en base : impossible de s'en servir
  pour faire lire un autre texte. Si elle échoue, l'app retombe sur la voix de l'iPad.
  RGPD : seul le texte des répliques part chez OpenAI (déjà sous-traitant pour la
  transcription) ; le son n'est gardé nulle part, et effacé du téléphone après lecture.
  Coût estimé : ~23 centimes par heure de conversation (le poste le plus cher).
  **Mis à jour le 12 déc. 2026** (nouveaux moteurs voix et transcription ; prix relevés sur
  des sites qui citent la grille d'OpenAI, à confirmer sur la facture) : voix ~1,5 → ~2,5
  centimes par minute lue, transcription 0,3 → 0,45 centime par minute. Pour une heure de
  conversation (~15 min de voix du partenaire, ~15 min de parole de l'apprenant) : ~29 →
  **~46 centimes** au total, dont ~38 pour la voix ; soit ~4,60 $/mois pour 20 min/jour.
  Délai mesuré entre le texte et la voix : 1,6 à 2,1 s (5 déc. 2026), contre 2,4 à 3,9 s
  au départ — la fonction faisait une vérification d'identité en double et trois lectures
  en base l'une après l'autre. Jouer le son pendant qu'il arrive ne ferait gagner qu'environ
  0,4 s de plus : OpenAI envoie le MP3 presque d'un bloc.
- **Moteur de la voix : passé sur l'API Realtime d'OpenAI** (11 déc. 2026, `speak`
  version 6). OpenAI arrête `gpt-4o-mini-tts` — et toute son API de synthèse vocale
  classique — le **6 janvier 2027**, et recommande `gpt-realtime-2.1-mini` à la place. Ce
  modèle ne sert qu'à **lire** : Claude reste le partenaire qui écrit les répliques.
  Écarté : faire toute la conversation sur l'API Realtime (parole → parole sans Claude) —
  plus réactif, mais moins fidèle à la consigne validée à l'étape 5, plus cher, et il
  imposerait de refaire l'app. Seul l'appel à OpenAI a changé dans `speak` : même voix
  `cedar`, mêmes accents, même débit par niveau, même plafond, et le son brut (PCM 24 kHz)
  est réencodé en MP3 au fil de l'eau, donc l'app n'a rien eu à modifier. Le modèle Realtime
  étant conversationnel, une consigne lui interdit de répondre à la réplique au lieu de la
  lire. Les voix `fable`, `nova` et `onyx` n'existent pas dans Realtime et ne sont plus
  acceptées par le paramètre de comparaison `voice` (l'app ne s'en servait pas).
  **Validé à l'écoute sur l'iPad le 11 déc. 2026** : mêmes voix, répliques lues mot pour
  mot ; journaux : 13 lectures par la version 6, aucune erreur. Ancienne version gardée
  dans `archive/speak-v5-gpt-4o-mini-tts.ts` pour revenir en arrière si besoin.
- **Délai d'un échange vocal, mesuré le 12 déc. 2026** (journaux Supabase, temps passé
  dans chaque fonction, médiane / 9 sur 10 sous) : transcription 0,8 s / 1,2 s
  (`gpt-4o-mini-transcribe`, 19 appels) puis 1,1 s / 2,3 s (`gpt-transcribe`, 5 appels) ;
  réponse de Claude 2,5 s / 3,3 s (37 appels) ; voix 0,9 s / 1,3 s (ancien moteur, 10
  appels) puis 1,6 s / 2,5 s (Realtime, 20 appels). **Total côté serveur : ~4,2 s avant,
  ~5,2 s maintenant**, sans compter le réseau ni le téléchargement complet du son par
  l'app avant lecture (avec Realtime, le son arrive au fil de l'eau : l'app attend donc
  plus que les 1,6 s mesurés). Le cahier des charges vise ≤ 3 s (étape 6) : pas atteint,
  ni avant ni après le changement de moteur.
  **Décision (12 déc. 2026) : délai d'environ 5 s accepté pour l'instant**, l'objectif de
  3 s est reporté. Raisons : jouer la voix pendant qu'elle arrive échoue dans Expo Go (voir
  les leçons) ; le vrai gain viendrait de faire parler le partenaire avant que Claude ait
  fini d'écrire, un chantier lourd à reprendre plus tard (avec une version installable).
- **Transcription** (voix → texte) : **OpenAI**, à l'étape 4b. Expo n'a **aucun** module de
  reconnaissance vocale en SDK 58, il faut donc un service en ligne. OpenAI (~1,5 centime
  les 10 min) et ElevenLabs Scribe (~1,7 centime) coûtent pareil ; OpenAI est retenu car
  c'est un simple compte à l'usage et sa documentation est accessible depuis l'environnement
  de travail, contrairement à elevenlabs.io qui y est bloqué.
  La reconnaissance intégrée à iOS est écartée : elle exige une version de développement
  **et** elle corrige la grammaire toute seule, ce qui masquerait les fautes à corriger.
- **Mémoire entre les séances** (2 déc. 2026) : à la fin de chaque séance, Haiku écrit une
  note de quelques phrases, en anglais, pour le partenaire (ce que l'apprenant a raconté,
  les sujets abordés, les questions déjà posées). Elle est produite par le même appel que le
  bilan (sujets + mots), donc sans coût supplémentaire notable. Les 5 dernières notes sont
  ajoutées aux consignes de chaque nouvelle conversation, avec la consigne de s'en servir
  comme un ami (prendre des nouvelles) sans reposer les mêmes questions. Une séance quittée
  sans « Terminer » est rattrapée : l'app demande la note en quittant, et sinon le serveur
  l'écrit à l'ouverture de la séance suivante. Les notes disparaissent avec le compte. Pas
  de mémoire pendant le test de niveau. **Pas encore conforme au RGPD** : l'apprenant ne
  peut ni voir, ni corriger, ni effacer ces notes, ni couper la mémoire (voir « Conformité
  RGPD » dans les questions en attente).
- La clé de l'IA ne vit que dans les secrets Supabase ; l'app ne parle qu'à une fonction
  serveur Supabase, jamais directement à Anthropic.
- **Les « paliers » Anthropic (ex. 500 $) sont des limites de DÉBIT (requêtes/minute),
  pas un plafond de dépense.** On monte de palier automatiquement en payant ses factures,
  sans démarche à faire. À ne reconsidérer qu'avec un trafic vraiment important — le
  plafond quotidien par utilisateur dans `supabase/functions/conversation` protège déjà
  contre qu'un seul compte sature la limite.

---

## 2. Questions en attente

- [x] ~~Compte Claude + clé~~ — fait, `ANTHROPIC_API_KEY` posée (5 $ de crédit).
- [x] ~~Confirmation d'e-mail désactivée dans Supabase~~ — **vérifié le 24 nov. 2026** :
      une inscription renvoie directement une session, donc aucun code n'est demandé.
- [x] ~~Compte OpenAI à l'usage~~ — fait, `OPENAI_API_KEY` posée avec la permission
      **restreinte** à l'audio (« Voices » dans son écran de permissions ; tout le reste
      décoché). Si une requête manquait un jour une permission, le message d'OpenAI le dit
      explicitement : ça se corrige en modifiant la clé existante, pas en la refaisant.
- [ ] **Conformité RGPD** — bilan du 2 déc. 2026. Déjà en ordre : base hébergée dans l'UE
      (Supabase `eu-west-1`, Irlande) ; clés et accès protégés (RLS, clés côté serveur) ;
      tout est effacé avec le compte ; la voix enregistrée est jetée après transcription.
      À régler avant d'ouvrir l'app à de vrais utilisateurs :
      1. ~~Mémoire : écran « Ce dont mon partenaire se souvient » (voir, effacer chaque note,
         couper la mémoire) — droits d'accès, de rectification, d'effacement, d'opposition.~~
         **Fait le 17 déc. 2026** : Réglages → Confidentialité → écran `memory.tsx` (notes
         datées, « Effacer », « Tout effacer », interrupteur). Mémoire coupée
         (`profiles.memory_enabled`, migration `controle_memoire`) : `conversation` v22 ne
         relit aucune note et n'en écrit plus. Même version : si l'apprenant demande « tu te
         souviens ? » et que le partenaire n'a pas la note, il ne dit plus « je n'ai pas
         accès à nos conversations » mais demande gentiment qu'on le lui rappelle.
      2. ~~Données sensibles (santé, religion, opinions, orientation…) : interdire à la note
         de mémoire de les retenir.~~ **Fait le 17 déc. 2026** (`conversation` version 21) :
         consigne ajoutée à la note de mémoire. Vérifié en base le 17 déc. : l'apprenant a
         dit « I'm Christian », la note de la séance n'en garde aucune trace. Les notes déjà écrites avant restent en base
         (seules les 5 dernières servent) ; l'écran « mémoire » (point 1) permettra de les effacer.
      3. ~~Durées de conservation.~~ **Fait le 17 déc. 2026** (décisions de la personne) :
         le texte des conversations (`messages`) est effacé au bout de **90 jours** par une
         tâche planifiée chaque nuit (pg_cron `effacer-conversations-90-jours`, 3 h 17 UTC,
         migration `conservation_90_jours`). Bilans, corrections et notes de mémoire restent
         jusqu'à ce que la personne les efface ou supprime son compte. Comptes inactifs :
         **jamais** supprimés automatiquement. Indiqué dans les Réglages ; à reprendre dans
         la politique de confidentialité.
      4. ~~Export de ses données (droit à la portabilité).~~ **Fait le 17 déc. 2026** :
         Réglages → Confidentialité → « Exporter mes données » : un fichier JSON (compte,
         profil, séances avec bilans et notes, messages, consommation) partagé par la feuille
         de partage du téléphone (`src/lib/exportData.ts`, `expo-sharing`).
      - **Prénom et nom** demandés à l'inscription (décision du 17 déc. 2026), obligatoires,
        modifiables dans Réglages → Compte. Colonnes `profiles.first_name` / `last_name`
        (migration `nom_prenom`), recopiées depuis les métadonnées d'inscription par
        `handle_new_user`. Jamais envoyés à Claude ni à OpenAI. Inclus dans l'export, effacés
        avec le compte. À citer dans la politique de confidentialité.
      5. Politique de confidentialité + information claire à l'inscription (quelles données,
         pourquoi, combien de temps, chez qui : Supabase, Anthropic, OpenAI).
      6. Accords de sous-traitance (DPA) avec Anthropic, OpenAI et Supabase, et transferts
         vers les États-Unis (Anthropic, OpenAI) couverts par ces accords.
         **Anthropic : couvert (vérifié le 20 déc. 2026).** Le DPA est intégré par référence aux
         conditions commerciales de l'API, sans signature séparée
         (anthropic.com/legal/data-processing-addendum), avec les clauses contractuelles types
         de l'UE (modules 2 et 3) ; contractant pour un client européen : Anthropic Ireland.
         Console : conservation 30 jours (rétention zéro sur demande commerciale, non retenue),
         routage d'inférence « mondial » gardé (seuls « mondial » et « États-Unis » existent,
         pas d'Europe ; « États-Unis » coûte 10 % de plus sans gain RGPD), stockage aux
         États-Unis. **OpenAI : a priori couvert (20 déc. 2026, d'après les résultats de recherche ;
         le site d'OpenAI n'est pas joignable depuis l'environnement de Claude Code).** Le DPA
         est intégré à l'OpenAI Services Agreement ; contractant pour un client de l'EEE :
         OpenAI Ireland Ltd ; transferts hors UE sur la base des clauses contractuelles types.
         À faire par la personne : copie PDF datée de la page, et vérifier dans la console
         OpenAI que le partage des données pour l'entraînement est désactivé. **Politique de confidentialité : brouillon rédigé le 22 déc. 2026** (Claude Doc « New Language – Politique de confidentialité (brouillon) », https://claude.ai/artifact/6ikuENaBTkYM3QyjGHoaii), en français ; passages [À compléter] (identité de l'éditeur, e-mail de contact) et [À valider] (bases légales de la mémoire et de la preuve d'âge, données sensibles, Data Privacy Framework, Expo comme prestataire) à trancher avec le juriste. Questions pour le juriste et l'expert : https://claude.ai/artifact/TNcfc5CXWVPW5YK4s7obHJ. **Analyse d'impact (AIPD) : brouillon rédigé le 22 déc. 2026** (https://claude.ai/artifact/UgHSPpjLcsjZD2HnbZm6Mr), plan de la méthode CNIL. Conclusion : risques limités, sauf accès illégitime et disparition des données, importants tant que la séparation test/réel, la double authentification et les sauvegardes restaurables (Supabase payant) ne sont pas faites — prévues avant la bêta. Relecture juridique à prévoir. Budget du lancement : https://claude.ai/artifact/PsckkoSgFftbPmrjRbZHGk (≈ 1 200 € minimum, ≈ 5 200 € confortable ; ≈ 60 € par mois de frais fixes en micro-entreprise).

**CGU : brouillon rédigé le 22 déc. 2026** (https://claude.ai/artifact/U1UccwVaHtADdQgHGmcT1n) : 18 ans, compte personnel, forfait 32 × 30 min décrit (décompte à la minute, pauses plafonnées à 3 min, test de niveau hors forfait, pas de report), limites de l'IA, règles d'utilisation, contenus, suspension, médiateur de la consommation à désigner ; CGV à rédiger au lancement du paiement. Restent pour les deux textes : traduction anglaise et autres langues, liens à l'inscription et dans les Réglages.

**Anthropic, DPA relu en détail le 20 déc. 2026 (version du 24 févr. 2025)** : intégré automatiquement, CCT réputées signées (I.1), droit et tribunaux irlandais, fuite notifiée « en tout état de cause sous 48 h » (G.1), 15 jours pour s'opposer à un nouveau sous-traitant (C.3). Points à faire vérifier par un juriste : (1) l'annexe 1 B.3 déclare « catégories particulières de données : aucune », alors que des utilisateurs peuvent en dire spontanément ; (2) l'exception de conservation « pour lutter contre les usages nuisibles » (H.1.b iii) permet de garder plus de 30 jours un contenu signalé ; (3) le DPA ne mentionne pas lui-même l'interdiction d'entraîner les modèles (elle est dans les conditions commerciales) ; (4) une analyse d'impact (AIPD) et une évaluation des transferts (TIA) sont probablement à faire de notre côté (IA + conversations à grande échelle + données sensibles possibles).

**OpenAI, DPA relu en détail le 20 déc. 2026 (version v.010126)** : intégré au Services Agreement, OpenAI Ireland Ltd pour l'EEE, finalité limitée à la fourniture du service (1.2), 30 jours pour s'opposer à un nouveau sous-traitant (2.9 : s'abonner aux e-mails sur platform.openai.com/subprocessors), données sensibles prévues « seulement si l'utilisateur les inclut de façon inattendue » (annexe 1.5). Les réglages de la console valent instructions contractuelles (2.1) : garder la capture du partage désactivé. Points faibles : fuite notifiée « sans retard injustifié » sans délai chiffré (2.7) ; suppression en fin de contrat sans délai fixé (2.11) ; demandes des autorités seulement signalées « si la loi le permet » (2.2). Signature facultative possible via le lien « Execute Data Processing Agreement ».

**Supabase : couvert** (DPA lu le 20 déc. 2026) : il fait partie des conditions d'utilisation, et l'acceptation du contrat vaut signature des clauses types de l'UE (§12.2) ; droit et tribunaux irlandais. Rien à signer ; garder un PDF daté. À faire : s'abonner aux notifications de changement de sous-traitants (page « subprocessor list » de Supabase : 5 jours pour s'opposer, §6.3). Points à reprendre dans la politique de confidentialité : base et sauvegardes en Irlande mais journaux, métadonnées et assistance possiblement hors UE (§6.1) ; journaux système gardés jusqu'à 365 jours après suppression (§11.2). Point juridique à faire vérifier : le DPA (§4 d) demande au client le consentement explicite pour les données sensibles, or des utilisateurs peuvent en mentionner spontanément dans leurs conversations (la mémoire, elle, ne les garde pas). Notification d'incident par Supabase « si possible sous 48 h », alors que le RGPD donne 72 h pour prévenir la CNIL : garder l'adresse e-mail du compte Supabase surveillée.
      7. ~~Âge minimum.~~ **Fait le 17 déc. 2026** : **18 ans** (décision de la personne :
         pas d'accord parental à gérer, aucun pays concerné). Case « J'ai 18 ans ou plus »
         obligatoire à l'inscription ; la date de la déclaration est gardée dans le compte
         (`adult_confirmed_at`, métadonnées Supabase Auth). À reprendre dans la politique de
         confidentialité et sur la fiche App Store (classement d'âge).
      8. ~~Voix naturelles : dire clairement à l'utilisateur que la voix du partenaire est
         générée par une IA (exigé par les conditions d'utilisation d'OpenAI).~~ **Fait le
         17 déc. 2026** : mention dans les Réglages, sous le choix du partenaire (« Tes
         partenaires sont des IA : leurs réponses et leurs voix sont générées par
         intelligence artificielle »), traduite. Choix de la personne : pas dans l'écran de
         conversation. **20 déc. 2026** : ajoutée aussi à l'inscription, sous la case des
         18 ans (loi européenne sur l'IA, art. 50 : informer au plus tard à la première
         interaction ; les Réglages seuls ne suffisaient pas). À reprendre aussi dans la politique de confidentialité et sur la fiche
         de l'App Store.
      9. Accès humain aux conversations : aujourd'hui, le propriétaire du projet (tableau
         de bord Supabase) et Claude Code (connecteur Supabase avec droits administrateur)
         peuvent lire toutes les conversations. Avant le lancement : limiter cet accès au
         strict nécessaire (plus de connexion à la base de production avec des droits
         complets, sauf pour une maintenance précise), et le dire dans la politique de
         confidentialité (qui peut accéder aux conversations, et pourquoi).
         **Plan décidé le 17 déc. 2026**, en trois temps :
         a. **Dès maintenant** : règle écrite dans `AGENTS.md` — Claude ne lit jamais le
            contenu des conversations, des notes de mémoire ni des bilans sans une demande
            explicite de la personne, pour une vérification précise ; il s'en tient sinon aux
            chiffres (nombres, durées, journaux techniques).
         b. **Avant les premiers vrais utilisateurs** : deux projets Supabase. Un projet de
            **développement** avec des données de test, le seul auquel le connecteur Supabase
            de Claude reste branché ; un projet de **production** pour les vrais utilisateurs,
            débranché du connecteur. Les fonctions serveur et la base de production sont
            mises à jour par GitHub (déploiement automatique depuis la branche principale),
            plus par Claude directement.
         c. **Côté propriétaire** : double authentification sur les comptes Supabase, GitHub et
            Expo ; personne d'autre dans l'équipe Supabase de production.
      Un avis juridique reste conseillé avant la sortie publique.
- [ ] Nom de domaine (pour les e-mails, avant la sortie).
- [x] ~~Message de permission micro iOS~~ — **préparé le 12 déc. 2026** : texte dans
      `app.json` (plugin `expo-audio`, `microphonePermission`, en anglais par défaut) et
      traduit via `locales/en.json` et `locales/fr.json` (vérifié par un prebuild iOS : un
      `InfoPlist.strings` par langue). Pris en compte au premier vrai build EAS ; dans Expo
      Go, c'est toujours le message générique d'Expo Go qui s'affiche. Une nouvelle langue
      d'interface doit aussi recevoir son fichier dans `locales/`.

**Repli si l'on ne veut rien dépenser du tout** : Google Gemini a un niveau gratuit
permanent (limites de débit, pas de carte bancaire). Deux réserves : les données du niveau
gratuit pourraient servir à l'entraînement hors UE / Suisse / Royaume-Uni (à vérifier dans
leurs conditions avant de faire passer de vraies conversations), et le jugement du niveau
serait un peu moins fin. Un abonnement claude.ai ou ChatGPT **ne donne pas** accès à l'API.

---

## 3. Coûts, et comment dépenser le moins

### Prix de référence

Deux colonnes : l'estimation initiale (avant d'avoir écrit les consignes), et le calcul
refait le 27 nov. 2026 à partir des vraies consignes de `supabase/functions/conversation`
(~14 000 jetons envoyés, ~1 000 reçus, pour 10 minutes). **Le calcul est plus fiable, mais
reste un calcul : la vraie facture viendra de `usage_daily` une fois la clé Claude posée.**

| Poste | Estimation initiale | Calculé sur les vraies consignes |
|---|---|---|
| Claude Opus 5 / Opus 4.8 | — | 9,5 centimes (plus cher qu'Opus 5.5 : versions anciennes) |
| Claude Opus 5.5 | — | 7,6 centimes |
| Claude Sonnet 5.5 | ~15 à 25 centimes | **3,8 centimes** |
| Claude Haiku 5.5 | ~1 à 2 centimes | **0,2 centime** |
| Gemini 2.5 Flash-Lite (le moins cher de Gemini) | — | 0,2 centime — identique à Haiku 5.5 |
| Voix de l'iPad (`expo-speech`) | gratuit | **gratuit** |
| Voix OpenAI | ~7 centimes | (à recalculer à l'étape 4b) |
| Voix ElevenLabs | ~20 à 45 centimes | (à recalculer si reconsidéré) |
| Transcription (OpenAI, ou ElevenLabs Scribe) | ~1,5 à 2 centimes | (à recalculer à l'étape 4b) |

**Conclusion du recalcul : c'est la voix qui coûte, pas l'IA.** Avec les voix de l'iPad,
l'IA (Haiku 5.5) revient à grosso modo **0,2 centime les 10 minutes, soit ~11 centimes par
mois** pour un utilisateur qui pratique 20 min/jour. Les 10 à 20 $/mois évoqués au départ
venaient d'une estimation faite avant d'avoir le texte des consignes : à jeter, pas à
retenir comme chiffre de référence.

### Mesure réelle (27 nov. 2026, premier test avec une vraie clé)

Un test de niveau complet (8 échanges, jusqu'à l'estimation B2) a coûté **~2,5 centimes**
en vrai — cohérent avec le calcul ci-dessus. Deux leçons tirées de ce premier essai :

- **Un bug empêchait toute mise en cache** : le nombre de réponses déjà données était
  écrit dans le texte même des consignes, qui changeait donc à chaque tour — alors que
  Claude met en cache un PRÉFIXE identique octet pour octet. Corrigé en sortant cette
  seule ligne dynamique dans un second bloc système, non mis en cache, à la suite du
  premier. Depuis, la mise en cache s'active bien dès le deuxième appel
  (~1719 jetons/appel sur ce test).
- **Le premier appel ne profite jamais du cache** (il l'écrit, il ne le lit pas encore) :
  seule la DEUXIÈME réplique d'une conversation et les suivantes en bénéficient. Normal,
  pas un bug — juste à ne pas s'attendre à un cache dès le premier message.

### Les leviers, du meilleur au moins bon

Les trois premiers sont **gratuits et sans perte de qualité** :

1. **Le modèle.** Haiku 5.5 coûte **20 fois moins** que Sonnet 5.5. Réservé à Sonnet : le
   seul moment qui exige un vrai jugement, le test de niveau (une fois par utilisateur). Le
   bilan de fin de séance, lui, est passé à Haiku (simple extraction).
2. **La mise en cache.** Les consignes de l'IA sont identiques à chaque réplique : Claude
   les refacture **~10 fois moins cher** si on le programme. 80 à 90 % de l'entrée économisée.
3. **Des réponses courtes** (1 à 3 phrases). Réduit le coût de Claude *et* de la voix, et
   c'est meilleur pédagogiquement : l'apprenant doit parler plus que la machine.

Puis, avec de petits compromis :

4. **Les voix de l'iPad** plutôt que premium : gratuit. Pour apprendre, la clarté compte
   plus que la beauté.
5. **Une mémoire bornée** : dernières répliques + résumé, au lieu de toute la conversation.
6. **Un plafond d'usage quotidien**, via la table `usage_daily`.

### Les deux configurations

| Configuration | 10 minutes | Un utilisateur assidu (20 min/jour) |
|---|---|---|
| Sans réfléchir (Sonnet + voix ElevenLabs) | ~40 à 70 centimes | **10 à 20 $/mois** — non viable |
| **Optimisée** (Haiku + cache + réponses courtes + voix iPad) | **~2 à 3 centimes** | **~1,50 €/mois** — viable |

Un abonnement du marché se vend autour de 10 $ par mois (Praktika). Seule la configuration
optimisée laisse une marge.

### Règle de méthode

**Mesurer, pas deviner.** Chaque conversation doit enregistrer sa consommation réelle dans
`usage_daily`. Le modèle et la voix doivent rester des réglages modifiables en une ligne,
pour comparer Haiku et Sonnet sur la *même* conversation et trancher à l'oreille.

---

## 4. Feuille de route

> **⚠️ BLOQUANT AVANT LE LANCEMENT : la mise en conformité RGPD** (les 9 points listés dans
> « Conformité RGPD », section 2). Décidé le 2 déc. 2026 : on la fait juste avant
> d'ouvrir l'app à de vrais utilisateurs, pas maintenant — mais rien ne sort sans elle.

| Étape | Contenu | État |
|---|---|---|
| 1 | Squelette de l'app | terminée |
| 2 | Maquette cliquable des 7 écrans, logo, avatars | terminée |
| 3 | Comptes, base Supabase (4 tables + RLS), profil qui survit au redémarrage | **terminée** (21 nov. 2026) |
| 3b | Interface traduisible (i18n) : 266 textes extraits, français + anglais, `native_language` lue et écrite, choix de la langue dans les Réglages | **terminée** (24 nov. 2026) |
| 4a | Vrai test de niveau avec Claude : réponses écrites, partenaire qui parle à voix haute (iPad) | **terminée, testée et validée sur l'iPad** (27 nov. 2026) |
| 4b | Micro : réponses à l'oral (le même écran, pour le test comme pour la pratique), transcription OpenAI (`gpt-4o-mini-transcribe`) | **terminée, validée sur l'iPad** (11 déc. 2026) : le texte transcrit correspond à ce qui est dit, fautes comprises ; journaux : 10 transcriptions sans erreur pendant une conversation. **Modèle remplacé le 12 déc. 2026** (`transcribe` version 2) : `gpt-transcribe` à la place de `gpt-4o-mini-transcribe`, qu'OpenAI arrête le 26 févr. 2027 — seul le nom du modèle a changé ; validé à l'oral sur l'iPad (texte fidèle, fautes conservées ; 5 transcriptions sans erreur dans les journaux). Ancienne version dans `archive/transcribe-v1-gpt-4o-mini-transcribe.ts` |
| 5a | Conversation quotidienne passée à Haiku 5.5 ; bilan de fin de séance réel (sujets + mots, via Claude) à la place de la maquette | **terminée, testée** (1er déc. 2026) |
| 5d | Étape 5 du cahier des charges (valider le cœur du concept) : conversations testées sur l'iPad, consigne ajustée et notée version par version, comparaison Claude / OpenAI faite (Claude gardé), démarrage accéléré | **terminée** (7 déc. 2026) — jugée « déjà bien » par l'utilisateur ; la consigne continuera d'être améliorée au fil de l'usage |
| 6a | Voix naturelles OpenAI (Leo et Marcus en `cedar`), repli sur la voix de l'iPad, délai texte → voix ramené à ~2 s | **terminée, validée sur l'iPad** (5 déc. 2026) |
| 6b | Voix passée sur le moteur Realtime d'OpenAI (`gpt-realtime-2.1-mini`) avant l'arrêt de `gpt-4o-mini-tts` le 6 janv. 2027 — même voix, rien à changer dans l'app | **terminée, validée sur l'iPad** (11 déc. 2026) — ménage fait le 12 déc. 2026 : `voice-samples`, `speak-realtime`, `compare-models` et `chat` supprimées ; il ne reste que `conversation`, `transcribe` et `speak`. Permission « Chat completions » retirée de la clé OpenAI (elle ne sert plus qu'à l'audio) |
| 5c | Mémoire d'une séance à l'autre : à la fin de chaque séance, Claude écrit une courte note (`sessions.memo`) ; les 5 dernières sont redonnées au partenaire au début de chaque conversation | **terminée, testée sur 3 séances** (2 déc. 2026) |
| 5b | Fin de l'étape 4 du cahier des charges : bouton « Réessayer » après une panne passagère ; test de validation de 22 échanges réussi (tout en base, dans l'ordre, la mémoire voit bien la fin de la conversation) | **terminée** (1er déc. 2026) — le bouton reste à essayer sur l'iPad (mode avion pendant une conversation) |
| 6c | Fin de l'étape 6 du cahier des charges : message d'autorisation du micro clair et traduit (anglais, français), délai mesuré (~5 s, accepté, objectif 3 s reporté), **Expo Go suffit** (pas de version de développement pour l'instant) | **terminée, validée sur l'iPad** (12 déc. 2026) : « Réessayer » marche en mode avion, à l'écrit comme à l'oral (la phrase enregistrée est renvoyée sans la redire). Sans réseau pour la voix, l'app lit la réplique avec la voix de l'iPad : c'est le filet de sécurité prévu |
| 5+ | Abonnement, reste de la feuille de route | à définir |

### Premiers testeurs via Expo Go (27 déc. 2026)

Quelques proches testent l'app avec le QR code (`docs/qr-expo-go.png`, canal `refonte`), sans compte Expo. **Android publié pour la première fois le 27 déc. 2026** (`eas update --platform android`), jamais testé sur un vrai appareil Android : publier désormais les mises à jour pour les deux plateformes. Testeurs prévenus (version de test, IA aux États-Unis, pas d'informations sensibles, 18 ans et plus) ; protections d'avant la bêta pas encore en place.

### Avant la bêta : empêcher qu'on fasse travailler les IA à nos frais (décidé le 26 déc. 2026)

- Confirmation de l'e-mail à l'inscription (avec le nom de domaine et le service d'envoi d'e-mails).
- Refuser les adresses jetables ; compter les variantes d'une même adresse Gmail (points, `+…`) comme une seule.
- Forfait illisible (bug ou panne du calcul) : **ni tout laisser passer, ni tout refuser** (choix de la personne, 26 déc. 2026). Chaque contrôle réussi enregistre le temps restant et l'heure ; si le calcul échoue, on se fie à ce dernier relevé : il restait du temps → la conversation continue ; forfait épuisé ou aucun relevé → refus (« réessaie dans un instant »). Dans `conversation`, `transcribe` et `speak`. Pas urgent : pannes rares, non provocables.
- La voix (`speak`) ne vérifie que le plafond quotidien, pas le forfait mensuel : à aligner.
- Côté personne, dès maintenant : plafond de dépenses mensuel dans les consoles OpenAI et Anthropic.
- Avec l'abonnement : forfait réservé aux comptes payants ; l'essai gratuit est limité par Apple/Google à une fois par personne.
- Pas de blocage par prénom/nom (homonymes, trop facile à contourner).

### Mode sombre vérifié (1er janv. 2027)

Tous les écrans rendus en mode sombre (Bienvenue, inscription, onboarding, accueil, Réglages,
mémoire, conversation, bilan) : palette cohérente, rien de codé en dur. Aperçu :
`docs/apercu-mode-sombre.png`. Corrigé au passage : le conseil « Maintiens le micro… » sous la
conversation s'affichait en rouge comme une erreur ; il est maintenant gris, le rouge reste
réservé aux vraies erreurs.

### Comptes homonymes (1er janv. 2027)

Décision de la personne : **on ne bloque rien** pour l'instant (ni même prénom + nom, ni autre
restriction que celles déjà prévues avant la bêta).

### ⏰ Rappel à faire à la personne : textes juridiques à compléter

Demandé le 22 déc. 2026 : **prévenir la personne dès qu'un de ces moments arrive** (choix du
statut, préparation de la bêta, préparation de l'abonnement), et lui dire exactement quoi
fournir. Textes concernés :
politique de confidentialité (https://claude.ai/artifact/6ikuENaBTkYM3QyjGHoaii),
CGU (https://claude.ai/artifact/U1UccwVaHtADdQgHGmcT1n),
analyse d'impact (https://claude.ai/artifact/UgHSPpjLcsjZD2HnbZm6Mr).

**28 déc. 2026 : statut choisi = micro-entreprise**, sur conseil du juriste ; création en cours
sur le guichet unique de l'INPI. **Dossier de création déposé (annoncé le 30 déc. 2026)** : activité
commerciale (traitement par le greffe), « Autres services d'information », sans versement libératoire. Moment 1 atteint : quand le SIRET arrive, demander le nom de
l'éditeur, l'adresse retenue (domicile ou domiciliation) et le SIRET, puis compléter les trois textes.

| Moment | Ce que la personne fournit | Ce que Claude remplit |
|---|---|---|
| 1. Statut choisi (micro-entreprise ou société) | Nom de l'éditeur (ou de la société), forme, adresse postale (ou domiciliation), SIRET/RCS | Éditeur dans les 3 textes ; droit applicable (CGU art. 15) ; responsable du traitement (analyse d'impact) |
| 2. Avant la bêta | Nom de domaine acheté ; adresse e-mail de contact ; réponses du juriste | Contact (politique art. 1, 6, 10 ; CGU art. 1, 16) ; pages publiques en ligne et liens (CGU art. 2, 12) ; liens dans l'app (inscription, Réglages) ; tous les [À valider] selon le juriste ; vérification d'Expo comme prestataire ; tableau de validation et dates de mise à jour ; retrait des notes de travail |
| 3. Avant l'abonnement | Prix et formules choisis ; médiateur de la consommation choisi | Données d'abonnement et facturation (politique art. 2, 5) ; forfait gratuit/payant, abonnement, suppression vs résiliation (CGU art. 5, 11, 13) ; médiateur (CGU art. 15) ; CGV ; révision de l'analyse d'impact |

### Critères de validation de l'étape 3 (tous vérifiés)

1. Création de compte, puis onboarding complet.
2. Profil retrouvé après redémarrage de l'app.
3. Un réglage modifié reste après redémarrage.
4. Déconnexion, puis reconnexion sans refaire l'onboarding.

---

## 5. Leçons des séances passées

- **Les fautes de frappe dans l'adresse e-mail** ressemblent à des bugs. Un « identifiant
  incorrect » après une inscription réussie : vérifier d'abord l'adresse exacte dans
  `auth.users`, puis les journaux Supabase (`auth_logs`), avant de toucher au code.
- **Le service d'envoi d'e-mails de Supabase est très limité** : il refuse les inscriptions
  rapprochées avec « trop de tentatives ». Raison de plus pour garder la confirmation
  désactivée en développement.
- **La nouvelle version n'apparaît qu'au deuxième lancement** d'Expo Go : fermer
  complètement l'app, puis rouvrir.
- **`profiles` restreint l'écriture colonne par colonne** (`revoke update` puis
  `grant update (liste)` dans la migration des fondations). Une nouvelle colonne que l'app
  doit écrire **doit être ajoutée à cette liste**, sinon l'écran change mais rien n'est
  enregistré. C'est exactement le bug trouvé juste après l'étape 3b, sur `native_language`.
  À vérifier systématiquement en ajoutant une colonne.
- **Toujours relire son propre test avant de le déclarer réussi.** Le bug des corrections
  répétées (étape 4a) était visible dans ma première sortie de test, mais je ne l'avais
  pas signalé sur le moment — c'est l'utilisateur qui l'a trouvé en testant sur l'iPad.
- **Le clavier d'iPad est haut : un élément de taille fixe au-dessus d'une zone en
  `flex: 1` peut l'écraser complètement une fois le clavier ouvert**, sans que ça se voie
  en lisant le code. `src/lib/useKeyboardVisible.ts` sert à alléger l'écran pendant la
  saisie — par défaut, réduire plutôt que faire disparaître (l'utilisateur veut souvent
  encore voir la pièce qu'on allège).
- **Une mise à jour EAS exige de fermer complètement l'app et de la rouvrir deux fois** —
  recroisé plusieurs fois, y compris là où un vrai bug semblait pourtant certain.
- **Vérifier la vraie forme d'une API installée dans ses fichiers de types, pas de
  mémoire** (`expo-audio`, étape 4b) : les noms exacts (`recorder.uri`,
  `requestRecordingPermissionsAsync`…) se lisent en une recherche dans `node_modules`,
  conformément à la consigne du projet sur Expo. Plus rapide et plus sûr que deviner.
- **Ce qui fait attendre l'utilisateur doit être mesuré, pas deviné** (7 déc. 2026). Le
  démarrage d'une conversation prenait 5,8 à 7,4 s : la fonction `conversation` enchaînait
  ses lectures en base l'une après l'autre, revérifiait l'identité (déjà vérifiée par la
  passerelle Supabase) et écrivait les notes de mémoire en retard AVANT de répondre.
  Lectures en parallèle, notes et comptages passés en arrière-plan (`EdgeRuntime.waitUntil`) :
  4,2 à 5,1 s. Ce qui reste : ~2 s pour que Claude écrive l'ouverture, ~2,3 s pour la voix.
- **Une consigne, même répétée et renforcée, ne suffit pas toujours avec un petit modèle**
  (étape 5a) : Haiku a continué à répéter une correction déjà donnée malgré une consigne
  très explicite l'interdisant, testé deux fois de suite. Quand une règle doit être
  respectée à 100 %, mieux vaut la vérifier soi-même, côté code, sur des données qu'on
  garde (ici `sessions.corrections`), plutôt que de compter sur le modèle.
- **Les schémas JSON envoyés à Claude n'acceptent pas `maxItems` sur un tableau** (erreur
  « For 'array' type, property 'maxItems' is not supported ») : la limite de taille d'une
  liste doit se mettre dans la consigne texte (« jusqu'à 5 … ») et/ou se faire respecter
  après coup côté code (`.slice(0, 5)`), jamais dans le schéma lui-même.
- **Tester à la longueur réelle, pas seulement sur quelques échanges** (étape 5b). Trois
  défauts n'apparaissaient qu'au-delà de 8 échanges : la mémoire bornée gardait les 40
  PREMIERS messages au lieu des 40 derniers (tri croissant + limite) ; la phrase de
  l'apprenant et la réponse, insérées ensemble, avaient exactement le même horodatage
  (ordre non garanti à la relecture, corrigé par des horodatages explicites) ; et Haiku
  renvoyait parfois des « corrections » identiques à la phrase d'origine (désormais
  écartées côté serveur, comme les répétitions).

---

- **Avant de modifier une fonction serveur, relire ce dépôt ET la version déployée**
  (11 déc. 2026). Une séance est partie d'une vieille branche (le squelette de septembre)
  et a failli déployer une `speak` qui aurait écrasé la vraie. La vraie app vit sur
  `refonte` ; les fonctions déployées se lisent dans Supabase. Pour changer une fonction
  utilisée par l'app : sauvegarder l'ancienne version, déployer d'abord une copie à côté,
  puis remplacer, et vérifier dans les journaux que c'est bien la nouvelle version qui sert.

- **Le lecteur audio d'iOS ne sait pas jouer la voix de `speak` au fil de l'eau** (essai
  du 12 déc. 2026, annulé le jour même). Donné directement l'adresse de `speak`, le lecteur
  d'Apple (`AppleCoreMedia`) fait une première requête, reçoit tout le son, puis en refait
  aussitôt une seconde — sans doute pour relire un morceau précis du fichier, ce que `speak`
  ne sait pas servir (son envoyé au fil de l'eau, taille inconnue à l'avance). La seconde
  requête échoue (503 en 50 ms), la lecture ne démarre jamais, et l'app retombe sur la voix
  de l'iPad au bout de 10 s : plus lent ET mauvaise voix. Chaque essai coûte en plus une
  lecture OpenAI pour rien. Pour jouer pendant le téléchargement, il faudrait un autre
  lecteur (par exemple React Native Audio API, qui exige un build de développement) ou un
  format fait pour le streaming (HLS) : à reconsidérer seulement avec un vrai build EAS.

---

### Police : DM Sans (20 déc. 2026)

Lexend (charte du 6 nov.) remplacée par **DM Sans** (400, 500, 600) après comparaison de 6
polices sur l'écran d'accueil (`docs/comparaison-polices.png`) : choix de la personne, plus
douce et chaleureuse. Couvre les alphabets latins ; pour d'autres écritures (cyrillique,
arabe, CJK), le système prend le relais : à revoir le jour où l'app les propose.
Exigence posée le même jour : l'app doit être *excellente*, pas seulement fonctionnelle
(règle ajoutée à `AGENTS.md`).

---

## 6. Journal des versions de la consigne de l'IA

Demandé par le cahier des charges (étape 5) : chaque changement de la consigne donnée au
partenaire (`supabase/functions/conversation/prompt.ts`) est noté ici, avec ce qui l'a
motivé et ce qu'on a vérifié.

| Date | Changement | Pourquoi | Vérifié |
|---|---|---|---|
| 1er déc. 2026 | Corrections : ne jamais répéter une correction déjà donnée (consigne + filtre côté serveur) | Haiku répétait des corrections | Test de 3 messages |
| 1er déc. 2026 | Bilan de fin de séance (sujets + mots) | Remplacer la maquette | Test réel |
| 2 déc. 2026 | Note de mémoire en fin de séance, 5 dernières notes relues à l'ouverture | Ne pas se répéter d'une séance à l'autre | Test sur 3 séances |
| 5 déc. 2026 | Angle de départ tiré au hasard parmi 20 sujets du quotidien ; anciennes ouvertures à ne pas reprendre | La même question d'ouverture revenait à chaque séance (signalé sur l'iPad) | 4 ouvertures de suite, toutes différentes |
| 5 déc. 2026 | Ne jamais reposer une question, même reformulée (consigne générale + rappel à chaque tour) | Question reposée deux tours de suite | 10 réponses très courtes : aucune question reposée |
| 5 déc. 2026 | Consigne détaillée par niveau (A1 à C2 : longueur des phrases, vocabulaire, temps, type de questions, ce qu'on corrige) + « grandir avec l'apprenant » | Le partenaire parlait à peu près pareil à tous les niveaux | A1 : 7 mots par phrase, questions à choix ; C1 : 18 mots par phrase, vocabulaire riche |
| 5 déc. 2026 | Faire voyager la conversation : 3 à 5 échanges par sujet, passerelles naturelles, rappel à chaque tour à partir de la 3e réponse | La conversation restait sur le même sujet | Passerelles tentées ; le partenaire suit l'apprenant qui tient à son sujet |
| 5 déc. 2026 | Ne corriger que de vraies fautes, jamais une phrase juste ; répliques de moins de 35 mots avec une seule question | Fausses corrections (« in a shop », « I find ») et répliques de 45-50 mots en C1 | Plus aucune fausse correction ; C1 : 34 mots en moyenne |
