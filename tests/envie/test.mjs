// « Envie » : la consigne envoyée à l'IA suit la demande, pas l'objectif du profil. Aucun appel à l'IA. Lancer : node tests/envie/test.mjs
// Cas de départ (Tullio, 02/01/2027) : « Un dessert sucré aux notes de caramel » avec l'objectif « Prendre du muscle » → « aucun dessert adapté ».
import fs from "node:fs";
const s = fs.readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("introuvable : " + a); return s.slice(i, j); };
const faire = (gouts, accord = true, st = {}) => new Function("gouts", "accord", "st", `const L=f=>f,arr=a=>Array.isArray(a)?a:[],SCHEMA="",ls={get:()=>accord};
  ${s.match(/^const norm=.*$/m)[0]}\n${bloc("const DIETS=", "let gouts=")}\n${bloc("const goutsIA=", "/* ---------- idée du jour")}
  ${bloc("function consigneEnvie(", "async function ask(){")}\nreturn {consigneEnvie,objectifLine,envieObj};`)(gouts, accord, st);
let n = 0, ko = 0;
const ok = (v, quoi) => { n++; if (!v) { ko++; console.log("KO", quoi); } };
const P = { objectif: "muscle", regime: "vegetarien", allergies: ["arachide"], pasAime: "coriandre" }, m = faire(P);
for (const q of ["Un dessert sucré aux notes de caramel", "Réconfortant et prêt en 30 min", "des pâtes", "un gâteau aux pommes", "petits pois et poisson", "A sweet dessert with caramel notes", "des légumes de saison"]) {
  const c = m.consigneEnvie(q);
  ok(c.includes(`Sa demande : « ${q} »`), "demande absente : " + q);
  ok(!/muscle/i.test(c), "l'objectif part avec : " + q);
  ok(/Végétarien/.test(c) && /Arachide/.test(c) && /coriandre/.test(c), "régime, allergies ou « n'aime pas » perdus : " + q);
}
// bouton « Mon objectif » éteint : même une demande de sport ne l'emporte pas ; allumé : il suit, la demande passant toujours en premier
for (const q of ["Protéiné pour après la séance", "Un dessert sucré aux notes de caramel"]) {
  ok(!/Prendre du muscle/.test(m.consigneEnvie(q)), "bouton éteint, l'objectif part : " + q);
  const c = m.consigneEnvie(q, "tout", "muscle");
  ok(/respecter son objectif : Prendre du muscle \(le plus de protéines/.test(c) && /Sa demande passe en premier/.test(c) && /garde quand même les plus proches/.test(c), "bouton allumé : " + q);
  ok(!/STRICTEMENT[^\n]*muscle/.test(c) && !/n'y ajoute aucun critère/.test(c), "consignes contraires : " + q);
}
for (const o of ["minceur", "perf"]) ok(!/undefined/.test(m.consigneEnvie("un plat", "tout", o)), "repère manquant : " + o);
// quand l'objectif part-il ? (accueil seulement, bouton allumé, accord donné, objectif choisi)
const obj = (st, g, acc) => faire(g, acc, st).envieObj();
ok(obj({ view: "lib", eobj: true }, P, true) === "muscle", "allumé avec accord");
ok(obj({ view: "lib", eobj: false }, P, true) === "" && obj({ view: "lib", eobj: true }, P, false) === "" && obj({ view: "lib", eobj: true }, {}, true) === "" && obj({ view: "ask", eobj: true }, P, true) === "", "éteint, sans accord, sans objectif ou hors accueil");
ok(/jamais de salé/.test(m.consigneEnvie("un goûter", "sucré")), "filtre Sucré");
ok(!/STRICTEMENT|objectif de fond/.test(faire(P, false).consigneEnvie("protéiné") + faire(P, false).objectifLine()), "sans accord, aucun goût ne part");
ok(faire({}).objectifLine() === "", "sans objectif, rien");
ok(/n'écarte aucune recette/.test(m.objectifLine()), "frigo : l'objectif départage seulement");
console.log(`${n - ko}/${n} vérifications bonnes`);
process.exit(ko ? 1 : 0);
