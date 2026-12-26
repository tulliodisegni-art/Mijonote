// Banc d'essai de la lecture des recettes : rejoue les réponses d'IA enregistrées dans le vrai code. Coût : zéro.
//   node tests/lecture/test.mjs              compare au seuil (code 1 si ça baisse)
//   node tests/lecture/test.mjs --maj-seuil  enregistre les notes actuelles comme nouveau seuil
//   node tests/lecture/test.mjs --dossier <dossier> --sans-seuil   note d'autres réponses (essai réel)
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { chargeServeur, chargeAppli, rejoue } from "./moteur.mjs";
import { noteRecette } from "./note.mjs";

const ici = fileURLToPath(new URL(".", import.meta.url));
const args = process.argv.slice(2);
const dossier = args.includes("--dossier") ? resolve(args[args.indexOf("--dossier") + 1]) : join(ici, "cas");
const fichierSeuil = join(ici, "seuil.json");
const serveur = await chargeServeur(), appli = await chargeAppli();

// Même réponse enregistrée, nettoyée par l'appli et par le serveur : les différences (information, hors note)
function ecartsAppli(cas) {
  const en = cas.entree.langue === "en", cleanApp = appli(en), ecarts = new Set();
  for (const t of [...cas.reponses.claude.filter((c) => c.stop !== "max_tokens").map((c) => c.texte), cas.reponses.gemini]) {
    let o; try { o = serveur.parseJ(t); } catch { continue; }
    for (const brut of o?.recettes || []) {
      const vue = (r) => ({ titre: r.titre, portions: r.portions, ingredients: r.ingredients, etapes: r.etapes.length, temps: [r.prepa_min, r.cuisson_min, r.repos_min] });
      let a, s;
      try { a = vue(cleanApp(brut)); s = vue(serveur.clean(brut, new Set(), en)); } catch (e) { ecarts.add("plantage : " + e.message); continue; }
      for (const k of Object.keys(s)) if (JSON.stringify(a[k]) !== JSON.stringify(s[k])) ecarts.add(`${k} : appli ${JSON.stringify(a[k])} / serveur ${JSON.stringify(s[k])}`);
    }
  }
  return [...ecarts];
}

const lignes = [];
for (const f of readdirSync(dossier).filter((f) => f.endsWith(".json") && f !== "bilan.json").sort()) {
  const id = f.slice(0, -5);
  let res, cas;
  try {
    cas = JSON.parse(readFileSync(join(dossier, f), "utf8"));
    const etat = await rejoue(serveur, cas);
    const r = etat.fin?.resultat || {}, ids = r.ids || [];
    const appels = etat.appels.claude + etat.appels.pesee + etat.appels.gemini;
    const objet = JSON.stringify([...etat.fiches.values(), r]).includes("[object Object]");
    const echec = String(r.erreur || "").startsWith("La lecture n'a pas marché");
    const a = cas.attendu;
    if (a.aucune) {
      const rates = [];
      if (ids.length) rates.push("une recette a été rangée");
      else if (echec) rates.push("message d'échec « la lecture n'a pas marché » au lieu de « pas de recette »");
      res = { id, note: ids.length ? 0 : echec ? 50 : 100, ing: "—", qte: "—", etapes: "—", appels, rates };
    } else {
      const n = noteRecette(a, etat.fiches.get(ids[0]));
      if (a.recettes && ids.length !== a.recettes) { n.rates.push(`${ids.length} recette(s) au lieu de ${a.recettes}`); n.note = Math.max(0, n.note - 20); }
      if (echec || !ids.length) n.rates.unshift("aucune recette rangée : " + (r.erreur || "?"));
      res = { id, note: echec || !ids.length ? 0 : n.note, ing: `${n.trouves}/${n.total}`, qte: `${n.exacts}/${n.total}`, etapes: `${n.etapes}/${a.etapes}`, appels, rates: n.rates };
    }
    if (objet) { res.note = 0; res.rates.unshift("« [object Object] » dans la recette"); }
    res.objet = objet; res.appli = ecartsAppli(cas);
  } catch (e) {
    res = { id, note: 0, ing: "—", qte: "—", etapes: "—", appels: 0, plantage: true, rates: ["plantage : " + e.message], appli: [] };
  }
  lignes.push(res);
}
if (!lignes.length) { console.error("Aucun cas dans " + dossier); process.exit(1); }

const global = Math.round(10 * lignes.reduce((s, l) => s + l.note, 0) / lignes.length) / 10;
const col = (v, n) => String(v).padEnd(n);
console.log(col("Cas", 40) + col("Note", 6) + col("Ingréd.", 9) + col("Quantités", 11) + col("Étapes", 8) + "Appels IA");
console.log("-".repeat(83));
for (const l of lignes) console.log(col(l.id, 40) + col(l.note, 6) + col(l.ing, 9) + col(l.qte, 11) + col(l.etapes, 8) + l.appels);
console.log("-".repeat(83));
console.log(`Note globale : ${global} / 100 (${lignes.length} cas, ${lignes.filter((l) => l.note === 100).length} parfaits)`);
console.log(`« [object Object] » : ${lignes.filter((l) => l.objet).length} · plantages : ${lignes.filter((l) => l.plantage).length}`);
const detail = lignes.filter((l) => l.rates.length);
if (detail.length) console.log("\nCe qui manque :\n" + detail.map((l) => `- ${l.id} : ${l.rates.join(" ; ")}`).join("\n"));
const diff = lignes.filter((l) => l.appli.length);
console.log("\nAppli et serveur (même réponse nettoyée des deux côtés, hors note) : " + (diff.length ? "" : "identiques"));
for (const l of diff) console.log(`- ${l.id} : ${l.appli.join(" ; ").slice(0, 300)}`);

if (args.includes("--sans-seuil")) process.exit(0);
if (args.includes("--maj-seuil")) {
  writeFileSync(fichierSeuil, JSON.stringify({ global, cas: Object.fromEntries(lignes.map((l) => [l.id, { note: l.note, appels: l.appels }])) }, null, 1) + "\n");
  console.log("\nSeuil enregistré dans " + fichierSeuil);
  process.exit(0);
}
if (!existsSync(fichierSeuil)) { console.error("\nPas de seuil enregistré : lancer avec --maj-seuil."); process.exit(1); }
const seuil = JSON.parse(readFileSync(fichierSeuil, "utf8"));
const baisses = [];
if (global < seuil.global) baisses.push(`note globale ${global} < seuil ${seuil.global}`);
for (const [id, s] of Object.entries(seuil.cas)) {
  const l = lignes.find((l) => l.id === id);
  if (!l) baisses.push(`${id} : cas disparu`);
  else {
    if (l.note < s.note) baisses.push(`${id} : note ${l.note} < ${s.note}`);
    if (l.appels > s.appels) baisses.push(`${id} : ${l.appels} appels IA au lieu de ${s.appels} (coût en hausse)`);
  }
}
if (baisses.length) { console.error("\nÉCHEC\n" + baisses.map((b) => "- " + b).join("\n")); process.exit(1); }
console.log(`\nOK : rien n'a baissé (seuil global ${seuil.global}).`);
