// COMPARATIF DES MODÈLES sur de vraies recettes. COÛTE DES APPELS À L'IA : rien ne part sans --oui.
//
//   ESSAI_CLE=... node tests/lecture/comparatif.mjs <dossier des cas>          affiche le nombre d'appels, sans rien envoyer
//   ESSAI_CLE=... node tests/lecture/comparatif.mjs <dossier des cas> --oui    lance (reprend où il s'était arrêté)
//   node tests/lecture/comparatif.mjs <dossier des cas> --rejouer              renote les réponses enregistrées, aucun appel
//   --sans-reflexion : l'IA répond sans réfléchir avant (Haiku seulement)
//   options : --passages 2  --modeles a,b  --effort medium  --sortie <dossier>  --url <adresse>
//
// Les cas et les réponses restent HORS du dépôt (il est public). Un cas = un dossier avec :
//   source.json  { "genre": "lien" | "photo" | "texte", "url"?, "texte"?, "images"?: ["p1.jpg"], "livre"?, "langue"? }
//                lien : "texte" = la légende ou le texte de la page (rien n'est téléchargé)
//                photo : JPEG de 1568 px au plus (comme les envoie l'appli), déjà dans le bon sens, 4 au plus, 5 Mo au total ;
//                        "texte" facultatif = transcription de la page, pour mieux repérer les inventions
//   attendu.json { "titre", "type", "portions", "etapes": nombre ou { "nombre", "mots_cles": [[...]] }, "prepa_min"?, "cuisson_min"?,
//                  "ingredients": [{ "q", "unite", "nom", "principal"?: true, "autres"?: ["autre nom accepté"] }],
//                  "recettes_supplementaires"?: [{ "titre", "type", "ingredients", "etapes" }] }
//                "etapes_acceptees": [min, max] ; les autres "..._acceptees" (champ ou ingrédient) : liste de valeurs tolérées.
//                Aucune recette à trouver : "aucune": true, ou "ingredients": [] avec 0 étape
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve, dirname, sep } from "node:path";
import { createHash } from "node:crypto";
import { chargeServeur, chargeLectureAppli } from "./moteur.mjs";
import { evalue, aucuneRecette, nombreEtapes } from "./note.mjs";

// Prix en dollars par million de jetons — tarifs Anthropic vérifiés le 26/12/2026 (https://www.anthropic.com/pricing)
const PRIX = {
  "claude-haiku-5-5": { entree: 0.10, sortie: 0.50, ecriture_cache: 0.125, lecture_cache: 0.01 }, // vérifié 26/12 (prompts ≤ 100 000 jetons)
  "claude-sonnet-5-6": { entree: 2, sortie: 10, ecriture_cache: 2.5, lecture_cache: 0.10 }, // vérifié 26/12
  "claude-opus-5-6": { entree: 4, sortie: 20, ecriture_cache: 5, lecture_cache: 0.20 }, // vérifié 26/12
};
const URL_FN = "https://vvxkkqcmjrwytagbxdfg.supabase.co/functions/v1/mijonote";
const APIKEY = "sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo"; // clé publique, la même que dans l'appli
const ATTENTE_PESEE_MS = 10_000; // comme lire.ts : au-delà, l'utilisateur n'attend plus la pesée
const EN_MEME_TEMPS = 3;

const args = process.argv.slice(2);
const stop = (m) => { console.error(m); process.exit(1); };
const AVEC_VALEUR = ["--passages", "--modeles", "--effort", "--sortie", "--url"], SANS_VALEUR = ["--oui", "--rejouer", "--sans-reflexion"];
const opt = {}, libres = [];
for (let i = 0; i < args.length; i++) {
  if (AVEC_VALEUR.includes(args[i])) opt[args[i]] = args[++i];
  else if (SANS_VALEUR.includes(args[i])) opt[args[i]] = true;
  else if (args[i].startsWith("--")) stop("Option inconnue : " + args[i]);
  else libres.push(args[i]);
}
if (libres.length !== 1) stop("Usage : node tests/lecture/comparatif.mjs <dossier des cas> [--oui | --rejouer]");
const dossier = resolve(libres[0]), sortie = resolve(opt["--sortie"] || join(dirname(dossier), "resultats"));
const depot = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
for (const d of [dossier, sortie]) if ((d + sep).startsWith(depot + sep)) stop(`Refusé : ${d} est dans le dépôt, qui est public.`);
const passages = Number(opt["--passages"] ?? 2);
if (!Number.isInteger(passages) || passages < 1) stop("--passages : un nombre entier à partir de 1.");
const modeles = opt["--modeles"] ? opt["--modeles"].split(",") : Object.keys(PRIX);
for (const m of modeles) if (!PRIX[m]) stop("Modèle inconnu : " + m);
const effort = opt["--effort"] || "medium";
if (!["low", "medium", "high"].includes(effort)) stop("--effort : low, medium ou high.");
const rejouer = !!opt["--rejouer"];

// ---------- les cas et leur consigne exacte ----------
const serveur = await chargeServeur(), appli = await chargeLectureAppli();

function image(chemin) {
  const b = readFileSync(chemin);
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error(`${chemin} : il faut un JPEG`);
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) break;
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      const cote = Math.max(b.readUInt16BE(i + 5), b.readUInt16BE(i + 7));
      if (cote > 1568) throw new Error(`${chemin} : ${cote} px, l'appli réduit à 1568 px au plus`);
      return { type: "image/jpeg", data: b.toString("base64"), octets: b.length };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`${chemin} : JPEG illisible`);
}

async function prepare(nom) {
  const d = join(dossier, nom);
  const source = JSON.parse(readFileSync(join(d, "source.json"), "utf8"));
  const attendu = JSON.parse(readFileSync(join(d, "attendu.json"), "utf8"));
  if (!aucuneRecette(attendu)) for (const r of [attendu, ...(attendu.recettes_supplementaires || [])])
    if (!(r.ingredients?.length && Number.isInteger(nombreEtapes(r)))) throw new Error('attendu.json : ingredients et etapes (un nombre, ou { "nombre", "mots_cles" }) obligatoires');
  const { genre, langue = "fr" } = source, en = langue === "en", texte = String(source.texte || "").trim();
  const c = { nom, genre, en, attendu, source: texte, demandes: {}, images: [] };
  if (genre === "lien") {
    // le chemin du serveur (« Partager ») : lien nettoyé, carnet vide, recette sans les pesées + pesées en parallèle
    const url = serveur.lienDe(String(source.url || "")).url, plat = url ? serveur.platformOf(url) : "";
    if (!texte) throw new Error('genre "lien" : "texte" (légende ou texte de la page) obligatoire');
    c.demandes = { recette: serveur.consigne(url, plat, texte, "", en, serveur.SCHEMA_SANS), pesee: serveur.consigneNutri(url, plat, texte, en) };
  } else if (genre === "texte" || genre === "photo") {
    if (genre === "photo") {
      const f = source.images || [];
      if (!f.length || f.length > 4) throw new Error("photo : de 1 à 4 images (au-delà, l'appli lit par lots, non reproduit ici)");
      c.images = f.map((n) => image(join(d, n)));
      if (c.images.reduce((s, i) => s + i.octets, 0) > 5 * 1024 * 1024) throw new Error("images : 5 Mo au total au plus");
      c.images = c.images.map(({ type, data }) => ({ type, data }));
    } else if (!texte) throw new Error('genre "texte" : "texte" obligatoire');
    c.entreeAppli = { genre, texte, images: c.images.length, livre: source.livre || "", langue };
    c.demandes = { recette: (await appli(c.entreeAppli)).consigne };
    if (c.demandes.recette.length > 30000) throw new Error("consigne de plus de 30 000 caractères : l'appli la refuserait");
  } else throw new Error('source.json : "genre" doit être "lien", "photo" ou "texte"');
  c.empreinte = createHash("sha256").update(JSON.stringify([c.demandes, c.images])).digest("hex").slice(0, 16);
  return c;
}

if (!existsSync(dossier)) stop("Dossier introuvable : " + dossier);
const cas = [], mauvais = [];
for (const nom of readdirSync(dossier).filter((n) => statSync(join(dossier, n)).isDirectory()).sort())
  try { cas.push(await prepare(nom)); } catch (e) { mauvais.push(`- ${nom} : ${e.message}`); }
if (mauvais.length) stop("Cas à corriger (rien n'a été envoyé) :\n" + mauvais.join("\n"));
if (!cas.length) stop("Aucun cas dans " + dossier);

// ---------- les appels ----------
const fichier = (m, p, c) => join(sortie, m, String(p), c.nom + ".json");
const lit = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const complet = (e, c) => e && e.empreinte === c.empreinte && e.effort === effort && Object.keys(c.demandes).every((k) => e.appels?.[k] && !e.appels[k].erreur);
const taches = [];
for (let p = 1; p <= passages; p++) for (const c of cas) for (const m of modeles) taches.push({ m, p, c });

if (!rejouer) {
  const aFaire = taches.filter((t) => !complet(lit(fichier(t.m, t.p, t.c)), t.c));
  const n = aFaire.reduce((s, t) => s + Object.keys(t.c.demandes).length, 0);
  console.log(`${cas.length} cas (${cas.filter((c) => c.genre === "lien").length} lien, ${cas.filter((c) => c.genre === "photo").length} photo, ${cas.filter((c) => c.genre === "texte").length} texte) × ${modeles.length} modèle(s) × ${passages} passage(s), effort ${effort}.`);
  console.log(`Appels à l'IA prévus : ${n}` + (aFaire.length < taches.length ? ` (${taches.length - aFaire.length} lecture(s) déjà enregistrée(s))` : ""));
  if (n > 60) console.log("Attention : le serveur accepte 60 essais par jour et par adresse. Il faudra relancer la même commande les jours suivants.");
  if (n && !opt["--oui"]) { console.log("Rien n'a été envoyé. Relancer avec --oui pour lancer."); process.exit(0); }
  const cle = process.env.ESSAI_CLE;
  if (n && !cle) stop("Il faut la clé d'essai dans la variable ESSAI_CLE.");

  let arret = "", enCours = 0;
  const file = [];
  const creneau = async (fn) => {
    while (enCours >= EN_MEME_TEMPS) await new Promise((ok) => file.push(ok));
    enCours++;
    try { return await fn(); } finally { enCours--; file.shift()?.(); }
  };
  const appel = (c, m, demande, images) => creneau(async () => {
    if (arret) return null;
    const t0 = Date.now();
    try {
      const r = await fetch(opt["--url"] || URL_FN, {
        method: "POST", signal: AbortSignal.timeout(150_000),
        headers: { "content-type": "application/json", apikey: APIKEY },
        body: JSON.stringify({ action: "essai", cle, brut: true, modele: m, effort, ...(opt["--sans-reflexion"] ? { reflexion: false } : {}), consigne: demande, ...(images.length ? { images } : {}) }),
      });
      const o = await r.json().catch(() => ({}));
      if (r.status === 404) arret = "clé refusée (ou nouvelle version du serveur pas encore en ligne)";
      if (r.status === 429) arret = "limite du jour atteinte : relancer la même commande demain";
      if (!r.ok) return { erreur: `${r.status} ${o.error || ""}`.trim(), ms: Date.now() - t0 };
      // l'ancienne version du serveur ignore « brut » et répond autre chose : on s'arrête tout de suite
      if (typeof o.texte !== "string") { arret = "le serveur ne connaît pas le mode brut (pas encore déployé ?)"; return { erreur: arret }; }
      return o;
    } catch (e) { return { erreur: e.message, ms: Date.now() - t0 }; }
  });
  let faits = 0;
  await Promise.all(aFaire.map(async ({ m, p, c }) => {
    const noms = Object.keys(c.demandes);
    const rep = await Promise.all(noms.map((k) => appel(c, m, c.demandes[k], k === "recette" ? c.images : [])));
    if (rep.every((x) => !x)) return; // arrêté avant d'envoyer
    const f = fichier(m, p, c);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify({ cas: c.nom, genre: c.genre, modele: m, effort, passage: p, empreinte: c.empreinte, appels: Object.fromEntries(noms.map((k, i) => [k, rep[i] || { erreur: "non envoyé" }])) }, null, 1));
    console.log(`${++faits}/${aFaire.length} ${m} passage ${p} ${c.nom}` + rep.map((x) => x?.erreur ? ` — ÉCHEC ${x.erreur}` : "").join(""));
  }));
  if (arret) console.error("\nArrêt : " + arret);
}

// ---------- les notes ----------
function cout(m, u = {}) {
  const p = PRIX[m];
  return ((u.input_tokens || 0) * p.entree + (u.output_tokens || 0) * p.sortie + (u.cache_creation_input_tokens || 0) * p.ecriture_cache + (u.cache_read_input_tokens || 0) * p.lecture_cache) / 1e6;
}
const utilisable = (a) => a && !a.erreur && a.fin !== "max_tokens" && a.fin !== "refusal" && String(a.texte || "").trim();
async function recettesDe(c, e) {
  const r = e.appels.recette;
  if (!utilisable(r)) throw new Error(r?.erreur || (r?.fin === "max_tokens" ? "réponse coupée" : r?.fin === "refusal" ? "refus" : "réponse vide"));
  if (c.genre !== "lien") {
    const o = await appli(c.entreeAppli, r.texte);
    if (o.erreur && !o.recettes.length && !/^(Aucune recette|No recipe)/.test(o.erreur)) throw new Error("réponse illisible (" + o.erreur + ")");
    return o.recettes;
  }
  let o;
  try { o = serveur.parseJ(r.texte); } catch (err) {
    // page sans recette : une réponse en clair qui le dit est une bonne réponse
    if (aucuneRecette(c.attendu) && /(aucune|pas de) recette|no recipe/i.test(r.texte)) return [];
    throw err;
  }
  if (utilisable(e.appels.pesee)) try { serveur.fusion(o, serveur.parseJ(e.appels.pesee.texte)); } catch { /* sans pesée, comme le serveur */ }
  return (o?.recettes || []).map((x) => serveur.clean(x, new Set(), c.en));
}

const lignes = [];
let manquants = 0;
for (const { m, p, c } of taches) {
  const e = lit(fichier(m, p, c));
  if (!e || Object.values(e.appels).some((a) => a.erreur === "non envoyé")) { manquants++; continue; }
  if (e.empreinte !== c.empreinte) console.log(`Attention : ${c.nom} (${m}, passage ${p}) a été lu avec une autre consigne ou d'autres images.`);
  const rep = Object.values(e.appels), pesee = e.appels.pesee;
  let res;
  try { res = evalue(c.attendu, await recettesDe(c, e), c.source); } catch (err) { res = { note: 0, inventions: [], graves: ["plantage : " + err.message], rates: [] }; }
  const ms = e.appels.recette.ms == null ? null : pesee?.ms == null ? e.appels.recette.ms : Math.max(e.appels.recette.ms, Math.min(pesee.ms, e.appels.recette.ms + ATTENTE_PESEE_MS));
  lignes.push({ modele: m, passage: p, cas: c.nom, genre: c.genre, effort: e.effort, ...res, ms, cout: rep.reduce((s, a) => s + cout(m, a.usage), 0) });
}
if (!lignes.length) stop("Aucune réponse enregistrée dans " + sortie);

const moy = (t) => t.length ? t.reduce((a, b) => a + b, 0) / t.length : 0;
const un = (v) => Math.round(v * 10) / 10;
const mediane = (t) => { const s = [...t].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
const pct = (l, champ) => { const x = l.filter((v) => v.total); const t = x.reduce((s, v) => s + v.total, 0); return t ? Math.round(100 * x.reduce((s, v) => s + v[champ], 0) / t) + " %" : "—"; };
const bilan = modeles.map((m) => {
  const l = lignes.filter((x) => x.modele === m);
  if (!l.length) return null;
  const parCas = cas.map((c) => l.filter((x) => x.cas === c.nom).map((x) => x.note)).filter((n) => n.length > 1);
  const temps = l.flatMap((x) => Object.values(x.temps || {}));
  const durees = l.map((x) => x.ms).filter((x) => x != null);
  const etapes = l.filter((x) => x.etapesOk != null);
  return {
    modele: m, lectures: l.length, note: un(moy(l.map((x) => x.note))),
    ecart_passages: parCas.length ? un(moy(parCas.map((n) => Math.max(...n) - Math.min(...n)))) : null,
    cas_instables: parCas.filter((n) => Math.max(...n) !== Math.min(...n)).length,
    ingredients: pct(l, "trouves"), quantites: pct(l, "qtes"), unites: pct(l, "unites"),
    etapes_exactes: etapes.length ? `${etapes.filter((x) => x.etapesOk).length}/${etapes.length}` : "—",
    temps_exacts: temps.length ? `${temps.filter(Boolean).length}/${temps.length}` : "—",
    temps_median_s: un(mediane(durees) / 1000), temps_max_s: un(Math.max(0, ...durees) / 1000),
    cout_total: +l.reduce((s, x) => s + x.cout, 0).toFixed(5), cout_par_recette: +moy(l.map((x) => x.cout)).toFixed(5),
    inventions: l.reduce((s, x) => s + x.inventions.length, 0), erreurs_graves: l.reduce((s, x) => s + x.graves.length, 0),
  };
}).filter(Boolean);

const TITRES = { lectures: "Lectures", note: "Note moyenne /100", ecart_passages: "Écart entre passages (points)", cas_instables: "Cas qui changent de note", ingredients: "Ingrédients trouvés", quantites: "Quantités exactes", unites: "Unités exactes", etapes_exactes: "Nombre d'étapes accepté", temps_exacts: "Temps prépa/cuisson acceptés", temps_median_s: "Temps médian (s)", temps_max_s: "Temps max (s)", cout_total: "Coût total ($)", cout_par_recette: "Coût par recette ($)", inventions: "Inventions", erreurs_graves: "Erreurs graves" };
console.log("\n" + "".padEnd(32) + bilan.map((b) => b.modele.padEnd(20)).join(""));
for (const [k, t] of Object.entries(TITRES)) console.log(t.padEnd(32) + bilan.map((b) => String(b[k] ?? "—").padEnd(20)).join(""));
const alertes = lignes.filter((x) => x.graves.length || x.inventions.length);
if (alertes.length) console.log("\nÀ relire :\n" + alertes.map((x) => `- ${x.modele} p${x.passage} ${x.cas} : ${[...x.graves, ...(x.inventions.length ? ["inventé : " + x.inventions.join(", ")] : [])].join(" ; ")}`).join("\n"));
if (manquants) console.log(`\nINCOMPLET : ${manquants} lecture(s) manquante(s) sur ${taches.length} ; les modèles ne sont pas encore comparables.`);
mkdirSync(sortie, { recursive: true });
writeFileSync(join(sortie, "resultats.json"), JSON.stringify({ date: new Date().toISOString(), prix_a_verifier: PRIX, manquants, bilan, lectures: lignes }, null, 1));
console.log("\nDétail : " + join(sortie, "resultats.json"));
