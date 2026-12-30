-- Carnet de famille : quand le propriétaire retire quelqu'un, il peut aussi effacer les photos que cette personne y avait mises.
-- Avant (30/12/2026) : les photos restaient en ligne, et la personne retirée ne pouvait plus les effacer, même en supprimant son compte.
drop policy if exists mj_famille_del_proprio on storage.objects;
create policy mj_famille_del_proprio on storage.objects for delete to authenticated
  using (bucket_id = 'mj-famille' and exists (
    select 1 from public.mj_familles f where f.id::text = (storage.foldername(name))[1] and f.owner = (select auth.uid())));
