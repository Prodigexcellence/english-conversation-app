-- Mémoire d'une séance à l'autre.
--
-- `memo` : quelques phrases, en anglais, écrites par Claude à la fin d'une séance pour
-- lui-même (ce que l'apprenant a raconté, les sujets abordés, les questions déjà posées).
-- Jamais montré à l'apprenant : les 5 plus récents sont redonnés au partenaire au début
-- de chaque nouvelle conversation, pour qu'il se souvienne sans se répéter.
-- Supprimé avec le compte, comme le reste de la séance (cascade existante).

alter table public.sessions add column memo text check (char_length(memo) <= 1500);
