-- ORDRE : passer d'abord supabase/essai-par-appareil.sql (mj_lecture appelle mj_fin_essai).
-- Mijonote+ (17/12/2026) : 5 lectures IA par mois gratuites, la première semaine illimitée, Mijonote+ illimité.
-- Projet Supabase partagé vvxkkqcmjrwytagbxdfg : SQL Editor, puis « Run ». Sans risque : rien ne change pour
-- personne tant que mj_payant_actif() renvoie false (le compteur dit « illimité »).

-- Abonnés Mijonote+ (écrit seulement par le serveur : paiement Stripe ou achat dans l'appli, offre des premiers inscrits).
create table if not exists public.mj_plus (
  user_id uuid primary key references auth.users(id) on delete cascade,
  jusqu_au timestamptz not null,
  source text not null default 'offert',          -- offert | stripe | apple | google
  maj timestamptz not null default now()
);
alter table public.mj_plus enable row level security;
drop policy if exists "mj_plus lu par son compte" on public.mj_plus;
create policy "mj_plus lu par son compte" on public.mj_plus for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.mj_plus from anon, authenticated;

-- Compteur de lectures par mois (« 2027-01 »).
create table if not exists public.mj_lectures (
  user_id uuid not null references auth.users(id) on delete cascade,
  mois text not null,
  n int not null default 0,
  primary key (user_id, mois)
);
alter table public.mj_lectures enable row level security;
drop policy if exists "mj_lectures lu par son compte" on public.mj_lectures;
create policy "mj_lectures lu par son compte" on public.mj_lectures for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.mj_lectures from anon, authenticated;

-- L'interrupteur : passer à true le jour du lancement du payant (une seule ligne à changer).
create or replace function public.mj_payant_actif() returns boolean language sql immutable as $$ select false $$;

-- Appelée par l'appli au début de chaque lecture (photo, PDF, lien, vidéo).
-- p_compter = false : on regarde seulement où on en est (écran Mon compte).
create or replace function public.mj_lecture(p_compter boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  gratuit constant int := 5;
  cree timestamptz;
  fin_plus timestamptz;
  m text := to_char(now() at time zone 'Europe/Paris', 'YYYY-MM');
  deja int;
begin
  if not public.mj_payant_actif() then return jsonb_build_object('ok', true, 'formule', 'illimite'); end if;
  if uid is null then return jsonb_build_object('ok', false, 'formule', 'sans_compte'); end if;
  select jusqu_au into fin_plus from public.mj_plus where user_id = uid;
  if fin_plus is not null and fin_plus > now() then
    return jsonb_build_object('ok', true, 'formule', 'plus', 'jusqu_au', fin_plus);
  end if;
  -- semaine d'essai : une fois par téléphone, pas par compte (supabase/essai-par-appareil.sql, à passer avant)
  cree := public.mj_fin_essai(uid);
  if cree is not null and cree > now() then
    return jsonb_build_object('ok', true, 'formule', 'essai', 'fin_essai', cree);
  end if;
  select n into deja from public.mj_lectures where user_id = uid and mois = m;
  deja := coalesce(deja, 0);
  if deja >= gratuit then
    return jsonb_build_object('ok', false, 'formule', 'gratuit', 'restant', 0, 'par_mois', gratuit);
  end if;
  if p_compter then
    insert into public.mj_lectures (user_id, mois, n) values (uid, m, 1)
      on conflict (user_id, mois) do update set n = public.mj_lectures.n + 1;
    deja := deja + 1;
  end if;
  return jsonb_build_object('ok', true, 'formule', 'gratuit', 'restant', gratuit - deja, 'par_mois', gratuit);
end $$;
revoke execute on function public.mj_lecture(boolean) from public, anon;
grant execute on function public.mj_lecture(boolean) to authenticated;

-- LE JOUR DU LANCEMENT (pas avant) : offrir 1 an de Mijonote+ aux comptes qui existent déjà, puis activer.
-- insert into public.mj_plus (user_id, jusqu_au, source)
--   select id, now() + interval '1 year', 'offert' from auth.users on conflict (user_id) do nothing;
-- create or replace function public.mj_payant_actif() returns boolean language sql immutable as $$ select true $$;
