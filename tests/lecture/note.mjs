// La note d'une lecture, sur 100 : ingrédients trouvés (35), quantités et unités exactes (30), étapes (15),
// titre + type + portions (20). Un « [object Object] » ou un plantage donne 0.
const norme = (s) => String(s || "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

export function noteRecette(attendu, recette) {
  const items = (recette?.ingredients || []).flatMap((g) => g.items || []);
  const libres = [...items];
  let trouves = 0, exacts = 0;
  const rates = [];
  for (const a of attendu.ingredients) {
    const i = libres.findIndex((x) => norme(x.nom) === norme(a.nom));
    if (i < 0) { rates.push(`« ${a.nom} » absent`); continue; }
    const [x] = libres.splice(i, 1);
    trouves++;
    if (x.q === a.q && norme(x.unite) === norme(a.unite)) exacts++;
    else rates.push(`${a.nom} : attendu ${a.q ?? "—"} ${a.unite}, obtenu ${x.q ?? "—"} ${x.unite}`.trim());
  }
  const vides = items.filter((x) => !String(x.nom || "").trim()).length;
  if (vides) rates.push(`${vides} ligne(s) d'ingrédient vide(s)`);
  const total = attendu.ingredients.length;
  const etapes = (recette?.etapes || []).filter((e) => String(e.texte || "").trim()).length;
  if (etapes !== attendu.etapes) rates.push(`étapes : ${etapes} au lieu de ${attendu.etapes}`);
  let bons = 0;
  for (const c of ["titre", "type", "portions"]) {
    if (norme(recette?.[c]) === norme(attendu[c])) bons++;
    else rates.push(`${c} : « ${recette?.[c] ?? "—"} » au lieu de « ${attendu[c]} »`);
  }
  if (attendu.base && !recette?.base) { rates.push("pas marquée comme base"); bons = Math.max(0, bons - 1); }
  const n = 35 * trouves / Math.max(total, items.length, 1) + 30 * exacts / total
    + 15 * Math.min(etapes, attendu.etapes) / Math.max(etapes, attendu.etapes, 1) + 20 * bons / 3;
  return { note: Math.round(n), trouves, exacts, total, etapes, rates };
}
