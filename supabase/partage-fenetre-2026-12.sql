-- 24/12/2026 : la fenêtre « Enregistrer » de l'iPhone fait lire la recette par le serveur (fonction « mijonote », actions
-- importer / suivre). Chaque partage est une ligne de mj_envois : etat « lecture » pendant le travail, « fait » quand la recette
-- est rangée dans le carnet (resultat = ce que la fenêtre montre), vide = l'appli le lit à l'ouverture comme avant.
-- Déjà appliqué sur le projet Jobello (vvxkkqcmjrwytagbxdfg) le 24/12/2026.
alter table public.mj_envois add column if not exists etat text, add column if not exists resultat jsonb;
