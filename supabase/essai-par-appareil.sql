-- Un essai gratuit par téléphone, pas par adresse mail (26/12/2026).
-- Problème : un nouveau compte (nouvelle adresse) redonnait 7 jours illimités.
-- Parade : l'appli iPhone / Android envoie une empreinte SHA-256 de l'identifiant du téléphone (web/appareil.js).
-- La semaine d'essai part de la PREMIÈRE fois que ce téléphone a servi, quel que soit le compte.
-- Un compte jamais ouvert sur un téléphone (site seul) n'a pas la semaine d'essai : il garde les 5 lectures par mois.
-- Cas honnêtes : téléphone changé → le compte garde sa date d'inscription (pas de nouvel essai, rien de perdu) ;
-- famille sur le même téléphone → le 2e compte a les 5 lectures par mois ; téléphone revendu → idem.
-- Aucun identifiant en clair n'est gardé. Le lien compte ↔ téléphone disparaît avec le compte.
-- Limite connue : quelqu'un qui fabrique lui-même des appels au serveur peut inventer des empreintes.
-- Ça arrête les nouvelles adresses mail et les réinstallations, pas un développeur décidé.

create table if not exists public.mj_appareils (
  empreinte text primary key check (empreinte ~ '^[0-9a-f]{64}$'),
  premier_le timestamptz not null default now(),
  vu_le timestamptz not null default now()
);
create table if not exists public.mj_comptes_appareils (
  user_id uuid not null references auth.users(id) on delete cascade,
  empreinte text not null references public.mj_appareils(empreinte) on delete cascade,
  lie_le timestamptz not null default now(),
  primary key (user_id, empreinte)
);
alter table public.mj_appareils enable row level security;
alter table public.mj_comptes_appareils enable row level security;
revoke all on public.mj_appareils, public.mj_comptes_appareils from anon, authenticated;

-- Appelée par l'appli (formule.js) avant mj_lecture.
create or replace function public.mj_appareil(p_empreinte text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then return; end if;
  -- pas plus de 5 téléphones par compte (évite de fabriquer des empreintes en série)
  if not exists (select 1 from public.mj_comptes_appareils where user_id = uid and empreinte = p_empreinte)
     and (select count(*) from public.mj_comptes_appareils where user_id = uid) >= 5 then return; end if;
  insert into public.mj_appareils (empreinte) values (p_empreinte)
    on conflict (empreinte) do update set vu_le = now();
  insert into public.mj_comptes_appareils (user_id, empreinte) values (uid, p_empreinte)
    on conflict do nothing;
  -- ménage : empreintes plus vues depuis 3 ans
  delete from public.mj_appareils where vu_le < now() - interval '3 years';
end $$;
revoke execute on function public.mj_appareil(text) from public, anon;
grant execute on function public.mj_appareil(text) to authenticated;

-- Fin de la semaine d'essai d'un compte : 7 jours après la date la plus ancienne entre son inscription
-- et la première utilisation de ses téléphones. Null si le compte n'a jamais servi sur un téléphone.
create or replace function public.mj_fin_essai(uid uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select least((select created_at from auth.users where id = uid), min(a.premier_le)) + interval '7 days'
  from public.mj_comptes_appareils c join public.mj_appareils a using (empreinte)
  where c.user_id = uid
  having count(*) > 0
$$;
revoke execute on function public.mj_fin_essai(uuid) from public, anon, authenticated;
