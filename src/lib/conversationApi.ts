// Client léger de la fonction serveur « conversation » (supabase/functions/conversation).
//
// Rien ici ne parle à Claude directement : seule la fonction serveur a la clé. Ce module
// ne fait qu'appeler cette fonction et traduire ses codes d'erreur (voir `src/i18n`,
// `aiErrors`) dans la langue de l'utilisateur.

import { supabase } from "@/lib/supabase";
import type { Translations } from "@/i18n/fr";

export type Mode = "level_test" | "conversation";
export type Correction = { said: string; better: string };
export type LevelEstimate = { level: string; explanation: string };

export type TurnResult = {
  sessionId: string;
  reply: string;
  correction: Correction | null;
  levelEstimate: LevelEstimate | null;
  finished: boolean;
};

export type Word = { en: string; translation: string };
// Nommé « Recap » et non « Summary » : `state/profile.tsx` a déjà un `SessionSummary`
// (durée, corrections, tours de parole) — celui-ci est le bilan PRODUIT PAR L'IA
// (sujets abordés, mots à retenir), les deux se combinent dans la même séance.
export type SessionRecap = { topics: string[]; words: Word[] };

export class ConversationError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export type InputType = "text" | "voice";

export async function sendTurn(input: {
  mode: Mode;
  sessionId?: string;
  text?: string;
  inputType?: InputType;
}): Promise<TurnResult> {
  const { data, error } = await supabase.functions.invoke("conversation", {
    body: { mode: input.mode, sessionId: input.sessionId, text: input.text, inputType: input.inputType },
  });
  if (error) throw new ConversationError(await errorCode(error));
  return data as TurnResult;
}

// Bilan de fin de séance : un seul appel, une fois la conversation terminée (voir
// `onEnd` dans conversation.tsx). Rend un bilan vide plutôt que d'échouer si la séance
// était trop courte pour qu'il y ait quoi que ce soit à en dire.
export async function getSessionRecap(sessionId: string): Promise<SessionRecap> {
  const { data, error } = await supabase.functions.invoke("conversation", {
    body: { summarize: sessionId },
  });
  if (error) throw new ConversationError(await errorCode(error));
  const result = data as Partial<SessionRecap> | null;
  return { topics: result?.topics ?? [], words: result?.words ?? [] };
}

// `functions.invoke` ne jette pas le corps JSON de l'erreur : il faut aller le lire
// sur la réponse HTTP qu'il a gardée. Sans réponse HTTP (réseau coupé), on retombe
// sur un code générique plutôt que de planter. Exportée : `transcribeApi.ts` (étape 4b)
// appelle une autre fonction serveur, mais ses erreurs se lisent de la même façon.
export async function errorCode(error: { context?: Response }): Promise<string> {
  try {
    const body = await error.context?.clone().json();
    if (typeof body?.error === "string") return body.error;
  } catch {
    // Le corps n'était pas du JSON : code générique ci-dessous.
  }
  return "network";
}

const CODES: Record<string, keyof Translations["aiErrors"]> = {
  ai_not_configured: "aiNotConfigured",
  server_not_configured: "serverNotConfigured",
  unauthorized: "unauthorized",
  daily_limit: "dailyLimit",
  monthly_limit: "monthlyLimit",
  ai_unavailable: "aiUnavailable",
  ai_unreadable: "aiUnavailable",
  refused: "refused",
  session_finished: "sessionFinished",
  transcription_failed: "transcriptionFailed",
  no_speech: "noSpeech",
};

// Pannes passagères, qu'un nouvel essai peut régler. Pas la limite du jour, un refus ou
// un enregistrement vide : réessayer à l'identique n'y changerait rien.
const RETRYABLE = new Set(["network", "ai_unavailable", "ai_unreadable", "transcription_failed"]);

export function isRetryable(error: unknown): boolean {
  return !(error instanceof ConversationError) || RETRYABLE.has(error.code);
}

// Partagé avec `transcribeApi.ts` : les deux fonctions serveur renvoient des codes
// pris dans le même petit ensemble (voir `aiErrors` dans `src/i18n`).
export function conversationErrorMessage(error: unknown, t: Translations): string {
  const code = error instanceof ConversationError ? error.code : "generic";
  const key = CODES[code];
  return t.aiErrors[key ?? "generic"];
}
