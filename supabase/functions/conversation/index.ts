// Fonction serveur « conversation » — la SEULE pièce qui parle à Claude.
//
// Pourquoi passer par le serveur plutôt que d'appeler Claude depuis l'app :
//   1. la clé API ne quitte jamais Supabase ; personne ne peut l'extraire d'un téléphone ;
//   2. l'historique et le niveau estimé viennent de la base, pas du téléphone : un
//      utilisateur ne peut donc pas fabriquer une conversation pour se donner un niveau ;
//   3. le plafond quotidien est appliqué ici, hors de portée de l'app.
//
// Les erreurs renvoyées sont des CODES, pas des phrases : c'est l'app qui les traduit
// dans la langue de l'utilisateur (voir `src/i18n`). L'app est faite pour le monde entier.

import Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";

import {
  buildKickoff,
  buildSummaryPrompt,
  buildSystemPrompt,
  buildTurnNote,
  KICKOFF,
  type Memory,
  type Mode,
  OPENING_ANGLES,
  type PartnerId,
} from "./prompt.ts";

// Sonnet 5.5 pour le test de niveau : il n'a lieu qu'une fois par utilisateur et doit
// être juste. Haiku 5.5 pour la pratique de tous les jours : vingt fois moins cher,
// jugé suffisant pour une conversation courante (DECISIONS.md, section coûts).
const MODEL_BY_MODE: Record<Mode, string> = {
  level_test: "claude-sonnet-5-5",
  conversation: "claude-haiku-5-5",
};

// Le bilan de fin de séance n'est qu'un résumé de ce qui s'est déjà dit : une tâche
// d'extraction, pas de jugement. Haiku suffit très largement, et ce n'est qu'un seul
// appel par séance, jamais répété à chaque tour.
const SUMMARY_MODEL = "claude-haiku-5-5";

// Effort « low » : une réplique de conversation n'a pas besoin d'une longue réflexion.
// Moins cher ET plus rapide, ce qui compte beaucoup pour une conversation.
const EFFORT = "low";

// Réponses courtes par consigne ; cette limite n'est qu'un garde-fou.
const MAX_TOKENS = 4000;

// Plafond quotidien, en jetons, par utilisateur et par jour UTC. Généreux pour la phase
// de test ; à régler une fois les coûts réels mesurés.
const DAILY_TOKEN_LIMIT = 300_000;

// La colonne `messages.content` accepte 2000 caractères ; on reste en dessous.
const MAX_USER_TEXT = 1200;

// Mémoire bornée (20 échanges) : au-delà, les plus anciens tours sont oubliés plutôt que
// refacturés à chaque réplique.
const MAX_HISTORY = 40;

// Nombre de séances passées dont le partenaire relit la note de mémoire (cahier des
// charges, étape 7).
const MEMORY_SESSIONS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Claude répond toujours dans cette forme : du texte à dire, une correction éventuelle,
// et le niveau estimé quand le test est terminé.
const REPLY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "correction", "levelEstimate", "finished"],
  properties: {
    reply: {
      type: "string",
      description: "What you say out loud, in English: 1 to 3 short sentences, under 35 words, ending with one question.",
    },
    correction: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["said", "better"],
      properties: {
        said: { type: "string", description: "The learner's exact wrong words, as short as possible." },
        better: { type: "string", description: "The natural version. No explanation." },
      },
      description: "At most one per turn, only for a real mistake; null when the sentence is correct or nothing is worth correcting.",
    },
    levelEstimate: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["level", "explanation"],
      properties: {
        level: { type: "string", enum: ["A1", "A2", "B1", "B2", "C1", "C2"] },
        explanation: {
          type: "string",
          description: "2-3 warm sentences in the learner's NATIVE language. No jargon.",
        },
      },
      description: "Only at the end of a level test. Always null otherwise.",
    },
    finished: { type: "boolean", description: "True only on the turn that closes a level test." },
  },
} as const;

type Reply = {
  reply: string;
  correction: { said: string; better: string } | null;
  levelEstimate: { level: string; explanation: string } | null;
  finished: boolean;
};

// Claude répond avec les sujets abordés et des mots à retenir, dans la langue
// maternelle de l'apprenant — un seul appel à la fin de la séance (voir buildSummaryPrompt).
const SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["topics", "words", "memo"],
  properties: {
    memo: { type: "string", description: "Private note in English for the partner's next conversation. Under 80 words." },
    topics: {
      type: "array",
      items: { type: "string" },
      description: "Up to 5 short topic labels in the learner's native language. Empty if too short to tell.",
    },
    words: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["en", "translation"],
        properties: {
          en: { type: "string", description: "The English word or phrase, as it would normally be written." },
          translation: { type: "string", description: "Short translation or explanation in the learner's native language." },
        },
      },
    },
  },
} as const;

type SummaryWord = { en: string; translation: string };

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function isSummaryWord(v: unknown): v is SummaryWord {
  const w = v as Record<string, unknown> | null;
  return Boolean(w) && typeof w?.en === "string" && typeof w?.translation === "string";
}

function fail(status: number, code: string, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ error: code, ...extra }), { status, headers: JSON_HEADERS });
}

function textBlock(content: { type: string; text?: string }[]): string {
  return content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
}

// Les MAX_HISTORY messages les plus RÉCENTS, remis dans l'ordre chronologique. Un simple
// tri croissant + limite garderait au contraire les plus anciens : passé 20 échanges, le
// partenaire n'aurait plus vu la fin de la conversation.
// deno-lint-ignore no-explicit-any -- pas de types générés pour la base : schéma libre
type Db = SupabaseClient<any, "public", any>;

async function recentMessages(db: Db, sessionId: string) {
  const { data } = await db
    .from("messages")
    .select("role, content")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY);
  return ((data ?? []) as { role: string; content: string }[]).reverse();
}

// Bilan d'une séance : sujets et mots (pour l'apprenant) et note de mémoire (pour le
// partenaire), en un seul appel à Haiku, enregistrés sur la séance. `null` quand
// l'apprenant n'y a rien dit : rien à résumer, et la note vide évite de recommencer.
async function summarizeSession(
  anthropic: Anthropic,
  db: Db,
  admin: Db,
  userId: string,
  sessionId: string,
  nativeLanguage: string | null,
  // Mémoire coupée par l'apprenant (RGPD, droit d'opposition) : le bilan est fait, mais
  // aucune note n'est gardée pour les séances suivantes.
  memoryEnabled = true,
): Promise<{ topics: string[]; words: SummaryWord[]; memo: string } | null> {
  const history = await recentMessages(db, sessionId);
  if (!history.some((m) => m.role === "user")) {
    await db.from("sessions").update({ memo: "" }).eq("id", sessionId);
    return null;
  }
  const transcript = history.map((m) => `${m.role === "user" ? "Learner" : "Partner"}: ${m.content}`).join("\n");

  const response = await anthropic.messages.create({
    model: SUMMARY_MODEL,
    max_tokens: 1500,
    system: buildSummaryPrompt(nativeLanguage),
    messages: [{ role: "user", content: transcript }],
    output_config: { effort: "low", format: { type: "json_schema", schema: SUMMARY_SCHEMA } },
  });

  const used = response.usage;
  await admin.rpc("add_usage", {
    p_user: userId,
    p_tokens_in: (used?.input_tokens ?? 0) + (used?.cache_read_input_tokens ?? 0) +
      (used?.cache_creation_input_tokens ?? 0),
    p_tokens_out: used?.output_tokens ?? 0,
  });

  const raw = JSON.parse(textBlock(response.content as { type: string; text?: string }[])) as
    | { topics?: unknown; words?: unknown; memo?: unknown }
    | null;
  const topics = isStringArray(raw?.topics) ? raw.topics.slice(0, 5) : [];
  const words = Array.isArray(raw?.words) ? raw.words.filter(isSummaryWord).slice(0, 6) : [];
  const memo = memoryEnabled && typeof raw?.memo === "string" ? raw.memo.trim().slice(0, 1500) : "";

  await db.from("sessions").update({ summary: JSON.stringify({ topics, words }), memo }).eq("id", sessionId);
  return { topics, words, memo };
}

// Notes des séances précédentes, de la plus ancienne à la plus récente. Âge compté depuis
// le début de la séance en cours (et non depuis maintenant), pour que les consignes
// restent identiques d'un tour à l'autre et que la mise en cache tienne.
async function loadMemories(db: Db, sessionId: string, since: number): Promise<{ id: string; memo: string | null; daysAgo: number }[]> {
  const { data } = await db
    .from("sessions")
    .select("id, memo, started_at")
    .neq("id", sessionId)
    .lt("started_at", new Date(since).toISOString())
    .order("started_at", { ascending: false })
    .limit(MEMORY_SESSIONS);
  return ((data ?? []) as { id: string; memo: string | null; started_at: string }[])
    .map((s) => ({ id: s.id, memo: s.memo, daysAgo: Math.floor((since - Date.parse(s.started_at)) / DAY_MS) }))
    .reverse();
}

// Tâches lancées après la réponse, sans la faire attendre (voir la doc Supabase,
// « Background Tasks ») : la fonction reste en vie jusqu'à ce qu'elles se terminent.
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

function inBackground(label: string, task: () => PromiseLike<unknown>) {
  EdgeRuntime.waitUntil(
    Promise.resolve()
      .then(task)
      .catch((e) => console.error(label, e instanceof Error ? e.message : e)),
  );
}

// L'identifiant de l'utilisateur, lu dans son jeton. Pas d'appel au service
// d'authentification pour le vérifier : la passerelle Supabase a déjà refusé tout jeton
// invalide (`verify_jwt`), et la Row Level Security revérifie le jeton à chaque lecture
// ou écriture en base. Mesuré le 7 déc. 2026 : cet appel en double coûtait ~0,3 s par tour.
function userIdFromToken(authorization: string): string | null {
  try {
    const payload = JSON.parse(atob(authorization.replace(/^Bearer\s+/i, "").split(".")[1]
      .replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.role === "authenticated" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

function isReply(value: unknown): value is Reply {
  const v = value as Reply | null;
  return Boolean(v) && typeof v?.reply === "string" && v.reply.trim().length > 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: JSON_HEADERS });
  if (req.method !== "POST") return fail(405, "method_not_allowed");

  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!anthropicKey) return fail(503, "ai_not_configured");
  if (!supabaseUrl || !anonKey || !serviceKey) return fail(503, "server_not_configured");

  const authorization = req.headers.get("Authorization");
  if (!authorization) return fail(401, "unauthorized");

  // Client « au nom de l'utilisateur » : la Row Level Security s'applique, donc même un
  // bug ici ne peut pas faire lire ou écrire les données de quelqu'un d'autre.
  const db = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });

  const userId = userIdFromToken(authorization);
  if (!userId) return fail(401, "unauthorized");

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let body: { sessionId?: string; text?: string; mode?: Mode; summarize?: string; inputType?: string };
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad_request");
  }

  // ── Bilan de fin de séance : un chemin à part, bien plus court ───────────────
  // (voir summary.tsx côté app). `session_id` appartient forcément à l'utilisateur :
  // la Row Level Security de `sessions` ne laisse rien lire d'un autre compte.
  if (typeof body.summarize === "string") {
    const sessionId = body.summarize;
    const { data: session } = await db.from("sessions").select("id").eq("id", sessionId).maybeSingle();
    if (!session) return fail(404, "session_not_found");

    const { data: profile } = await db.from("profiles").select("native_language, memory_enabled").eq("id", userId).single();
    let recap;
    try {
      recap = await summarizeSession(
        new Anthropic({ apiKey: anthropicKey }),
        db,
        admin,
        userId,
        sessionId,
        profile?.native_language ?? null,
        profile?.memory_enabled ?? true,
      );
    } catch (e) {
      console.error("bilan impossible", e instanceof Error ? e.message : e);
      return fail(502, "ai_unavailable");
    }
    // La note de mémoire reste côté serveur : l'app n'a besoin que des sujets et des mots.
    return new Response(JSON.stringify({ topics: recap?.topics ?? [], words: recap?.words ?? [] }), {
      headers: JSON_HEADERS,
    });
  }

  const mode: Mode = body.mode === "conversation" ? "conversation" : "level_test";
  const userText = typeof body.text === "string" ? body.text.trim().slice(0, MAX_USER_TEXT) : "";

  // Les lectures qui ne dépendent pas les unes des autres partent en même temps : faites
  // l'une après l'autre, elles retardaient surtout la toute première réplique (mesuré le
  // 7 déc. 2026 : 2,8 à 4,9 s avant que le texte d'ouverture arrive).
  const requestedSession = typeof body.sessionId === "string" ? body.sessionId : null;
  const isNewSession = !requestedSession;
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: usage }, { data: profile, error: profileError }, { data: existing }, quota] = await Promise.all([
    db.from("usage_daily").select("tokens_in, tokens_out").eq("user_id", userId).eq("day", today).maybeSingle(),
    db.from("profiles").select("native_language, partner_id, level, goal, goal_note, memory_enabled").eq("id", userId).single(),
    requestedSession
      ? db.from("sessions").select("id, ended_at, started_at, topic").eq("id", requestedSession).maybeSingle()
      : Promise.resolve({ data: null }),
    // Forfait mensuel (migration `forfait_mensuel`) : le test de niveau n'en consomme pas.
    mode === "conversation" ? db.rpc("quota_status").maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);

  // ── Forfait mensuel : 32 séances de 30 min (16 h), renouvelé à la date d'inscription ──
  // Une séance n'est jamais coupée à 30 min : seul le total du mois compte. Si le calcul
  // échoue, on laisse passer (le plafond quotidien reste un garde-fou) plutôt que de
  // bloquer tout le monde.
  if (quota.error) console.error("forfait illisible", quota.error.message);
  const q = quota.data as { used_seconds: number; limit_seconds: number } | null;
  if (q && q.used_seconds >= q.limit_seconds) return fail(429, "monthly_limit");

  // ── Plafond quotidien (jour UTC, comme `add_usage` côté base) ────────────────
  if (usage && usage.tokens_in + usage.tokens_out >= DAILY_TOKEN_LIMIT) {
    return fail(429, "daily_limit");
  }
  // ── Profil : c'est la base qui dit qui est l'utilisateur, pas le téléphone ───
  if (profileError || !profile) return fail(500, "profile_unavailable");

  // ── Session : on reprend celle demandée, ou on en ouvre une ──────────────────
  let sessionId: string;
  let sessionStart: number;
  // Angle de départ de la pratique de tous les jours, tiré au hasard à l'ouverture et
  // gardé sur la séance (`topic`), pour que la consigne d'ouverture reste la même à
  // chaque tour de la conversation.
  let angle: string | null;
  if (requestedSession) {
    if (!existing) return fail(404, "session_not_found");
    if (existing.ended_at) return fail(409, "session_finished");
    sessionId = requestedSession;
    sessionStart = Date.parse(existing.started_at);
    angle = existing.topic;
  } else {
    angle = mode === "conversation" ? OPENING_ANGLES[Math.floor(Math.random() * OPENING_ANGLES.length)] : null;
    const { data: created, error: createError } = await db
      .from("sessions")
      .insert({ user_id: userId, mode, topic: angle })
      .select("id, started_at")
      .single();
    if (createError || !created) return fail(500, "session_not_created");
    sessionId = created.id;
    sessionStart = Date.parse(created.started_at);
    inBackground("compteur de séances", () => admin.rpc("add_session_count", { p_user: userId }));
  }

  const anthropic = new Anthropic({ apiKey: anthropicKey });

  // ── Mémoire des séances précédentes, et historique de celle-ci ───────────────
  // Une nouvelle séance n'a pas encore d'historique : rien à relire.
  // Mémoire coupée par l'apprenant : aucune note relue (ni anciennes ouvertures).
  const memoryEnabled = profile.memory_enabled !== false;
  const [past, history] = await Promise.all([
    mode === "conversation" && memoryEnabled ? loadMemories(db, sessionId, sessionStart) : Promise.resolve([]),
    isNewSession ? Promise.resolve([]) : recentMessages(db, sessionId),
  ]);
  const learnerTurns = history.filter((m) => m.role === "user").length;

  let memories: Memory[] = [];
  let previousOpenings: string[] = [];
  if (mode === "conversation") {
    // Premières répliques des séances précédentes, pour ne pas rouvrir pareil. Lues
    // seulement à l'ouverture : ensuite, la conversation est déjà lancée.
    if (isNewSession && past.length > 0) {
      const { data: openers } = await db
        .from("messages")
        .select("session_id, content")
        .in("session_id", past.map((p) => p.id))
        .eq("role", "assistant")
        .order("created_at", { ascending: true });
      const first = new Map<string, string>();
      for (const m of (openers ?? []) as { session_id: string; content: string }[]) {
        if (!first.has(m.session_id)) first.set(m.session_id, m.content);
      }
      previousOpenings = past.flatMap((p) => (first.has(p.id) ? [first.get(p.id) as string] : []));
    }
    // Une séance quittée sans « Terminer » (app fermée d'un coup) n'a pas encore sa note.
    // Elle s'écrit en arrière-plan, sans faire attendre l'ouverture : elle servira dès la
    // séance suivante. (Mesuré le 7 déc. 2026 : l'écrire avant de répondre ajoutait jusqu'à
    // 1,7 s à la première réplique.) La flèche retour de l'app la demande déjà en quittant.
    if (isNewSession) {
      for (const p of past.filter((p) => p.memo === null)) {
        inBackground("note de mémoire impossible", () =>
          summarizeSession(anthropic, db, admin, userId, p.id, profile.native_language));
      }
    }
    memories = past.filter((p) => p.memo).map((p) => ({ daysAgo: p.daysAgo, memo: p.memo as string }));
  }

  // Le tour d'amorçage n'est ni enregistré ni affiché : l'API exige que la
  // conversation commence par un tour « user », mais c'est le partenaire qui parle
  // en premier. Placé juste après les consignes, il ne gêne pas la mise en cache.
  const kickoff = mode === "conversation" && angle ? buildKickoff(angle, previousOpenings) : KICKOFF;
  const messages: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: kickoff },
    ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
  ];
  if (userText) messages.push({ role: "user", content: userText });

  const system = buildSystemPrompt({
    mode,
    partnerId: (profile.partner_id ?? "leo") as PartnerId,
    nativeLanguage: profile.native_language,
    level: profile.level,
    goal: profile.goal,
    goalNote: profile.goal_note ?? "",
    memories,
  });
  const turnNote = buildTurnNote(mode, learnerTurns + (userText ? 1 : 0));

  // ── Claude ───────────────────────────────────────────────────────────────────
  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL_BY_MODE[mode],
      max_tokens: MAX_TOKENS,
      // Le premier bloc ne change pas d'un tour à l'autre : mis en cache, il est
      // refacturé environ dix fois moins cher. Le second (le compteur de réponses,
      // qui lui change à chaque tour) reste hors cache, sans quoi il invaliderait
      // tout ce qui le précède — Claude met en cache un préfixe, pas des morceaux.
      system: [
        { type: "text", text: system, cache_control: { type: "ephemeral" } },
        { type: "text", text: turnNote },
      ],
      messages,
      output_config: { effort: EFFORT, format: { type: "json_schema", schema: REPLY_SCHEMA } },
    });
  } catch (e) {
    console.error("appel Claude impossible", e instanceof Error ? e.message : e);
    return fail(502, "ai_unavailable");
  }

  // La consommation est comptée même si la suite échoue : elle a bien été facturée. En
  // arrière-plan : l'apprenant n'a pas à attendre ce comptage pour entendre la réponse.
  const used = response.usage;
  inBackground("consommation non comptée", () =>
    admin.rpc("add_usage", {
      p_user: userId,
      p_tokens_in: (used?.input_tokens ?? 0) + (used?.cache_read_input_tokens ?? 0) +
        (used?.cache_creation_input_tokens ?? 0),
      p_tokens_out: used?.output_tokens ?? 0,
    }));

  // Les classificateurs de sécurité peuvent refuser une demande : ce n'est pas une
  // panne, et il faut le dire calmement plutôt que d'afficher une erreur technique.
  if (response.stop_reason === "refusal") return fail(200, "refused", { sessionId });

  let parsed: unknown;
  try {
    parsed = JSON.parse(textBlock(response.content as { type: string; text?: string }[]));
  } catch {
    console.error("réponse de Claude illisible", { stop_reason: response.stop_reason });
    return fail(502, "ai_unreadable", { sessionId });
  }
  if (!isReply(parsed)) {
    console.error("réponse de Claude incomplète", { stop_reason: response.stop_reason });
    return fail(502, "ai_unreadable", { sessionId });
  }
  const answer = parsed;

  // ── Les corrections répétées ne se laissent pas au jugement du modèle ────────
  // Constaté en testant, deux fois de suite, malgré une consigne très explicite :
  // Haiku repointe parfois une faute déjà corrigée plus tôt dans la même conversation.
  // On vérifie nous-mêmes, en comparant au texte des corrections déjà données dans
  // cette session (gardées dans `sessions.corrections`), et on supprime la répétition
  // avant qu'elle parte n'importe où — ni enregistrée, ni montrée à l'apprenant.
  const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9 ]/g, "");
  let correction = answer.correction;
  // Vu au test des 20 échanges : Haiku renvoie parfois une « correction » identique à la
  // phrase d'origine, ou qui ne change que la ponctuation (interdit par les consignes).
  // Rien à apprendre là-dedans : on l'écarte.
  if (correction && norm(correction.said) === norm(correction.better)) correction = null;
  if (correction) {
    const { data: sessionRow } = await db.from("sessions").select("corrections").eq("id", sessionId).single();
    const given = Array.isArray(sessionRow?.corrections)
      ? (sessionRow.corrections as { said: string; better: string }[])
      : [];
    // Une égalité stricte ne suffit pas : vérifié en testant, Haiku reformule parfois
    // la même faute un peu différemment la deuxième fois (une phrase plus courte, qui
    // ne reprend qu'un bout de la première). On considère deux corrections liées dès
    // que l'une contient l'autre, en ignorant la casse et la ponctuation — au-delà
    // d'une poignée de caractères, pour ne pas confondre deux fautes qui partagent
    // juste un mot ou deux.
    const related = (a: string, b: string) => {
      const x = norm(a);
      const y = norm(b);
      if (!x || !y) return false;
      const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
      return shorter.length >= 8 && longer.includes(shorter);
    };
    const candidate = correction;
    const repeat = given.some((c) => related(c.said, candidate.said) || related(c.better, candidate.better));
    if (repeat) {
      correction = null;
    } else {
      await db.from("sessions").update({ corrections: [...given, correction] }).eq("id", sessionId);
    }
  }

  // ── Enregistrement des deux tours de parole ─────────────────────────────────
  // Horodatages explicites, à une milliseconde d'écart : insérées ensemble, les deux
  // lignes auraient sinon exactement le même `now()`, et rien ne garantirait à la relecture
  // que la phrase de l'apprenant passe avant la réponse du partenaire.
  const now = Date.now();
  const toInsert: {
    session_id: string;
    user_id: string;
    role: string;
    content: string;
    input_type: string;
    created_at: string;
  }[] = [];
  if (userText) {
    toInsert.push({
      session_id: sessionId,
      user_id: userId,
      role: "user",
      content: userText,
      input_type: body.inputType === "voice" ? "voice" : "text",
      created_at: new Date(now).toISOString(),
    });
  }
  toInsert.push({
    session_id: sessionId,
    user_id: userId,
    role: "assistant",
    content: answer.reply.slice(0, 2000),
    input_type: "text",
    created_at: new Date(now + 1).toISOString(),
  });
  const { error: insertError } = await db.from("messages").insert(toInsert);
  if (insertError) console.error("messages non enregistrés", insertError.message);

  // ── Fin du test de niveau : le niveau vient du serveur, jamais du téléphone ──
  const estimate = mode === "level_test" ? answer.levelEstimate : null;
  if (estimate) {
    await db.from("profiles").update({ level: estimate.level, level_source: "test" }).eq("id", userId);
    await db.from("sessions").update({ ended_at: new Date().toISOString() }).eq("id", sessionId);
  }

  return new Response(
    JSON.stringify({
      sessionId,
      reply: answer.reply,
      correction,
      levelEstimate: estimate,
      finished: Boolean(estimate) || answer.finished,
      // Affiché nulle part : sert à mesurer le coût réel pendant les tests.
      usage: {
        inputTokens: used?.input_tokens ?? 0,
        cachedTokens: used?.cache_read_input_tokens ?? 0,
        outputTokens: used?.output_tokens ?? 0,
      },
    }),
    { headers: JSON_HEADERS },
  );
});
