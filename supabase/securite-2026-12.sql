-- Relecture « comme un pirate » du 13/12/2026 (projet Supabase partagé vvxkkqcmjrwytagbxdfg) : SQL Editor, puis « Run ».
-- Un membre pouvait changer la colonne « famille » de sa propre ligne et entrer dans le carnet d'une autre famille
-- sans code. L'appli ne modifie que « partage » (et le prénom) : on limite les colonnes modifiables.
revoke update on public.mj_membres from anon, authenticated;
grant update (prenom, partage) on public.mj_membres to authenticated;
-- Le créateur d'une famille peut changer son nom et son code, pas le propriétaire.
revoke update on public.mj_familles from anon, authenticated;
grant update (nom, code) on public.mj_familles to authenticated;
