-- « Signaler un problème » : l'éditeur reçoit une notification sur QG Business (01/01/2027, passe de l'avocat).
-- Avant, le signalement était bien enregistré mais personne n'était prévenu, alors que les conditions promettent
-- qu'une personne l'examine. N'efface rien. Si l'alerte échoue, le signalement est enregistré quand même.
-- Base Jobello (partagée) : ne regarde que les chemins « <appli>/signalements/… ». Au plus 10 alertes par heure.
-- Après ce fichier, une fois : update public.push_config set proprio = '<identifiant du compte de l''éditeur>' where id = 1;
alter table public.push_config add column if not exists proprio uuid;

create or replace function public.alerte_signalement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare qui uuid; n int; appli text := split_part(new.path, '/', 1);
begin
  begin
    select proprio into qui from public.push_config where id = 1;
    if qui is null then return null; end if;
    select count(*) into n from public.push_queue where app = 'qg' and kind = 'signalement' and created_at > now() - interval '1 hour';
    if n >= 10 then return null; end if;
    insert into public.push_queue (user_id, app, key, kind, send_at, title, body, url)
    values (qui, 'qg', 'signalement-' || md5(new.owner::text || new.path), 'signalement', now(),
      'Un contenu a été signalé dans ' || initcap(left(appli, 20)),
      left(concat_ws(' · ', nullif(new.data->>'quoi', ''), nullif(new.data->>'titre', ''), nullif(new.data->>'note', '')), 200) || '. Demande à Claude de l''examiner.',
      './')
    on conflict do nothing;
  exception when others then null;
  end;
  return null;
end $$;
revoke execute on function public.alerte_signalement() from public, anon, authenticated;

drop trigger if exists alerte_signalement on public.docs;
create trigger alerte_signalement after insert on public.docs
  for each row when (new.path like '%/signalements/%') execute function public.alerte_signalement();
