-- RGPD, point 1 (17 déc. 2026) : l'apprenant contrôle la mémoire de son partenaire.
--
-- Écran « Ce dont mon partenaire se souvient » (src/app/memory.tsx) :
--   - il lit ses notes de mémoire (`sessions.memo`) : droit d'accès ;
--   - il efface une note ou toutes (`memo` vidé) : droit d'effacement ;
--   - il coupe la mémoire (`memory_enabled`) : droit d'opposition. Mémoire coupée, la
--     fonction `conversation` ne relit plus aucune note et n'en écrit plus de nouvelle.
--
-- La Row Level Security existante (« Modifier ses sessions ») ne laisse vider que ses
-- propres notes.

alter table public.profiles add column memory_enabled boolean not null default true;
grant update (memory_enabled) on public.profiles to authenticated;
