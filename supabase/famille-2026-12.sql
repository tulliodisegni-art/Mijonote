-- Carnet de famille (jugement du 23/12/2026) : exclure un membre, changer le code, et ne pas perdre
-- le carnet quand celui qui l'a créé part ou supprime son compte.

-- 1. Le créateur retire quelqu'un (et les recettes que cette personne y partageait).
create or replace function public.mj_exclure(p_famille uuid, p_membre uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or p_membre = (select auth.uid()) then return false; end if;
  if not exists (select 1 from public.mj_familles where id = p_famille and owner = (select auth.uid())) then return false; end if;
  delete from public.mj_partages where famille = p_famille and auteur = p_membre;
  delete from public.mj_membres where famille = p_famille and membre = p_membre;
  return found;
end $$;
revoke all on function public.mj_exclure(uuid, uuid) from public, anon;
grant execute on function public.mj_exclure(uuid, uuid) to authenticated;

-- 2. Le créateur remplace le code (l'ancien ne marche plus ; les membres restent).
create or replace function public.mj_nouveau_code(p_famille uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  update public.mj_familles set code = upper(substr(md5(gen_random_uuid()::text), 1, 10))
   where id = p_famille and owner = (select auth.uid()) returning code into c;
  return c;
end $$;
revoke all on function public.mj_nouveau_code(uuid) from public, anon;
grant execute on function public.mj_nouveau_code(uuid) to authenticated;

-- 3. Le créateur quitte le carnet : un autre membre en devient responsable ; s'il n'y a plus personne, le carnet est effacé.
create or replace function public.mj_apres_depart()
returns trigger language plpgsql security definer set search_path = '' as $$
declare suivant uuid;
begin
  if exists (select 1 from public.mj_familles where id = old.famille and owner = old.membre) then
    select membre into suivant from public.mj_membres where famille = old.famille and membre <> old.membre order by prenom, membre limit 1;
    if suivant is null then delete from public.mj_familles where id = old.famille;
    else update public.mj_familles set owner = suivant where id = old.famille; end if;
  end if;
  return null;
end $$;
revoke all on function public.mj_apres_depart() from public, anon, authenticated;
drop trigger if exists mj_apres_depart on public.mj_membres;
create trigger mj_apres_depart after delete on public.mj_membres for each row execute function public.mj_apres_depart();

-- 4. Le créateur supprime son compte : passer la main AVANT l'effacement en cascade (sinon tout le carnet partait avec lui).
create or replace function public.mj_avant_suppr_compte()
returns trigger language plpgsql security definer set search_path = '' as $$
declare f record; suivant uuid;
begin
  for f in select id from public.mj_familles where owner = old.id loop
    select membre into suivant from public.mj_membres where famille = f.id and membre <> old.id order by prenom, membre limit 1;
    if suivant is not null then update public.mj_familles set owner = suivant where id = f.id; end if;
  end loop;
  return old;
end $$;
revoke all on function public.mj_avant_suppr_compte() from public, anon, authenticated;
drop trigger if exists mj_avant_suppr_compte on auth.users;
create trigger mj_avant_suppr_compte before delete on auth.users for each row execute function public.mj_avant_suppr_compte();
