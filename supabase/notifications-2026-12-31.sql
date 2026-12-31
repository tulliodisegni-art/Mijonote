-- Notifications (base Jobello, partagée par Mijonote et le site) : une préférence illisible (« {"rappel":"abc"} ») faisait
-- échouer l'envoi des notifications de TOUT LE MONDE. Seul « false » coupe un rappel ; toute autre valeur le laisse.
-- N'efface rien. En place depuis le 31/12/2026.
CREATE OR REPLACE FUNCTION public.push_server_due(p_secret text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare out jsonb;
begin
  if (select cron_secret from push_config where id = 1) is distinct from p_secret then raise exception 'non autorisé'; end if;
  with due as (
    update push_queue set sent_at = now()
    where sent_at is null and send_at <= now()
    returning user_id, app, key, kind, send_at, title, body, url
  ), frais as (
    select d.*, case when d.app = 'jobello' then jobello_rappel_frais(d.user_id, d.key, d.kind, d.title, d.body, d.url, d.send_at)
                     else jsonb_build_object('title', d.title, 'body', d.body, 'url', d.url) end r
    from due d where d.send_at > now() - interval '12 hours'
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'kind', f.kind, 'title', f.r->>'title', 'body', f.r->>'body', 'url', f.r->>'url',
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'sub', s.sub)), '[]'::jsonb) from push_subs s
             where s.user_id = f.user_id and s.app = f.app and (f.kind = 'test' or coalesce(s.prefs->>f.kind, '') <> 'false'))
  )), '[]'::jsonb) into out
  from frais f where f.r is not null;
  return out;
end $function$;
