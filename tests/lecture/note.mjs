// La note d'une lecture, sur 100 : ingrédients trouvés (35), quantités et unités exactes (30), étapes (15),
// titre + type + portions (20). Un « [object Object] » ou un plantage donne 0.
const norme = (s) => String(s || "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

// apparier / comparer : par défaut nom et quantité strictement égaux (banc d'essai) ; le comparatif en passe de plus souples.
// jugeEtapes(recette) → { part: 0..1, rates } et jugeChamp(champ, valeur) → true / false / null (non jugé) : idem
export function noteRecette(attendu, recette, { apparier = (a, libres) => libres.findIndex((x) => norme(x.nom) === norme(a.nom)), memeQte = (a, x) => x.q === a.q && norme(x.unite) === norme(a.unite), jugeEtapes, jugeChamp } = {}) {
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
  const je = jugeEtapes?.(recette);
  if (je) rates.push(...je.rates);
  else if (etapes !== attendu.etapes) rates.push(`étapes : ${etapes} au lieu de ${attendu.etapes}`);
  let bons = 0, juges = 0;
  for (const c of ["titre", "type", "portions"]) {
    const ok = jugeChamp ? jugeChamp(c, recette?.[c]) : norme(recette?.[c]) === norme(attendu[c]);
    if (ok == null) continue;
    juges++;
    if (ok) bons++;
    else rates.push(`${c} : « ${recette?.[c] ?? "—"} » au lieu de « ${attendu[c]} »`);
  }
  if (attendu.base && !recette?.base) { rates.push("pas marquée comme base"); bons = Math.max(0, bons - 1); }
  const n = 35 * trouves / Math.max(total, items.length, 1) + 30 * exacts / total
    + 15 * (je ? je.part : Math.min(etapes, attendu.etapes) / Math.max(etapes, attendu.etapes, 1)) + 20 * bons / Math.max(juges, 1);
  return { note: Math.round(n), trouves, exacts, total, etapes, rates };
}

// "aucune": true, ou ni ingrédient ni étape attendus : la bonne réponse est « pas de recette »
export const aucuneRecette = (a) => !!a.aucune || (!a.ingredients?.length && !(typeof a.etapes === "object" ? a.etapes?.nombre : a.etapes));

// ---------- Comparatif des modèles : vraies réponses, donc noms et unités comparés avec souplesse ----------
const VIDES = new Set("de d du des la le les l a au aux en un une et".split(" "));
const mots = (s) => norme(s).split(/[^a-z0-9]+/).filter((m) => m && !VIDES.has(m)).map((m) => m.length > 3 ? m.replace(/[sx]$/, "") : m);
const dans = (petit, grand) => petit.length > 0 && petit.every((m) => grand.includes(m));
// un nom avec précision entre parenthèses vaut aussi sans elle
const noms = (a) => [a.nom, ...(/\(/.test(a.nom) ? [a.nom.replace(/\s*\([^)]*\)/g, "")] : []), ...(a.autres || [])];
const exact = (a, x) => noms(a).some((n) => mots(n).join(" ") === mots(x.nom).join(" "));
const proche = (a, x) => noms(a).some((n) => dans(mots(n), mots(x.nom)) || dans(mots(x.nom), mots(n)));

// ----- unités : [famille, facteur vers l'unité de base, mesure anglo-saxonne (conversion à 5 % près)] -----
const UNITES = { mg: ["g", 0.001], g: ["g", 1], gr: ["g", 1], grs: ["g", 1], gramme: ["g", 1], kg: ["g", 1000], kilo: ["g", 1000], kilogramme: ["g", 1000],
  lb: ["g", 453.6, true], pound: ["g", 453.6, true], livre: ["g", 453.6, true], oz: ["g", 28.35, true], once: ["g", 28.35, true],
  ml: ["ml", 1], cl: ["ml", 10], dl: ["ml", 100], l: ["ml", 1000], litre: ["ml", 1000], cup: ["ml", 240, true], tasse: ["ml", 240, true],
  piece: ["", 1] };
export function unite(u) {
  const k = norme(u).replace(/[^a-z]/g, ""); // « c. à s. » → « cas », « cuil. à soupe » → « cuilasoupe »
  const cuillere = k.match(/^(?:c|cuil|cuill|cuiller|cuillere|cuilleres|cuillers)a?(s|soupe|c|cafe)$/);
  if (cuillere) return [cuillere[1][0] === "s" ? "cas" : "cac", 1];
  if (k === "tbsp" || k === "cs") return ["cas", 1];
  if (k === "tsp" || k === "cc") return ["cac", 1];
  return UNITES[k] || UNITES[k.replace(/s$/, "")] || [k.length > 3 ? k.replace(/[sx]$/, "") : k, 1];
}
const nombre = (q) => q == null || q === "" || isNaN(+q) ? null : +q;
function compare(a, x) {
  let [fa, ka, ia] = unite(a.unite), [fx, kx, ix] = unite(x.unite);
  const qa = nombre(a.q), qx = nombre(x.q);
  // « sachet de levure », « tête d'ail » avec une unité vide : l'unité est dans le nom (l'appli n'a pas ces unités)
  if (!fx && fa && !["g", "ml", "cas", "cac"].includes(fa) && mots(x.nom).includes(mots(fa)[0])) fx = fa;
  const memeFamille = fa === fx;
  const autres = (a.unite_acceptees || []).map((u) => unite(u)[0]);
  const uniteOk = memeFamille || autres.includes(fx);
  const egal = (v) => {
    if (nombre(v) == null || qx == null) return nombre(v) === qx;
    const va = +v * (memeFamille ? ka : 1), vx = qx * (memeFamille ? kx : 1);
    return Math.abs(va - vx) <= (memeFamille && !!ia !== !!ix ? 0.05 * va : 1e-6);
  };
  const qte = [a.q, ...(a.q_acceptees || [])].some(egal);
  let facteur = 1;
  if (!qte && memeFamille && qa != null && qx != null) facteur = Math.max(qa * ka, qx * kx) / Math.min(qa * ka, qx * kx);
  return { qte, unite: uniteOk, facteur };
}

// ----- étapes : mots-clés attendus, avec souplesse (accents, casse, conjugaisons, unités de temps) -----
const IGNORES = new Set("c f g h s min mn mm cm heure minute degre sans dans avec pour sur".split(" "));
const racine = (m) => m.length > 4 ? m.replace(/(er|ez|ee|es|e|s|x)$/, "") : m.replace(/[sx]$/, "");
const jetons = (s) => (norme(s).match(/[a-z]+|\d+/g) || []).filter((m) => !VIDES.has(m)).map((m) => /\d/.test(m) ? m : racine(m));
const CHIFFRE = /(\d+(?:[.,]\d+)?)\s*(?:°|degres?\b|h\b|heures?\b|min\b|minutes?\b|mn\b|secondes?\b|sec\b)/g;
const textesEtapes = (r) => (r?.etapes || []).map((e) => [e.titre, e.texte].filter(Boolean).join(" ")).filter((t) => t.trim());
export const nombreEtapes = (a) => typeof a?.etapes === "object" ? a.etapes?.nombre : a?.etapes;

// part des 15 points « étapes » : nombre dans la fourchette tolérée × part des étapes attendues retrouvées
export function jugeEtapes(attendu, recette, source = "") {
  const attendues = nombreEtapes(attendu), [min, max] = attendu.etapes_acceptees || [attendues, attendues];
  const textes = (recette?.etapes || []).filter((e) => String(e.texte || "").trim()).map((e) => `${e.titre || ""} ${e.texte}`);
  const prep = (recette?.miseEnPlace || []).map(String), n = textes.length, rates = [];
  if (attendues === 0) {
    // la source n'a pas de méthode : tout donné si rien n'est écrit, la moitié pour des étapes sans chiffre, rien pour un temps ou une température inventés
    const dansSource = new Set(norme(source).match(/\d+/g) || []);
    const inventes = [...norme([...textes, ...prep].join(" · ")).matchAll(CHIFFRE)].filter((m) => !dansSource.has(m[1].split(/[.,]/)[0])).map((m) => m[0]);
    if (inventes.length) rates.push("temps ou température inventés : " + inventes.join(", "));
    else if (n > max) rates.push(`${n} étape(s) alors que la source n'en a pas`);
    return { part: inventes.length ? 0 : n <= max ? 1 : 0.5, ok: !inventes.length && n <= max, rates };
  }
  const dedans = n >= min && n <= max;
  if (!dedans) rates.push(`étapes : ${n} au lieu de ${min === max ? min : `${min} à ${max}`}`);
  let part = dedans ? 1 : n < min ? n / min : max / n;
  const cles = attendu.etapes?.mots_cles || [];
  if (cles.length && n) {
    // une étape attendue est couverte si 60 % de ses mots-clés sont dans une étape rendue (ou deux qui se suivent)
    const morceaux = [...textes, ...textes.slice(1).map((t, i) => textes[i] + " " + t), ...prep].map((t) => new Set(jetons(t)));
    const manquees = cles.filter((c) => {
      const k = [...new Set(c.flatMap((m) => jetons(m)).filter((m) => !IGNORES.has(m)))];
      return k.length && !morceaux.some((t) => k.filter((m) => t.has(m)).length >= Math.ceil(0.6 * k.length));
    });
    if (manquees.length) rates.push("étapes non retrouvées : " + manquees.map((c) => `[${c.join(", ")}]`).join(" "));
    part *= 1 - manquees.length / cles.length;
  }
  return { part, ok: dedans, rates };
}

// ----- valeurs tolérées (*_acceptees) et champs -----
const tolere = (attendu, champ, v) => [attendu[champ], ...(attendu[champ + "_acceptees"] || [])].some((x) => (v ?? null) === (x ?? null) || (x != null && v != null && norme(x) === norme(v)));
function champOk(attendu, champ, v) {
  if (tolere(attendu, champ, v)) return true;
  if (champ === "portions" && attendu.portions == null) return null; // la source ne dit rien et l'appli met 4 par défaut : non jugé
  if (champ !== "titre") return false;
  // titre : au moins la moitié des mots d'un titre accepté
  const t = mots(v);
  return [attendu.titre, ...(attendu.titre_acceptees || [])].some((x) => { const m = mots(x); return m.length > 0 && m.filter((w) => t.includes(w)).length >= m.length / 2; });
}

const lignesDe = (r) => (r.ingredients || []).flatMap((g) => g.items || []).filter((x) => String(x.nom || "").trim());
const cle = (a) => mots(a.nom).join(" ") + "|" + unite(a.unite)[0];
const somme = (l) => l.every((x) => nombre(x.q) != null) ? l.reduce((s, x) => s + nombre(x.q) * unite(x.unite)[1], 0) : null;

// une même denrée en une ou deux lignes (« huile de sésame » 4 cl + 3 cl ou 7 cl ; 2 × 200 g de sucre ou 400 g) : accepté si la somme est juste
function regroupe(attendus, items) {
  let a = [...attendus], x = [...items];
  for (const k of new Set(a.map(cle))) {
    const meme = a.filter((v) => cle(v) === k);
    if (meme.length > 1) {
      const eux = x.filter((v) => exact(meme[0], v)), total = somme(meme);
      if (eux.length === 1 && total != null && Math.abs((somme(eux) ?? NaN) - total) < 1e-6) {
        a = a.filter((v) => !meme.includes(v));
        a.push({ ...meme[0], q: total / unite(meme[0].unite)[1], principal: meme.some((v) => v.principal) });
      }
    } else {
      const eux = x.filter((v) => exact(meme[0], v)), q = nombre(meme[0].q);
      if (eux.length > 1 && q != null && Math.abs((somme(eux) ?? NaN) - q * unite(meme[0].unite)[1]) < 1e-6 && eux.every((v) => unite(v.unite)[0] === unite(meme[0].unite)[0])) {
        x = x.filter((v) => !eux.includes(v));
        x.push({ ...eux[0], q, unite: meme[0].unite });
      }
    }
  }
  return { a, x };
}

// note d'UNE recette rendue face à UNE recette attendue
function juger(attendu, r, source) {
  const { a: attendus, x: items } = regroupe(attendu.ingredients || [], lignesDe(r));
  // d'abord les noms identiques (à quantité juste de préférence), ensuite les noms proches, pour ne pas voler la ligne d'un autre
  const libres = [...items], paires = new Map(), juste = (a, x) => { const c = compare(a, x); return c.qte && c.unite; };
  for (const essai of [(a, x) => exact(a, x) && juste(a, x), exact, (a, x) => proche(a, x) && juste(a, x), proche]) for (const a of attendus) {
    if (paires.has(a)) continue;
    const i = libres.findIndex((x) => essai(a, x));
    if (i >= 0) paires.set(a, libres.splice(i, 1)[0]);
  }
  const n = noteRecette({ ...attendu, etapes: nombreEtapes(attendu), ingredients: attendus }, { ...r, ingredients: [{ items }] }, {
    apparier: (a, restants) => restants.indexOf(paires.get(a)),
    memeQte: juste,
    jugeEtapes: () => jugeEtapes(attendu, r, source),
    jugeChamp: (c, v) => champOk(attendu, c, v),
  });

  const graves = [];
  let qtes = 0, unites = 0;
  // principaux = ceux marqués "principal": true
  const marques = attendus.filter((a) => a.principal);
  for (const a of attendus) {
    const x = paires.get(a);
    if (!x) continue;
    const c = compare(a, x);
    if (c.qte) qtes++;
    if (c.unite) unites++;
    // aucun principal marqué : une quantité fausse du simple au double compte pour n'importe quel ingrédient
    if (c.facteur >= 2 - 1e-9 && (a.principal || !marques.length)) graves.push(`quantité fausse (${a.nom} : ${a.q} ${a.unite} → ${x.q} ${x.unite})`);
  }
  for (const a of marques.length ? marques : attendus.slice(0, 1)) if (!paires.has(a)) graves.push(`ingrédient principal manquant (${a.nom})`);
  const temps = {};
  for (const c of ["prepa_min", "cuisson_min"]) if (attendu[c] !== undefined) {
    temps[c] = tolere(attendu, c, r[c]);
    if (!temps[c]) n.rates.push(`${c} : ${r[c] ?? "—"} au lieu de ${attendu[c] ?? "—"}`);
  }
  const aPeuPres = [...paires].filter(([a, x]) => !exact(a, x)).map(([a, x]) => `${a.nom} ≈ ${x.nom}`);
  return { note: n.note, trouves: n.trouves, qtes, unites, total: attendus.length, etapes: n.etapes, etapesOk: jugeEtapes(attendu, r, source).ok, temps, graves, rates: n.rates, aPeuPres };
}

// recettes = recettes nettoyées par le vrai code ; source = texte d'origine ("" pour une photo sans transcription).
// Plusieurs recettes sur la page : attendu.recettes_supplementaires = [{ titre, type, ingredients, etapes }]
export function evalue(attendu, recettes, source = "") {
  const pleines = (recettes || []).filter((r) => r.ingredients?.length || r.etapes?.length);
  const voulues = [attendu, ...(attendu.recettes_supplementaires || [])];
  const src = mots(source);
  const tous = voulues.flatMap((v) => v.ingredients || []);
  const inventes = [...new Set(pleines.flatMap(lignesDe).filter((x) => !tous.some((a) => proche(a, x)) && !dans(mots(x.nom), src)).map((x) => x.nom))];
  if (aucuneRecette(attendu)) return { note: pleines.length ? 0 : 100, inventions: inventes, graves: pleines.length ? ["recette inventée alors qu'il n'y en a pas"] : [], rates: [] };
  if (!pleines.length) return { note: 0, trouves: 0, qtes: 0, unites: 0, total: tous.length, etapes: 0, etapesOk: false, temps: {}, inventions: [], graves: ["recette vide"], rates: [] };

  // chaque recette attendue prend la meilleure recette rendue encore libre ; la note est la moyenne, au poids des ingrédients
  const libres = [...pleines], jugees = [];
  for (const v of voulues) {
    const essais = libres.map((r) => ({ r, j: juger(v, r, source) })).sort((a, b) => b.j.note - a.j.note);
    if (essais.length) { libres.splice(libres.indexOf(essais[0].r), 1); jugees.push(essais[0].j); }
    else jugees.push({ note: 0, trouves: 0, qtes: 0, unites: 0, total: v.ingredients.length, etapes: 0, etapesOk: false, temps: {}, graves: [`recette manquante (${v.titre})`], rates: [], aPeuPres: [] });
  }
  const poids = voulues.map((v) => v.ingredients.length), tot = (k) => jugees.reduce((s, j) => s + j[k], 0);
  const note = Math.round(jugees.reduce((s, j, i) => s + j.note * poids[i], 0) / poids.reduce((a, b) => a + b, 0));
  return { note, trouves: tot("trouves"), qtes: tot("qtes"), unites: tot("unites"), total: tot("total"), etapes: tot("etapes"), etapesOk: jugees.every((j) => j.etapesOk), temps: jugees[0].temps, inventions: inventes,
    graves: jugees.flatMap((j) => j.graves), rates: jugees.flatMap((j) => j.rates), aPeuPres: jugees.flatMap((j) => j.aPeuPres) };
}
