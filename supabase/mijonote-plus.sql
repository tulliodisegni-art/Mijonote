-- ORDRE : passer d'abord supabase/essai-par-appareil.sql (mj_lecture_pour appelle mj_fin_essai).
-- Mijonote+ : 5 lectures IA par mois gratuites, la première semaine illimitée, Mijonote+ illimité (300 lectures par mois au plus).
-- 17/12/2026, revu le 30/12/2026 : tout se branche ici et reste ÉTEINT. Base partagée vvxkkqcmjrwytagbxdfg, rejouable sans risque.
-- Rien ne change pour personne tant que mj_reglages.payant = false (le compteur dit « illimité »).
--
-- L'INTERRUPTEUR est dans la base, avec les clés PUBLIQUES RevenueCat : ouvrir (ou refermer) Mijonote+ ne demande pas
-- de nouvelle version de l'appli. Voir supabase/mijonote-plus-ouvrir.sql.

-- ---------- réglages (une seule ligne) ----------
create table if not exists public.mj_reglages (
  id int primary key default 1 check (id = 1),
  payant boolean not null default false,          -- Mijonote+ ouvert à tous
  essai uuid[] not null default '{}',             -- comptes qui le voient avant l'ouverture (compte de revue, essais TestFlight)
  rc_ios text not null default '',                -- clé PUBLIQUE RevenueCat iPhone (appl_…), faite pour être dans l'appli
  rc_android text not null default '',            -- clé PUBLIQUE RevenueCat Android (goog_…)
  -- jamais une clé secrète ici (sk_…) : ces deux colonnes partent vers les téléphones
  constraint mj_reglages_ios check (rc_ios = '' or rc_ios ~ '^appl_'),
  constraint mj_reglages_android check (rc_android = '' or rc_android ~ '^goog_')
);
insert into public.mj_reglages (id) values (1) on conflict (id) do nothing;
alter table public.mj_reglages enable row level security;
revoke all on public.mj_reglages from public, anon, authenticated;

-- ---------- abonnés (écrit seulement par le serveur : fonction « mijonote-plus », ou offre des premiers inscrits) ----------
create table if not exists public.mj_plus (
  user_id uuid primary key references auth.users(id) on delete cascade,
  jusqu_au timestamptz not null,
  source text not null default 'offert',          -- offert | apple | google
  maj timestamptz not null default now()
);
alter table public.mj_plus enable row level security;
drop policy if exists "mj_plus lu par son compte" on public.mj_plus;
create policy "mj_plus lu par son compte" on public.mj_plus for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.mj_plus from public, anon, authenticated;
grant select on public.mj_plus to authenticated;

-- ---------- compteur de lectures par mois (« 2027-01 ») ----------
create table if not exists public.mj_lectures (
  user_id uuid not null references auth.users(id) on delete cascade,
  mois text not null,
  n int not null default 0,
  derniere timestamptz not null default now(),    -- dernière lecture comptée : la photo qui suit y a droit (fn_quota_hit)
  primary key (user_id, mois)
);
alter table public.mj_lectures enable row level security;
drop policy if exists "mj_lectures lu par son compte" on public.mj_lectures;
create policy "mj_lectures lu par son compte" on public.mj_lectures for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.mj_lectures from public, anon, authenticated;
grant select on public.mj_lectures to authenticated;

-- Le payant s'applique-t-il à ce compte ?
create or replace function public.mj_payant_pour(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select r.payant or coalesce(p_uid = any (r.essai), false) from public.mj_reglages r where r.id = 1), false)
$$;
revoke execute on function public.mj_payant_pour(uuid) from public, anon, authenticated;
grant execute on function public.mj_payant_pour(uuid) to service_role;

-- Où en est ce compte ; p_compter = true : une lecture de plus.
create or replace function public.mj_lecture_pour(p_uid uuid, p_compter boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  gratuit constant int := 5;
  plafond constant int := 300;                    -- garde-fou de coût : Mijonote+ et semaine d'essai
  m constant text := to_char(now() at time zone 'Europe/Paris', 'YYYY-MM');
  f text := 'gratuit';
  maxi int;
  fin timestamptz;
  suite jsonb;
  deja int;
begin
  if not public.mj_payant_pour(p_uid) then return jsonb_build_object('ok', true, 'formule', 'illimite'); end if;
  if p_uid is null then return jsonb_build_object('ok', false, 'formule', 'sans_compte'); end if;
  suite := (select jsonb_build_object('ios', r.rc_ios, 'android', r.rc_android) from public.mj_reglages r where r.id = 1);
  suite := jsonb_build_object('cles', suite, 'par_mois', gratuit);
  -- 3 jours de marge après l'échéance d'un achat : le renouvellement est relu au prochain passage dans l'appli
  select p.jusqu_au + case when p.source in ('apple', 'google') then interval '3 days' else interval '0' end
    into fin from public.mj_plus p where p.user_id = p_uid;
  if fin > now() then
    f := 'plus'; suite := suite || jsonb_build_object('jusqu_au', fin);
  else
    -- semaine d'essai : une fois par téléphone, pas par compte (supabase/essai-par-appareil.sql)
    fin := public.mj_fin_essai(p_uid);
    if fin > now() then f := 'essai'; suite := suite || jsonb_build_object('fin_essai', fin); end if;
  end if;
  maxi := case when f = 'gratuit' then gratuit else plafond end;
  -- les lectures de la semaine d'essai et de Mijonote+ ne mangent pas les 5 gratuites : comptées à part (« 2027-01+ »)
  if p_compter then
    insert into public.mj_lectures as l (user_id, mois, n) values (p_uid, m || case when f = 'gratuit' then '' else '+' end, 1)
      on conflict (user_id, mois) do update set n = l.n + 1, derniere = now() where l.n < maxi
      returning l.n into deja;
    if deja is null then return suite || jsonb_build_object('ok', false, 'formule', f, 'restant', 0); end if;
    return suite || jsonb_build_object('ok', true, 'formule', f, 'restant', maxi - deja);
  end if;
  select l.n into deja from public.mj_lectures l where l.user_id = p_uid and l.mois = m || case when f = 'gratuit' then '' else '+' end;
  deja := coalesce(deja, 0);
  return suite || jsonb_build_object('ok', deja < maxi, 'formule', f, 'restant', greatest(0, maxi - deja));
end $$;
revoke execute on function public.mj_lecture_pour(uuid, boolean) from public, anon, authenticated;
grant execute on function public.mj_lecture_pour(uuid, boolean) to service_role;

-- Appelée par l'appli au début de chaque lecture (photo, PDF, lien, vidéo). p_compter = false : on regarde seulement.
create or replace function public.mj_lecture(p_compter boolean default true)
returns jsonb language sql security definer set search_path = '' as $$
  select public.mj_lecture_pour((select auth.uid()), coalesce(p_compter, true))
$$;
revoke execute on function public.mj_lecture(boolean) from public, anon;
grant execute on function public.mj_lecture(boolean) to authenticated;

-- ---------- abonnement lu chez RevenueCat par la fonction « mijonote-plus » ----------
-- p_jusqu_au null : aucun abonnement en cours. L'offre des premiers inscrits n'est jamais raccourcie.
create or replace function public.mj_plus_noter(p_uid uuid, p_jusqu_au timestamptz, p_source text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_jusqu_au is null or p_jusqu_au <= now() then
    -- remboursé, annulé ou fini : sans les 3 jours de marge
    update public.mj_plus set jusqu_au = least(jusqu_au, now() - interval '3 days'), maj = now()
      where user_id = p_uid and source in ('apple', 'google');
    return;
  end if;
  insert into public.mj_plus as p (user_id, jusqu_au, source) values (p_uid, p_jusqu_au, p_source)
    on conflict (user_id) do update set jusqu_au = excluded.jusqu_au, source = excluded.source, maj = now()
    where p.source <> 'offert' or p.jusqu_au < excluded.jusqu_au;
end $$;
revoke execute on function public.mj_plus_noter(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.mj_plus_noter(uuid, timestamptz, text) to service_role;

-- ---------- les 5 lectures, vérifiées par le serveur aussi (pas seulement par l'appli) ----------
-- 1. « Partager › Mijonote » : la fonction « mijonote » (lire.ts) crée une ligne etat = 'lecture' avant de lire. Plus de lecture
--    ce mois-ci : la ligne est refusée, et la fenêtre ou l'appli montre ce message. Lecture réussie : elle compte.
create or replace function public.mj_envois_limite()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.etat = 'lecture' and not (public.mj_lecture_pour(new.owner, false) ->> 'ok')::boolean then
      raise exception 'Tes lectures du mois sont utilisées. Ouvre Mijonote pour en savoir plus.';
    end if;
  elsif old.etat = 'lecture' and new.etat in ('lu', 'fait') and not coalesce(new.resultat ? 'deja', false) then
    perform public.mj_lecture_pour(new.owner, true);
  end if;
  return new;
end $$;
revoke execute on function public.mj_envois_limite() from public, anon, authenticated;
drop trigger if exists mj_envois_limite_ajout on public.mj_envois;
create trigger mj_envois_limite_ajout before insert on public.mj_envois for each row execute function public.mj_envois_limite();
drop trigger if exists mj_envois_limite_compte on public.mj_envois;
create trigger mj_envois_limite_compte after update of etat on public.mj_envois for each row execute function public.mj_envois_limite();

-- 2. Photo d'une recette (fonction « ia », modèle Sonnet, la seule lecture qui coûte vraiment) : le compteur « ia-photo » du compte
--    ne dit oui que si une lecture vient d'être comptée (30 minutes). Sinon « ia » lit avec Haiku, sans rien bloquer.
--    Seule Mijonote demande ce modèle (« photo: true ») : les autres applis de la base n'ont jamais de compteur « ia-photo ».
--    Au pire, une lecture comptée ouvre 30 minutes de photos : 10 par jour et par compte, 30 pour tous (IA_PHOTO_JOUR, IA_PHOTO_TOTAL).
--    fn_quota_hit est partagée par toutes les applis. Comparée le 30/12/2026 à celle de la base (pg_get_functiondef) :
--    seule la première ligne (« ia-photo ») est ajoutée, le reste et les droits sont identiques. Elle n'était pas dans le dépôt.
create or replace function public.mj_photo_permise(p_qui text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare u uuid;
begin
  if p_qui !~ '^u:[0-9a-f-]{36}$' then return true; end if;
  u := substr(p_qui, 3)::uuid;
  return not public.mj_payant_pour(u)
    or exists (select 1 from public.mj_lectures l where l.user_id = u and l.derniere > now() - interval '30 minutes');
exception when others then return true;           -- compteur en panne : on laisse lire
end $$;
revoke execute on function public.mj_photo_permise(text) from public, anon, authenticated;

create or replace function public.fn_quota_hit(p_ip text, p_fn text, p_max integer)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v int;
begin
  if p_fn = 'ia-photo' and not public.mj_photo_permise(p_ip) then return false; end if;
  delete from fn_quota where jour < (now() at time zone 'utc')::date - 2;
  insert into fn_quota (ip, fn) values (left(coalesce(p_ip,'?'),64), left(p_fn,20))
  on conflict (ip, fn, jour) do update set n = fn_quota.n + 1
  returning n into v;
  return v < p_max;
end $$;
revoke all on function public.fn_quota_hit(text, text, integer) from public, anon, authenticated;
grant execute on function public.fn_quota_hit(text, text, integer) to service_role;
