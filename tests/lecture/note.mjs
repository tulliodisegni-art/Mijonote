// La note d'une lecture, sur 100 : ingrédients trouvés (35), quantités et unités exactes (30), étapes (15),
// titre + type + portions (20). Un « [object Object] » ou un plantage donne 0.
const norme = (s) => String(s || "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

// apparier / comparer : par défaut nom et quantité strictement égaux (banc d'essai) ; le comparatif en passe de plus souples
export function noteRecette(attendu, recette, { apparier = (a, libres) => libres.findIndex((x) => norme(x.nom) === norme(a.nom)), memeQte = (a, x) => x.q === a.q && norme(x.unite) === norme(a.unite) } = {}) {
  const items = (recette?.ingredients || []).flatMap((g) => g.items || []);
  const libres = [...items];
  let trouves = 0, exacts = 0;
  const rates = [];
  for (const a of attendu.ingredients) {
    const i = apparier(a, libres);
    if (i < 0) { rates.push(`« ${a.nom} » absent`); continue; }
    const [x] = libres.splice(i, 1);
    trouves++;
    if (memeQte(a, x)) exacts++;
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

// ---------- Comparatif des modèles : vraies réponses, donc noms et unités comparés avec souplesse ----------
const VIDES = new Set("de d du des la le les l a au aux en un une et".split(" "));
const mots = (s) => norme(s).split(/[^a-z0-9]+/).filter((m) => m && !VIDES.has(m)).map((m) => m.length > 3 ? m.replace(/[sx]$/, "") : m);
const dans = (petit, grand) => petit.length > 0 && petit.every((m) => grand.includes(m));
const noms = (a) => [a.nom, ...(a.autres || [])];
const exact = (a, x) => noms(a).some((n) => mots(n).join(" ") === mots(x.nom).join(" "));
const proche = (a, x) => noms(a).some((n) => dans(mots(n), mots(x.nom)) || dans(mots(x.nom), mots(n)));

// [famille, facteur vers l'unité de base]
const UNITES = { g: ["g", 1], gr: ["g", 1], gramme: ["g", 1], kg: ["g", 1000], ml: ["ml", 1], cl: ["ml", 10], dl: ["ml", 100], l: ["ml", 1000], litre: ["ml", 1000],
  cas: ["cas", 1], cs: ["cas", 1], "cuillere soupe": ["cas", 1], "cuil soupe": ["cas", 1], "c soupe": ["cas", 1],
  cac: ["cac", 1], cc: ["cac", 1], "cuillere cafe": ["cac", 1], "cuil cafe": ["cac", 1], "c cafe": ["cac", 1] };
const unite = (u) => { const k = mots(u).join(" "); return UNITES[k] || UNITES[k.replace(/s$/, "")] || [k.replace(/[sx]$/, ""), 1]; };
const nombre = (q) => q == null || q === "" || isNaN(+q) ? null : +q;
function compare(a, x) {
  const [fa, ka] = unite(a.unite), [fx, kx] = unite(x.unite), qa = nombre(a.q), qx = nombre(x.q);
  if (qa == null || qx == null) return { qte: qa === qx, unite: fa === fx, facteur: 1 };
  const meme = fa === fx, va = qa * (meme ? ka : 1), vx = qx * (meme ? kx : 1);
  const qte = Math.abs(va - vx) < 1e-6;
  return { qte, unite: meme, facteur: meme && va !== vx ? Math.max(va, vx) / Math.min(va, vx) : 1 };
}

// recettes = recettes nettoyées par le vrai code ; source = texte d'origine ("" pour une photo sans transcription)
export function evalue(attendu, recettes, source = "") {
  const pleines = (recettes || []).filter((r) => r.ingredients?.length || r.etapes?.length);
  const items = (r) => (r.ingredients || []).flatMap((g) => g.items || []).filter((x) => String(x.nom || "").trim());
  const src = mots(source);
  const attendus = attendu.ingredients || [];
  const inventes = [...new Set(pleines.flatMap(items).filter((x) => !attendus.some((a) => proche(a, x)) && !dans(mots(x.nom), src)).map((x) => x.nom))];
  if (attendu.aucune) return { note: pleines.length ? 0 : 100, inventions: inventes, graves: pleines.length ? ["recette inventée alors qu'il n'y en a pas"] : [], rates: [] };
  if (!pleines.length) return { note: 0, trouves: 0, qtes: 0, unites: 0, total: attendus.length, etapes: 0, temps: {}, inventions: [], graves: ["recette vide"], rates: [] };

  const juger = (r) => {
    // d'abord les noms identiques, ensuite les noms proches, pour ne pas voler la ligne d'un autre ingrédient
    const libres = items(r), paires = new Map();
    for (const essai of [exact, proche]) for (const a of attendus) {
      if (paires.has(a)) continue;
      const i = libres.findIndex((x) => essai(a, x));
      if (i >= 0) paires.set(a, libres.splice(i, 1)[0]);
    }
    const n = noteRecette(attendu, r, {
      apparier: (a, restants) => restants.indexOf(paires.get(a)),
      memeQte: (a, x) => { const c = compare(a, x); return c.qte && c.unite; },
    });
    return { n, paires, r };
  };
  const { n, paires, r } = pleines.map(juger).sort((a, b) => b.n.note - a.n.note)[0];

  const graves = [];
  let qtes = 0, unites = 0;
  for (const a of attendus) {
    const x = paires.get(a);
    if (!x) continue;
    const c = compare(a, x);
    if (c.qte) qtes++;
    if (c.unite) unites++;
    if (c.facteur >= 2 - 1e-9) graves.push(`quantité fausse (${a.nom} : ${a.q} ${a.unite} → ${x.q} ${x.unite})`);
  }
  // principaux = ceux marqués "principal": true ; si aucun n'est marqué, le premier de la liste
  const marques = attendus.filter((a) => a.principal);
  for (const a of marques.length ? marques : attendus.slice(0, 1)) if (!paires.has(a)) graves.push(`ingrédient principal manquant (${a.nom})`);
  const temps = {};
  for (const c of ["prepa_min", "cuisson_min"]) if (attendu[c] !== undefined) {
    temps[c] = (r[c] ?? null) === attendu[c];
    if (!temps[c]) n.rates.push(`${c} : ${r[c] ?? "—"} au lieu de ${attendu[c] ?? "—"}`);
  }
  const aPeuPres = [...paires].filter(([a, x]) => !exact(a, x)).map(([a, x]) => `${a.nom} ≈ ${x.nom}`);
  return { note: n.note, trouves: n.trouves, qtes, unites, total: attendus.length, etapes: n.etapes, etapesAttendues: attendu.etapes, temps, inventions: inventes, graves, rates: n.rates, aPeuPres };
}
