-- Étape 8 — Forfait mensuel : 32 séances de 30 minutes, soit 16 h de conversation par mois.
--
-- Décidé le 14 déc. 2026 :
--   - Une séance n'est PAS coupée au bout de 30 minutes. Une séance de 45 minutes consomme
--     simplement 1,5 séance du forfait. Seul le temps réel compte.
--   - Le compteur repart à zéro chaque mois à la date anniversaire de l'inscription
--     (`profiles.created_at`) : pas de question de fuseau horaire.
--   - Forfait épuisé : plus de conversation jusqu'au renouvellement.
--   - Le test de niveau (mode `level_test`) ne compte pas.
--
-- Mesure du temps : pour chaque séance, la somme des écarts entre deux répliques qui se
-- suivent, chaque écart plafonné à 3 minutes. Une app laissée ouverte sans parler ne
-- consomme donc presque rien.
--
-- Lue par l'app (compteur de l'accueil) et par les fonctions serveur `conversation` et
-- `transcribe`, qui refusent de répondre une fois le forfait épuisé. Les deux appellent
-- avec le jeton de l'utilisateur : la Row Level Security limite le calcul à ses données.

create function public.quota_status()
returns table (period_start timestamptz, period_end timestamptz, used_seconds integer, limit_seconds integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with signup as (
    select created_at as c from public.profiles where id = (select auth.uid())
  ),
  months as (
    select c, (extract(year from age(now(), c)) * 12 + extract(month from age(now(), c)))::int as n
    from signup
  ),
  -- `age` peut rester un mois en arrière en fin de mois (inscription le 31) : on avance
  -- d'un mois quand la fin de période calculée est déjà passée.
  fixed as (
    select c, n + case when c + make_interval(months => n + 1) <= now() then 1 else 0 end as n
    from months
  ),
  period as (
    select c + make_interval(months => n) as s, c + make_interval(months => n + 1) as e
    from fixed
  ),
  gaps as (
    select least(
      extract(epoch from m.created_at - lag(m.created_at) over (partition by m.session_id order by m.created_at)),
      180
    ) as g
    from public.messages m
    join public.sessions s on s.id = m.session_id
    cross join period
    where m.user_id = (select auth.uid())
      and s.mode = 'conversation'
      and m.created_at >= period.s
  )
  select period.s, period.e, coalesce((select sum(g) from gaps), 0)::int, 57600
  from period;
$$;

revoke execute on function public.quota_status() from public, anon;
grant execute on function public.quota_status() to authenticated;
