// Forfait mensuel : 32 séances de 30 minutes (16 h de conversation), renouvelé chaque
// mois à la date anniversaire de l'inscription. Calculé dans la base
// (`quota_status`, migration `forfait_mensuel`) : c'est aussi ce que vérifient les
// fonctions serveur `conversation` et `transcribe` avant de répondre, donc l'app ne fait
// qu'afficher le même chiffre.
//
// Une séance n'est jamais coupée à 30 minutes : une séance de 45 minutes consomme 1,5
// séance du forfait.

import { supabase } from "@/lib/supabase";

export const SESSION_SECONDS = 30 * 60;

export type Quota = {
  periodEnd: Date;
  usedSeconds: number;
  limitSeconds: number;
};

export async function fetchQuota(): Promise<Quota | null> {
  const { data, error } = await supabase.rpc("quota_status").maybeSingle();
  if (error || !data) return null;
  const row = data as { period_end: string; used_seconds: number; limit_seconds: number };
  return {
    periodEnd: new Date(row.period_end),
    usedSeconds: row.used_seconds,
    limitSeconds: row.limit_seconds,
  };
}

// Séances restantes, arrondies au dixième INFÉRIEUR : on n'annonce jamais plus que ce
// qui reste vraiment.
export function sessionsLeft(q: Quota): number {
  return Math.max(0, Math.floor(((q.limitSeconds - q.usedSeconds) / SESSION_SECONDS) * 10) / 10);
}

// Minutes restantes dans la séance de 30 min entamée : une séance de 45 min a consommé
// une séance entière et 15 min de la suivante, il en reste donc 15 sur celle-ci.
export function currentSessionMinutesLeft(q: Quota): number {
  const left = Math.max(0, q.limitSeconds - q.usedSeconds);
  if (left === 0) return 0;
  const partial = left % SESSION_SECONDS;
  return Math.floor((partial === 0 ? SESSION_SECONDS : partial) / 60);
}

// Minutes restantes sur tout le mois, arrondies à la minute inférieure.
export function monthMinutesLeft(q: Quota): number {
  return Math.floor(Math.max(0, q.limitSeconds - q.usedSeconds) / 60);
}

export function sessionsTotal(q: Quota): number {
  return Math.round(q.limitSeconds / SESSION_SECONDS);
}
