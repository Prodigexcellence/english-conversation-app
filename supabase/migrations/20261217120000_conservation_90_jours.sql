-- RGPD, durée de conservation (décision du 17 déc. 2026) : le texte mot à mot des
-- conversations est effacé au bout de 90 jours. Les séances (bilans, notes de mémoire,
-- corrections) restent jusqu'à ce que la personne les efface ou supprime son compte.
-- Comptes inactifs : jamais supprimés automatiquement (décision du même jour).
-- Le forfait mensuel (`quota_status`) ne lit que le mois en cours : non concerné.
create extension if not exists pg_cron;

select cron.schedule(
  'effacer-conversations-90-jours',
  '17 3 * * *',
  $$delete from public.messages where created_at < now() - interval '90 days'$$
);
