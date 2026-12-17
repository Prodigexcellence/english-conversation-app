-- Prénom et nom demandés à l'inscription (demande du 17 déc. 2026). Passés par l'app dans
-- les métadonnées de l'inscription, recopiés dans `profiles` par le déclencheur, puis
-- modifiables dans les Réglages. Exportés avec le reste (RGPD) et effacés avec le compte.
-- Ils ne sont PAS envoyés à Claude ni à OpenAI.
alter table public.profiles
  add column first_name text not null default '' check (char_length(first_name) <= 100),
  add column last_name text not null default '' check (char_length(last_name) <= 100);
grant update (first_name, last_name) on public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, first_name, last_name)
  values (
    new.id,
    left(btrim(coalesce(new.raw_user_meta_data ->> 'first_name', '')), 100),
    left(btrim(coalesce(new.raw_user_meta_data ->> 'last_name', '')), 100)
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
