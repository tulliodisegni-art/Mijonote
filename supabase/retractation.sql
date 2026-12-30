-- Mijonote+ : « Renoncer au contrat ici » (droit de rétractation de 14 jours). Base « Jobello » (vvxkkqcmjrwytagbxdfg).
-- À lancer dans l'éditeur SQL AVANT d'ouvrir la vente de Mijonote+. Rejouable sans risque. Rien ne se voit tant qu'il n'y a pas d'achat.
--
-- Depuis le 19/06/2026, un contrat conclu en ligne avec un consommateur doit pouvoir être rétracté en ligne pendant tout
-- le délai, avec un accusé de réception qui reprend la demande, sa date et son heure (Code de la consommation, L. 221-21, D. 221-5).
-- L'écran est dans retractation.js. Le remboursement est fait par Apple ou Google, jamais d'ici.
--
-- Accusé par e-mail : clé API Brevo dans le coffre (Supabase › Vault), nom « brevo_cle ». Sans elle, l'accusé reste dans
-- l'appli (à enregistrer) et personne n'est prévenu par mail : à poser AVANT d'ouvrir la vente.

create extension if not exists pg_net with schema extensions;

create table if not exists public.mj_retractations (
  reference text primary key,                       -- numéro donné à la personne
  owner uuid,                                       -- sans lien avec auth.users : la preuve reste si le compte est supprimé
  produit text not null,
  store text not null,
  achete_le timestamptz not null,
  nom text not null,
  email text not null,
  demande_le timestamptz not null default now(),
  accuse text not null,                             -- texte exact de l'accusé de réception
  mail_le timestamptz,                              -- e-mail confié à Brevo (null : pas envoyé) ; ne prouve pas qu'il est arrivé
  traite_le timestamptz,                            -- remboursement vérifié par Tullio
  cle text                                          -- qui demande (compte, sinon empreinte de l'adresse IP), effacée une fois la demande traitée
);
alter table public.mj_retractations add column if not exists cle text;
create index if not exists mj_retractations_le on public.mj_retractations (demande_le desc);
alter table public.mj_retractations enable row level security;
revoke all on public.mj_retractations from public, anon, authenticated;
grant all on public.mj_retractations to service_role;

-- Dernier jour : le 14e jour après l'achat, repoussé au lundi s'il tombe un week-end.
create or replace function public.mj_fin_retractation(p_achat timestamptz) returns date language sql stable set search_path = '' as $$
  select d + case extract(isodow from d)::int when 6 then 2 when 7 then 1 else 0 end
  from (select (p_achat at time zone 'Europe/Paris')::date + 14 as d) x;
$$;

-- Envoi par Brevo (le même service que les mails de connexion). Faux s'il n'y a pas de clé.
create or replace function public.mj_retractation_mail(p_a text, p_objet text, p_texte text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'brevo_cle';
  if coalesce(k, '') = '' then return false; end if;
  perform net.http_post(url := 'https://api.brevo.com/v3/smtp/email',
    headers := jsonb_build_object('api-key', k, 'content-type', 'application/json'),
    body := jsonb_build_object('sender', jsonb_build_object('name', 'Mijonote', 'email', 'no-reply@officinadisegni.fr'),
      'replyTo', jsonb_build_object('email', 'contact@officinadisegni.fr'),
      'to', jsonb_build_array(jsonb_build_object('email', p_a)), 'subject', p_objet, 'textContent', p_texte),
    timeout_milliseconds := 8000);
  return true;
end $$;
revoke all on function public.mj_fin_retractation(timestamptz), public.mj_retractation_mail(text, text, text) from public, anon, authenticated;

-- ---------- « Confirmer la rétractation » ----------
-- La base ne voit pas les achats : la date vient du téléphone, et Tullio vérifie l'achat dans RevenueCat avant de traiter la demande.
-- Une demande ne donne aucun droit et n'enlève rien : elle s'enregistre et s'accuse, c'est tout.
create or replace function public.mj_retracter(p_produit text, p_store text, p_achete_le timestamptz, p_nom text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o uuid := (select auth.uid()); r public.mj_retractations; quand text; contrat text; n int; m boolean := false; h json; ip text; k text;
begin
  contrat := case p_produit when 'mijonoteplus_mensuel' then 'Mijonote+, abonnement d''un mois' when 'mijonoteplus_annuel' then 'Mijonote+, abonnement d''un an' end;
  if contrat is null then raise exception 'cet achat est inconnu'; end if;
  p_store := case when p_store in ('APP_STORE', 'MAC_APP_STORE', 'PLAY_STORE') then p_store else 'AUTRE' end;
  p_nom := trim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')); p_email := trim(coalesce(p_email, ''));
  -- le nom part dans un e-mail : ni lien, ni adresse, ni balise
  if length(p_nom) not between 2 and 120 or p_nom ~ '[<>@/:\d]' or p_nom ~ '\w{2,}\.\w{2,}' then raise exception 'écris seulement ton prénom et ton nom, sans lien ni chiffre'; end if;
  if length(p_email) > 200 or p_email !~ '^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$' then raise exception 'indique une adresse e-mail valide'; end if;
  -- trois jours de marge après la date affichée, pour les jours fériés
  if p_achete_le is null or p_achete_le > now() + interval '1 day' or (now() at time zone 'Europe/Paris')::date > public.mj_fin_retractation(p_achete_le) + 3 then
    raise exception 'le délai de 14 jours est passé pour cet achat'; end if;
  perform pg_advisory_xact_lock(hashtext('mj retractation'));      -- deux appuis de suite ne font qu'une demande
  select * into r from public.mj_retractations x
    where x.produit = p_produit and x.achete_le = p_achete_le and x.owner is not distinct from o and lower(x.email) = lower(p_email) and x.nom = p_nom;
  if not found then
    select count(*) into n from public.mj_retractations x where x.demande_le > now() - interval '1 day';
    if n >= 5000 then raise exception 'trop de demandes en ce moment'; end if;   -- garde-fou de la base seulement
    -- 3 demandes par jour et par personne : une seule ne peut pas épuiser les e-mails de tout le monde
    k := o::text;
    if k is null then
      -- en-tête posé par le serveur d'abord ; sinon la DERNIÈRE valeur de x-forwarded-for (la 1re est écrite par le visiteur)
      h := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
      ip := coalesce(nullif(h ->> 'cf-connecting-ip', ''), nullif(h ->> 'x-real-ip', ''), nullif(trim(reverse(split_part(reverse(coalesce(h ->> 'x-forwarded-for', '')), ',', 1))), ''), '');
      k := md5(current_date::text || '|' || ip);
    end if;
    update public.mj_retractations set cle = null where cle is not null and demande_le < now() - interval '1 day';
    if (select count(*) from public.mj_retractations x where x.cle = k) >= 3 then raise exception 'tu as déjà fait 3 demandes aujourd''hui'; end if;
    r.reference := 'R-' || to_char(now() at time zone 'Europe/Paris', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    quand := to_char(now() at time zone 'Europe/Paris', 'DD/MM/YYYY "à" HH24:MI:SS') || ' (heure de Paris)';
    r.accuse := concat_ws(E'\n',
      'Accusé de réception de ta rétractation', '',
      'Nous avons bien reçu ta demande le ' || quand || '.', '',
      'Référence : ' || r.reference,
      'Nom : ' || p_nom,
      'E-mail : ' || p_email,
      'Contrat : ' || contrat || ' (Mijonote)',
      'Acheté le : ' || to_char(p_achete_le at time zone 'Europe/Paris', 'DD/MM/YYYY'),
      'Demande : je renonce à ce contrat.', '',
      case when p_store in ('APP_STORE', 'MAC_APP_STORE') then 'Ton paiement a été encaissé par Apple, qui fait aussi les remboursements. Fais ta demande à Apple ici : https://reportaproblem.apple.com'
           when p_store = 'PLAY_STORE' then 'Ton paiement a été encaissé par Google, et le remboursement passera par Google Play.'
           else 'Le remboursement passera par le magasin où tu as payé.' end,
      'Pour ne plus être débité, coupe aussi le renouvellement : '
        || case when p_store = 'PLAY_STORE' then 'https://play.google.com/store/account/subscriptions' else 'https://apps.apple.com/account/subscriptions' end, '',
      'Vendeur : Tullio Disegni, Officina Disegni, 29 avenue Paul-Déroulède, 94300 Vincennes.',
      'Une question : contact@officinadisegni.fr');
    -- L'accusé ne part jamais à l'adresse d'un tiers choisie au hasard : avec un compte, seulement à l'e-mail du compte ;
    -- sans compte, un seul e-mail par adresse et par jour. 50 demandes par jour au plus envoient des e-mails ;
    -- ensuite les demandes sont toujours enregistrées et accusées dans l'appli, et Tullio est prévenu une fois.
    if n < 50 then
      if (o is not null and lower(p_email) = lower(coalesce((select auth.jwt()) ->> 'email', '')))
         or (o is null and not exists (select 1 from public.mj_retractations x where lower(x.email) = lower(p_email) and x.mail_le > now() - interval '1 day')) then
        m := public.mj_retractation_mail(p_email, 'Ta rétractation est bien reçue (' || r.reference || ')', r.accuse);
      end if;
      perform public.mj_retractation_mail('contact@officinadisegni.fr', 'Rétractation Mijonote+ à traiter (' || r.reference || ')', r.accuse);
    elsif n = 50 then
      perform public.mj_retractation_mail('contact@officinadisegni.fr', 'Rétractations Mijonote+ : plus de 50 en un jour, les e-mails sont en pause',
        'Les demandes sont toujours enregistrées dans la table mj_retractations. À regarder : abus ou vraies demandes ?');
    end if;
    insert into public.mj_retractations (reference, owner, produit, store, achete_le, nom, email, accuse, mail_le, cle)
    values (r.reference, o, p_produit, p_store, p_achete_le, p_nom, p_email, r.accuse, case when m then now() end, k) returning * into r;
  end if;
  return jsonb_build_object('reference', r.reference, 'demande_le', r.demande_le, 'accuse', r.accuse, 'mail', r.mail_le is not null);
end $$;
revoke all on function public.mj_retracter(text, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.mj_retracter(text, text, timestamptz, text, text) to authenticated;

-- Demandes à traiter : select reference, produit, store, achete_le, nom, email, demande_le from public.mj_retractations where traite_le is null order by demande_le;
-- Une fois le remboursement vérifié : update public.mj_retractations set traite_le = now(), cle = null where reference = 'R-…';
