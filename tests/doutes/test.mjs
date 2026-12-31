// Mots difficiles à lire (recettes manuscrites) : la réponse va au bon endroit, et nulle part ailleurs.
// Les vraies fonctions de src/mijonote.html, sans navigateur ni appel à une IA.   node tests/doutes/test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error("introuvable : " + a); return html.slice(i, j); };
const code = [bloc("function txtItem(x){", "// Une ligne d'ingrédient"), bloc("const norm=s=>", "\n"), bloc("const normIng=", "\n"), bloc("function qU(", "const UNIT_EN="), bloc("const EDIT_FRAC=", "const editLine="),
  bloc("function fixUse(", "const editIngHTML="), bloc("let etapesAVoir=false;", "function readEditContent("), bloc("const CHK_RX=", "const chkListe="),
  bloc("/* ---------- mots difficiles à lire", "function doutesHTML(")].join("\n");
const M = new Function(`const arr=a=>Array.isArray(a)?a:[],EN=()=>false,L=fr=>fr,uL=u=>u;${code}
return {cleanDoutes,doutesDe,poseDoutes,repondDoute,motReste,fixUse};`)();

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
essai("l'article suit le mot corrigé", () => {
  const mot = (texte, lu, v) => { const r = { titre: "", ingredients: [{ groupe: "", items: [ing(1, "", lu)] }], etapes: [{ titre: "", texte }] };
    M.poseDoutes(r, [{ lu, choix: [lu, v], ingredient: lu }]); return M.repondDoute(r, M.doutesDe(r)[0], v).data.etapes[0].texte; };
  for (const [a, lu, v, b] of [["Fondre le beurre.", "beurre", "huile", "Fondre l'huile."], ["Ajouter du beurre.", "beurre", "huile", "Ajouter de l'huile."], ["L'huile chauffe.", "huile", "beurre", "Le beurre chauffe."],
    ["Broyer la noix.", "noix", "amandes", "Broyer les amandes."], ["Broyer les noix.", "noix", "amandes", "Broyer les amandes."], ["Presser le citron vert.", "citron vert", "orange", "Presser l'orange."], ["Ajouter de la crème au sucre.", "crème", "lait", "Ajouter du lait au sucre."],
    ["Mêler au beurre.", "beurre", "crème", "Mêler à la crème."], ["100 g d'amandes.", "amandes", "noix", "100 g de noix."], ["Prendre un citron.", "citron", "orange", "Prendre une orange."], ["Ajouter le sucre.", "sucre", "gros sel", "Ajouter le gros sel."], ["Verser le jus.", "jus", "coulis", "Verser le coulis."], ["Ajouter le sucre.", "sucre", "cassonade", "Ajouter la cassonade."], ["Ajouter le lait.", "lait", "double crème", "Ajouter la double crème."], ["Mettre le zorglub.", "zorglub", "plic", "Mettre le plic."]]) assert.equal(mot(a, lu, v), b);
});
essai("durées écrites « 45 », « 40 à 45 min », « 1 h 30 » : le minuteur suit", () => {
  const dur = (texte, duree_min, lu, v) => { const r = { titre: "", ingredients: [], cuisson_min: duree_min, etapes: [{ titre: "", texte, duree_min }] };
    M.poseDoutes(r, [{ lu, choix: [lu, v] }]); const x = M.repondDoute(r, M.doutesDe(r)[0], v).data; return [x.etapes[0].duree_min ?? null, x.cuisson_min]; };
  assert.deepEqual(dur("Cuire 45 min.", 45, "45", "35"), [35, 35]); assert.deepEqual(dur("Cuire 40 à 45 min.", 45, "40 à 45 min", "20 à 25 min"), [25, 25]);
  assert.deepEqual(dur("Cuire 1 h 30.", 90, "1 h 30", "1 h"), [60, 60]); assert.equal(dur("Cuire à 180 °C 20 min.", 180, "180", "160")[1], undefined);
});
essai("une quantité sans son ingrédient : trouvé s'il est seul, sinon à vérifier", () => {
  assert.equal(pose({ lu: "800 g", choix: ["800 g", "500 g"] }).doutes[0].ingredient, "farine");
  const r = pose({ lu: "10 g", choix: ["10 g", "40 g"] }); assert.equal(r.doutes, undefined); assert.match(r.astuces[0], /^À vérifier/);
});
essai("zéro et moins refusés, question en double posée une fois, doute sans choix gardé à vérifier", () => {
  const r = pose({ lu: "10 g", choix: ["10 g", "40 g"], ingredient: "levure" }, { lu: "10 g", choix: ["10 g", "50 g"], ingredient: "levure" }), d = M.doutesDe(r);
  assert.equal(d.length, 1); for (const v of ["0", "-3", "0 g"]) assert.equal(M.repondDoute(r, d[0], v), null);
  assert.match(pose({ lu: "sel", choix: ["sel"] }).astuces[0], /^À vérifier : j'ai lu « sel »$/);
});
essai("« Autre… » tapé vite : « 4 œufs », « 35 », « 160 », « de l'huile »", () => {
  const r0 = { titre: "Gâteau", resume: "", miseEnPlace: [], materiel: [], astuces: [], cuisson_min: 45, ingredients: [{ groupe: "", items: [ing(3, "", "œufs"), ing(50, "g", "beurre")] }],
    etapes: [{ titre: "", texte: "Battre les 3 œufs avec le beurre. Cuire 45 min à 180 °C.", ingredients: ["3 œufs"], duree_min: 45 }] };
  const rep = (d, v) => { const r = M.poseDoutes(structuredClone(r0), [d]); return M.repondDoute(r, M.doutesDe(r)[0], v).data; };
  let d = rep({ lu: "3", choix: ["3", "5"], ingredient: "œufs" }, "4 œufs");
  assert.deepEqual([d.ingredients[0].items[0].q, d.ingredients[0].items[0].unite, d.ingredients[0].items[0].nom], [4, "", "œufs"]);
  assert.match(d.etapes[0].texte, /les 4 œufs avec/); assert.deepEqual(d.etapes[0].ingredients, ["4 œufs"]);
  d = rep({ lu: "45 min", choix: ["45 min", "25 min"] }, "35"); assert.match(d.etapes[0].texte, /Cuire 35 min à/); assert.deepEqual([d.etapes[0].duree_min, d.cuisson_min], [35, 35]);
  d = rep({ lu: "180 °C", choix: ["180 °C", "150 °C"] }, "160"); assert.match(d.etapes[0].texte, /à 160 °C\./);
  d = rep({ lu: "beurre", choix: ["beurre", "blé"], ingredient: "beurre" }, "de l'huile"); assert.match(d.etapes[0].texte, /avec l'huile\./);
});
essai("ingrédient remplacé ou retiré : on prévient si une étape dit encore l'ancien nom, et seulement là", () => {
  const all = ["sucre", "sucre vanillé", "pommes de terre", "pommes", "huile d'olive", "lait de coco", "citron vert", "farine"].map((n) => ing(1, "", n)), a = (n) => all.find((i) => i.nom === n);
  const reste = (t, n, b) => M.motReste(t, a(n), b ? ing(1, "", b) : null, all);
  assert.equal(reste("Ajouter le sucre et le sucre vanillé.", "sucre", "miel"), true); assert.equal(reste("Ajouter le sucre vanillé.", "sucre", "miel"), false);
  assert.equal(reste("Éplucher les pommes de terre.", "pommes", "poires"), false); assert.equal(reste("Chauffer l'huile d’olive.", "huile d'olive", "huile de colza"), true);
  assert.equal(reste("Verser le lait de coco.", "lait de coco", "lait d'amande"), true); assert.equal(reste("Presser les citrons verts.", "citron vert", "citron jaune"), true);
  assert.equal(reste("Tamiser la farine.", "farine", "farine complète"), false); assert.equal(reste("Tamiser la farine.", "farine", null), true);
  assert.deepEqual(M.fixUse(["1 sachet de sucre vanillé", "3 pommes de terre", "sucre"], [[a("sucre"), ing(1, "", "miel")], [a("pommes"), ing(1, "", "poires")]], all), ["1 sachet de sucre vanillé", "3 pommes de terre", "miel"]);
});
console.log("OK");
