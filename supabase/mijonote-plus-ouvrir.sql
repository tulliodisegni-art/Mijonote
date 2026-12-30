-- AVANT D'OUVRIR : lancer supabase/retractation.sql (obligatoire, droit de rétractation), poser « brevo_cle » dans le coffre (Vault),
-- et écrire le nom du médiateur de la consommation dans web/conditions.html.
-- OUVRIR MIJONOTE+ : à lancer seulement le jour où Tullio dit oui (base vvxkkqcmjrwytagbxdfg). NE PAS lancer avant.
-- Avant : abonnements acceptés par Apple avec une version de l'appli, formules de base activées chez Google,
-- clés publiques RevenueCat posées dans mj_reglages, essai réussi avec un compte de mj_reglages.essai.
begin;
-- Premiers inscrits : Mijonote+ offert 1 an (validé par Tullio le 17/12/2026)
insert into public.mj_plus (user_id, jusqu_au, source)
  select u.id, now() + interval '1 year', 'offert' from auth.users u
  on conflict (user_id) do update set jusqu_au = excluded.jusqu_au, source = 'offert', maj = now()
    where public.mj_plus.jusqu_au < excluded.jusqu_au;
update public.mj_reglages set payant = true where id = 1 and rc_ios <> '' and rc_android <> '';
commit;
select payant from public.mj_reglages;  -- doit dire true ; false = il manque une clé RevenueCat

-- REFERMER (tout redevient gratuit et illimité tout de suite ; les abonnés gardent leur abonnement chez Apple ou Google) :
-- update public.mj_reglages set payant = false where id = 1;

-- ESSAYER AVANT D'OUVRIR, avec un seul compte (TestFlight, compte de revue d'Apple) :
-- update public.mj_reglages set essai = array(select id from auth.users where email = '…') where id = 1;
