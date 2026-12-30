// Mots difficiles à lire (recettes manuscrites) : la réponse va au bon endroit, et nulle part ailleurs.
// Les vraies fonctions de src/mijonote.html, sans navigateur ni appel à une IA.   node tests/doutes/test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error("introuvable : " + a); return html.slice(i, j); };
const code = [bloc("function txtItem(x){", "// Une ligne d'ingrédient"), bloc("const norm=s=>", "\n"), bloc("const EDIT_FRAC=", "const editLine="),
  bloc("function fixUse(", "const editIngHTML="), bloc("function fixTexte(", "function readEditContent("), bloc("const CHK_RX=", "const chkListe="),
  bloc("/* ---------- mots difficiles à lire", "function doutesHTML(")].join("\n");
const M = new Function(`const arr=a=>Array.isArray(a)?a:[],EN=()=>false,L=fr=>fr,uL=u=>u,fmtQ=(q)=>q==null?"":String(q).replace(".",",");${code}
return {cleanDoutes,doutesDe,poseDoutes,repondDoute};`)();

const ing = (q, unite, nom, note = "") => ({ q, unite, nom, note });
const recette = () => ({ titre: "Roulé", resume: "", miseEnPlace: ["Peser 800 g de farine"], materiel: [], astuces: [], cuisson_min: 9,
  ingredients: [{ groupe: "Pâte", items: [ing(800, "g", "farine"), ing(140, "g", "sucre"), ing(1, "c. à s.", "sucre"), ing(10, "g", "levure"), ing(10, "g", "sel")] }, { groupe: "Garniture", items: [ing(null, "", "amandes effilées")] }],
  etapes: [{ titre: "Pâte", texte: "Mélanger 800 g de farine, 140 g de sucre. Si besoin, ajouter un peu de sucre.", ingredients: ["800 g de farine", "10 g de levure"], duree_min: null },
    { titre: "Garnir", texte: "Amandes effilées dessus, avec le reste d'amandes effilées. (mot illisible) puis cuire 9 min.", ingredients: ["amandes effilées"], duree_min: 9 }] });
const pose = (...d) => M.poseDoutes(recette(), d);
let n = 0; const essai = (nom, f) => { f(); console.log(`  ✓ ${++n}. ${nom}`); };

essai("un mot est remplacé partout, avec sa majuscule et « de » / « d' »", () => {
  const r = pose({ lu: "amandes effilées", choix: ["amandes effilées", "noix"], ingredient: "amandes effilées", ou: "garniture" });
  const { data } = M.repondDoute(r, M.doutesDe(r)[0], "noix");
  assert.equal(data.ingredients[1].items[0].nom, "noix");
  assert.match(data.etapes[1].texte, /^Noix dessus, avec le reste de noix\./);
  assert.deepEqual([data.etapes[1].ingredients, data.doutes], [["noix"], []]);
});
essai("une quantité change l'ingrédient et « 800 g de farine » dans les étapes, rien d'autre", () => {
  const r = pose({ lu: "800 g", choix: ["800 g", "500 g"], ingredient: "farine" });
  const { data, aVoir } = M.repondDoute(r, M.doutesDe(r)[0], "500 g");
  assert.equal(data.ingredients[0].items[0].q, 500); assert.equal(data.ingredients[0].items[1].q, 140);
  assert.match(data.etapes[0].texte, /^Mélanger 500 g de farine, 140 g de sucre/); assert.equal(aVoir, false);
  assert.equal(data.miseEnPlace[0], "Peser 500 g de farine"); assert.equal(data.etapes[0].ingredients[0], "500 g de farine");
});
essai("« 500 » tout seul garde l'unité, « beaucoup » est refusé", () => {
  const r = pose({ lu: "10 g", choix: ["10 g", "40 g"], ingredient: "levure" }), d = M.doutesDe(r)[0];
  const x = M.repondDoute(r, d, "40").data.ingredients[0].items;
  assert.deepEqual([x[3].q, x[3].unite, x[4].q], [40, "g", 10]); assert.equal(M.repondDoute(r, d, "beaucoup"), null);
});
essai("« 1 » + « sachet de levure » devient « 1 cuillère » + « levure »", () => {
  const r = recette(); r.ingredients[0].items[3] = ing(1, "", "sachet de levure"); r.etapes[0].texte = "Ajouter 1 sachet de levure.";
  M.poseDoutes(r, [{ lu: "1 sachet", choix: ["1 sachet", "1 cuillère"], ingredient: "sachet de levure" }]);
  const { data } = M.repondDoute(r, M.doutesDe(r)[0], "1 cuillère"), i = data.ingredients[0].items[3];
  assert.deepEqual([i.q, i.unite, i.nom, data.etapes[0].texte], [1, "cuillère", "levure", "Ajouter 1 cuillère de levure."]);
});
essai("« sucre » écrit dans deux ingrédients : pas de question, un point à vérifier", () => {
  const r = pose({ lu: "sucre", choix: ["sucre", "farine"], ingredient: null });
  assert.equal(r.doutes, undefined); assert.match(r.astuces[0], /^À vérifier : j'ai lu « sucre » \(peut-être « farine »\)$/);
});
essai("avec les mots autour, seul cet endroit change", () => {
  const r = pose({ lu: "un peu de sucre", choix: ["un peu de sucre", "un peu de farine"] });
  const { data } = M.repondDoute(r, M.doutesDe(r)[0], "un peu de farine");
  assert.equal(data.etapes[0].texte, "Mélanger 800 g de farine, 140 g de sucre. Si besoin, ajouter un peu de farine."); assert.equal(data.ingredients[0].items[1].nom, "sucre");
});
essai("mot illisible sans proposition : la personne l'écrit", () => {
  const r = pose({ lu: "(mot illisible)", choix: [], ou: "fin" }), d = M.doutesDe(r)[0];
  assert.deepEqual(d.choix, []); assert.match(M.repondDoute(r, d, "Dorer").data.etapes[1].texte, / Dorer puis cuire/);
});
essai("une durée change aussi le minuteur et le temps de cuisson", () => {
  const r = pose({ lu: "9 min", choix: ["9 min", "7 min"] }), { data } = M.repondDoute(r, M.doutesDe(r)[0], "7 min");
  assert.deepEqual([data.etapes[1].duree_min, data.cuisson_min], [7, 7]); assert.match(data.etapes[1].texte, /cuire 7 min/);
});
essai("« c'est ça » ferme la question sans rien changer ; un mot corrigé à la main aussi", () => {
  const r = pose({ lu: "amandes effilées", choix: ["amandes effilées", "noix"], ingredient: "amandes effilées" }), d = M.doutesDe(r)[0];
  assert.deepEqual(M.repondDoute(r, d, "amandes effilées").data, { doutes: [] });
  const t = JSON.parse(JSON.stringify(r).replace(/[aA]mandes effilées/g, "noix")); t.doutes = r.doutes; assert.equal(M.doutesDe(t).length, 0);
});
essai("réponse d'IA de travers : rien ne casse", () => {
  assert.deepEqual(M.cleanDoutes([null, "x", { lu: 3 }, { lu: "a", choix: "b" }, { lu: "a", choix: ["a", "a"] }]), []); assert.deepEqual(M.doutesDe({ doutes: "oui" }), []); assert.deepEqual(M.doutesDe(null), []);
});
console.log("OK");
