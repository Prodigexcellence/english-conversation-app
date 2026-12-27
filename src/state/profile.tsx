import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";

import { type Partner, partners } from "@/data/partners";
import type { Correction, Word } from "@/lib/conversationApi";
// Importé depuis `languages` et non depuis `@/i18n` : `@/i18n` lit ce fichier,
// l'importer en retour créerait une boucle.
import { isLanguage, type Language } from "@/i18n/languages";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/state/auth";

export type Goal = "travail" | "voyage" | "examen" | "plaisir" | "autre";
export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type Level = (typeof LEVELS)[number];
export type VoiceSpeed = "lente" | "normale" | "rapide";
export type InputMode = "voix" | "texte";

export type Profile = {
  // Langue maternelle : décide de la langue de l'interface et, plus tard, de celle dans
  // laquelle l'IA explique les fautes. `null` = pas encore choisie, on suit l'appareil.
  nativeLanguage: Language | null;
  // L'accent se déduit du partenaire (voir `partners`) ; il est recopié en base pour le serveur.
  partnerId: Partner["id"];
  goal: Goal | null;
  // Précision facultative quand l'objectif est « Autre ».
  goalNote: string;
  level: Level | null;
  levelSource: "test" | "declare" | null;
  voiceSpeed: VoiceSpeed;
  defaultInput: InputMode;
  // Le partenaire garde une courte note de chaque séance pour s'en souvenir ensuite.
  // L'apprenant peut la couper (écran « mémoire », RGPD).
  memoryEnabled: boolean;
  // Demandés à l'inscription, modifiables dans les Réglages. Jamais envoyés à l'IA.
  firstName: string;
  lastName: string;
};

// `topics`/`words` : le bilan produit par l'IA (voir `getSessionRecap`), vide tant qu'il
// n'est pas encore arrivé ou si la séance était trop courte pour qu'il y ait quoi dire.
export type SessionSummary = {
  durationSec: number;
  corrections: Correction[];
  userTurns: number;
  topics: string[];
  words: Word[];
};

const defaultProfile: Profile = {
  nativeLanguage: null,
  partnerId: "leo",
  goal: null,
  goalNote: "",
  level: null,
  levelSource: null,
  voiceSpeed: "normale",
  defaultInput: "voix",
  memoryEnabled: true,
  firstName: "",
  lastName: "",
};

// Ligne de la table `profiles` (supabase/migrations).
type ProfileRow = {
  // Texte libre en base : une langue retirée de l'app ne doit pas casser la lecture,
  // d'où le passage par `isLanguage` dans `fromRow`.
  native_language: string | null;
  partner_id: Partner["id"];
  accent: "us" | "uk";
  goal: Goal | null;
  goal_note: string;
  level: Level | null;
  level_source: "test" | "declare" | null;
  voice_speed: VoiceSpeed;
  default_input: InputMode;
  memory_enabled: boolean;
  first_name: string;
  last_name: string;
  onboarded_at: string | null;
};

const COLUMNS =
  "native_language, partner_id, accent, goal, goal_note, level, level_source, voice_speed, default_input, memory_enabled, first_name, last_name, onboarded_at";

function fromRow(row: ProfileRow): Profile {
  return {
    nativeLanguage: isLanguage(row.native_language) ? row.native_language : null,
    partnerId: row.partner_id,
    goal: row.goal,
    goalNote: row.goal_note,
    level: row.level,
    levelSource: row.level_source,
    voiceSpeed: row.voice_speed,
    defaultInput: row.default_input,
    memoryEnabled: row.memory_enabled,
    firstName: row.first_name ?? "",
    lastName: row.last_name ?? "",
  };
}

function toRow(patch: Partial<Profile>): Partial<ProfileRow> {
  const row: Partial<ProfileRow> = {};
  if (patch.nativeLanguage !== undefined) row.native_language = patch.nativeLanguage;
  if (patch.partnerId !== undefined) {
    row.partner_id = patch.partnerId;
    row.accent = partners.find((p) => p.id === patch.partnerId)?.accent ?? "us";
  }
  if (patch.goal !== undefined) row.goal = patch.goal;
  if (patch.goalNote !== undefined) row.goal_note = patch.goalNote;
  if (patch.level !== undefined) row.level = patch.level;
  if (patch.levelSource !== undefined) row.level_source = patch.levelSource;
  if (patch.voiceSpeed !== undefined) row.voice_speed = patch.voiceSpeed;
  if (patch.defaultInput !== undefined) row.default_input = patch.defaultInput;
  if (patch.memoryEnabled !== undefined) row.memory_enabled = patch.memoryEnabled;
  if (patch.firstName !== undefined) row.first_name = patch.firstName.trim().slice(0, 100);
  if (patch.lastName !== undefined) row.last_name = patch.lastName.trim().slice(0, 100);
  return row;
}

type Store = {
  profile: Profile;
  // « loading » : lecture du profil en cours ; « error » : lecture impossible (réseau).
  status: "idle" | "loading" | "ready" | "error";
  onboarded: boolean;
  // Vrai si le dernier enregistrement a échoué. C'est un drapeau, pas un message :
  // le texte est traduit au moment de l'affichage, dans la langue de l'utilisateur.
  saveError: boolean;
  update: (patch: Partial<Profile>) => void;
  // `patch` : ce qui vient d'être décidé à la toute fin (le niveau du test), enregistré
  // avec le reste. Sans lui, le niveau encore vide sur le téléphone effaçait celui que le
  // serveur venait d'écrire en fin de test (corrigé le 27 déc. 2026).
  completeOnboarding: (patch?: Partial<Profile>) => Promise<boolean>;
  reload: () => void;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<boolean>;
  lastSession: SessionSummary | null;
  setLastSession: (s: SessionSummary) => void;
};

const ProfileContext = createContext<Store | null>(null);

// Un état neuf par compte : à la déconnexion (ou changement de compte), tout repart de zéro.
export function ProfileProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  return (
    <ProfileStore key={userId ?? "anonyme"} userId={userId}>
      {children}
    </ProfileStore>
  );
}

function ProfileStore({ userId, children }: { userId: string | null; children: ReactNode }) {
  const [profile, setProfile] = useState<Profile>(defaultProfile);
  const [status, setStatus] = useState<Store["status"]>(userId ? "loading" : "idle");
  const [onboarded, setOnboarded] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [lastSession, setLastSession] = useState<SessionSummary | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Le profil est relu depuis Supabase à chaque connexion (et donc après chaque redémarrage).
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase
      .from("profiles")
      .select(COLUMNS)
      .eq("id", userId)
      .single<ProfileRow>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          setStatus("error");
          return;
        }
        setProfile(fromRow(data));
        setOnboarded(Boolean(data.onboarded_at));
        setStatus("ready");
      });
    return () => {
      cancelled = true;
    };
  }, [userId, attempt]);

  const save = useCallback(
    async (row: Partial<ProfileRow>) => {
      if (!userId) return false;
      const { error } = await supabase.from("profiles").update(row).eq("id", userId);
      setSaveError(Boolean(error));
      return !error;
    },
    [userId],
  );

  const store: Store = {
    profile,
    status,
    onboarded,
    saveError,
    // L'écran change tout de suite ; l'enregistrement suit en arrière-plan.
    update: (patch) => {
      setProfile((p) => ({ ...p, ...patch }));
      void save(toRow(patch));
    },
    // Enregistre tout le profil d'un coup, puis ouvre l'accueil.
    completeOnboarding: async (patch = {}) => {
      const next = { ...profile, ...patch };
      const ok = await save({ ...toRow(next), onboarded_at: new Date().toISOString() });
      if (ok) {
        setProfile(next);
        setOnboarded(true);
      }
      return ok;
    },
    reload: () => {
      setStatus("loading");
      setAttempt((n) => n + 1);
    },
    signOut: async () => {
      await supabase.auth.signOut();
    },
    deleteAccount: async () => {
      const { error } = await supabase.rpc("delete_my_account");
      if (error) return false;
      await supabase.auth.signOut({ scope: "local" });
      return true;
    },
    lastSession,
    setLastSession,
  };

  return <ProfileContext.Provider value={store}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const store = useContext(ProfileContext);
  if (!store) throw new Error("useProfile doit être utilisé sous <ProfileProvider>");
  return store;
}
