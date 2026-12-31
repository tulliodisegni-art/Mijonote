-- Carnet de famille : ce que je partage (« cœur » ou « tout ») est rangé sur le compte, pas dans chaque appareil.
-- Avant, la tablette et le téléphone de la même personne pouvaient afficher et envoyer des choix différents.
-- N'efface rien : une colonne en plus, vide (= choix pas encore enregistré, l'appli garde celui de l'appareil).
alter table public.mj_membres add column if not exists quoi text;
alter table public.mj_membres drop constraint if exists mj_membres_quoi;
alter table public.mj_membres add constraint mj_membres_quoi check (quoi in ('coeur', 'tout'));
grant select (quoi), update (quoi) on public.mj_membres to authenticated;
