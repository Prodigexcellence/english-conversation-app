-- Garde-fou côté serveur contre les corrections répétées.
--
-- Constaté deux fois de suite en testant : Haiku 5.5 repointe une faute déjà corrigée
-- plus tôt dans la même conversation, même avec une consigne très explicite le lui
-- interdisant. Compter sur le bon vouloir du modèle ne suffit pas ici : la fonction
-- serveur garde désormais elle-même la liste des corrections déjà données pour une
-- session, et supprime toute correction déjà vue avant de l'enregistrer ou de la
-- renvoyer à l'app — une vérification déterministe, pas une espérance.

alter table public.sessions add column corrections jsonb not null default '[]'::jsonb;
