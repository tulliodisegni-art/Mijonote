-- Partager son carnet comme une note Apple (Tullio, 30/12/2026) : chaque personne choisit si ses proches peuvent seulement
-- « consulter » ses recettes, ou aussi les « modifier » (corriger, ajouter, supprimer).
--
-- Personne n'écrit jamais dans le carnet d'un autre (table docs) : le changement d'un proche est visible tout de suite dans la copie
-- partagée (mj_partages), et rangé dans mj_changes. L'appli de la personne à qui est le carnet le relit, le nettoie, puis
-- l'enregistre elle-même. Elle garde la version d'avant 30 jours pour pouvoir annuler.

-- 1. Le droit donné par chacun sur SES recettes. Par défaut : consulter.
alter table public.mj_membres add column if not exists droit text not null default 'lire';
alter table public.mj_membres drop constraint if exists mj_membres_droit;
alter table public.mj_membres add constraint mj_membres_droit check (droit in ('lire', 'modifier'));
grant update (droit) on public.mj_membres to authenticated;

-- 2. Les changements faits par les proches. Seule la personne à qui est le carnet les lit (« avant » contient sa recette entière).
create table if not exists public.mj_changes (
  id uuid primary key default gen_random_uuid(),
  famille uuid not null,                                              -- pas de lien : l'historique reste si le carnet est quitté
  auteur uuid not null references auth.users(id) on delete cascade,   -- à qui est le carnet
  recette text not null,
  quoi text not null check (quoi in ('modif', 'ajout', 'suppr')),
  titre text not null default '',
  champs jsonb,
  photo text,
  avant jsonb,
  par uuid references auth.users(id) on delete set null,
  par_nom text not null default '',
  cree timestamptz not null default now(),
  applique timestamptz,
  annule timestamptz
);
create index if not exists mj_changes_auteur on public.mj_changes (auteur, cree desc);
create index if not exists mj_changes_par on public.mj_changes (par);
alter table public.mj_changes enable row level security;
revoke all on public.mj_changes from public, anon, authenticated;
grant select, delete on public.mj_changes to authenticated;
grant update (avant, applique, annule) on public.mj_changes to authenticated;
drop policy if exists mj_changes_read on public.mj_changes;
create policy mj_changes_read on public.mj_changes for select to authenticated using (auteur = (select auth.uid()));
drop policy if exists mj_changes_upd on public.mj_changes;
create policy mj_changes_upd on public.mj_changes for update to authenticated using (auteur = (select auth.uid())) with check (auteur = (select auth.uid()));
drop policy if exists mj_changes_del on public.mj_changes;
create policy mj_changes_del on public.mj_changes for delete to authenticated using (auteur = (select auth.uid()));

-- 3. Le seul chemin pour changer la recette d'un proche. Réponses : ok, droit (lecture seule ou plus membre), absent, conflit, trop.
create or replace function public.mj_changer(p_famille uuid, p_auteur uuid, p_id text, p_quoi text,
  p_champs jsonb default null, p_avant jsonb default null, p_photo text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  moi uuid := (select auth.uid());
  permis constant text[] := array['titre','resume','livre','page','auteur','lien','type','categorie','base','portions','prepa_min',
    'cuisson_min','repos_min','difficulte','saison','envies','themes','ingredients','etapes','materiel','miseEnPlace','astuces','secrets','histoire'];
  prives constant text[] := array['id','photo','voix','videoAsset','videoCut','videoDur','faite','maNote','imgIA','imgNon','imgGen',
    'photoIA','doutes','partageePar','ajouteePar'];
  mon_nom text; nom_auteur text; ch jsonb; rec jsonb; k text;
begin
  if moi is null or p_auteur is null or p_auteur = moi or p_quoi is null or p_quoi not in ('modif', 'ajout', 'suppr') then return 'droit'; end if;
  select prenom into mon_nom from public.mj_membres where famille = p_famille and membre = moi;
  if not found then return 'droit'; end if;
  select prenom into nom_auteur from public.mj_membres where famille = p_famille and membre = p_auteur and partage and droit = 'modifier';
  if not found then return 'droit'; end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,120}$' then return 'absent'; end if;
  if length(coalesce(p_champs::text, '')) > 200000 then return 'trop'; end if;
  if not public.fn_quota_hit(moi::text, 'mj_changer', 500) then return 'trop'; end if;
  -- une photo : seulement un fichier que je viens de déposer dans mon dossier de ce carnet
  if p_photo is not null and p_photo !~ ('^' || p_famille::text || '/' || moi::text || '/recu-[a-z0-9]{8,40}\.jpg$') then return 'droit'; end if;

  if p_quoi = 'ajout' then
    if jsonb_typeof(p_champs) is distinct from 'object' or length(trim(coalesce(p_champs ->> 'titre', ''))) = 0 then return 'absent'; end if;
    ch := p_champs - prives;
    insert into public.mj_partages (famille, auteur, id, auteur_nom, recette, photo, maj)
      values (p_famille, p_auteur, p_id, nom_auteur, ch, p_photo, now()) on conflict do nothing;
    if not found then return 'conflit'; end if;
    insert into public.mj_changes (famille, auteur, recette, quoi, titre, champs, photo, par, par_nom)
      values (p_famille, p_auteur, p_id, 'ajout', left(ch ->> 'titre', 200), ch, p_photo, moi, mon_nom);
    return 'ok';
  end if;

  select recette into rec from public.mj_partages where famille = p_famille and auteur = p_auteur and id = p_id for update;
  if not found then return 'absent'; end if;

  if p_quoi = 'suppr' then
    delete from public.mj_partages where famille = p_famille and auteur = p_auteur and id = p_id;
    insert into public.mj_changes (famille, auteur, recette, quoi, titre, par, par_nom)
      values (p_famille, p_auteur, p_id, 'suppr', left(coalesce(rec ->> 'titre', ''), 200), moi, mon_nom);
    return 'ok';
  end if;

  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into ch
    from jsonb_each(case when jsonb_typeof(p_champs) = 'object' then p_champs else '{}'::jsonb end) e where e.key = any (permis);
  if ch = '{}'::jsonb and p_photo is null then return 'ok'; end if;
  -- quelqu'un a changé la même chose depuis que la fiche est ouverte : on ne l'écrase pas sans le dire
  for k in select jsonb_object_keys(ch) loop
    if coalesce(rec -> k, 'null'::jsonb) is distinct from coalesce(p_avant -> k, 'null'::jsonb) then return 'conflit'; end if;
  end loop;
  update public.mj_partages set recette = rec || ch, photo = coalesce(p_photo, photo), maj = now()
    where famille = p_famille and auteur = p_auteur and id = p_id;
  insert into public.mj_changes (famille, auteur, recette, quoi, titre, champs, photo, par, par_nom)
    values (p_famille, p_auteur, p_id, 'modif', left(coalesce(ch ->> 'titre', rec ->> 'titre', ''), 200), ch, p_photo, moi, mon_nom);
  return 'ok';
end $$;
revoke all on function public.mj_changer(uuid, uuid, text, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.mj_changer(uuid, uuid, text, text, jsonb, jsonb, text) to authenticated;
