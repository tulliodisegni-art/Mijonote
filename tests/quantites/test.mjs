// Étiquettes d'ingrédients des étapes (fiche et mode cuisine) : elles suivent le nombre de personnes, comme la liste.
// Les vraies fonctions de src/mijonote.html, sans navigateur ni appel à une IA.   node tests/quantites/test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error("introuvable : " + a); return html.slice(i, j); };
const code = [bloc("const norm=s=>", "\n"), bloc("const normIng=", "\n"), bloc("function qU(", "const UNIT_EN=")].join("\n");
const M = new Function(`const arr=a=>Array.isArray(a)?a:[],EN=()=>false;${code}\nreturn {useText,phraseText,mepText,scaleQ,fmtQ,qU};`)();

const ing = (q, unite, nom) => ({ q, unite, nom });
const coq = { ingredients: [{ groupe: "", items: [ing(1, "", "coq"), ing(12, "", "petits oignons"), ing(200, "g", "lardons"), ing(3, "gousses", "ail"), ing(1, "bonne poignée", "farine"), ing(75, "cl", "vin rouge")] }] };
const liste = (i, f) => { const [q, u] = M.qU(M.scaleQ(i.q, i.unite, f), i.unite); return M.fmtQ(q, u); };
let n = 0; const essai = (nom, f) => { f(); console.log(`  ✓ ${++n}. ${nom}`); };
const de6a8 = (t, r = coq) => M.useText(t, r, 8 / 6);

essai("coq au vin de 6 à 8 : 12 petits oignons → 16, 1 coq → 1½", () => {
  assert.equal(de6a8("12 petits oignons"), "16 petits oignons");
  assert.equal(de6a8("1 coq coupé en morceaux"), "1½ coq coupé en morceaux");
});
essai("l'étiquette dit le même nombre que la liste, avec ou sans unité, de 1 à 20 personnes", () => {
  const tags = ["1 coq", "12 petits oignons", "200 g de lardons", "3 gousses d'ail", "1 bonne poignée de farine", "75 cl de vin rouge"];
  for (let p = 1; p <= 20; p++) tags.forEach((t, k) => { const x = coq.ingredients[0].items[k], l = liste(x, p / 6);
    assert.ok(M.useText(t, coq, p / 6).startsWith(l), `${p} personnes : liste ${l}, étiquette ${M.useText(t, coq, p / 6)}`); });
});
essai("une fourchette et une fraction suivent, avec l'accord du nom", () => {
  assert.equal(M.useText("10 à 12 petits oignons", coq, 2), "20 à 24 petits oignons");
  assert.equal(M.useText("1/2 oignon", coq, 4), "2 oignons");
  assert.equal(M.useText("2 échalotes", coq, .5), "1 échalote");
});
essai("la taille d'une pièce ne change pas, l'équivalent entre parenthèses suit", () => {
  assert.equal(M.useText("1 coq de 2 kg", coq, 2), "2 coqs de 2 kg");
  assert.equal(M.useText("1 filet de poulet (150 g)", coq, 2), "2 filets de poulet (300 g)");
  assert.equal(M.useText("6 pommes coupées en 2", coq, 2), "12 pommes coupées en 2");
});
essai("ce qui n'est pas une quantité à recalculer reste tel quel", () => {
  for (const t of ["1/3 de la pâte", "4 épices", "1 noix de beurre par personne", "20 cm de diamètre", "petits oignons", "farine T55", ""])
    assert.equal(M.useText(t, coq, 2), t);
  assert.equal(M.useText("12 petits oignons", coq, 1), "12 petits oignons");
});
essai("la fiche et le mode cuisine passent tous les deux par useText", () => {
  assert.equal(html.match(/class="use">[^\n]*useText\(/g)?.length, 2); assert.doesNotMatch(html, /class="use">[^\n]*map\(x=>[^\n]{0,20}scaleText\(x/);
});
const phrase = (texte, f, r = coq, ingredients = []) => { const e = { texte, ingredients }, avant = JSON.stringify([e, r]);
  const x = M.phraseText(e, r, f); assert.equal(JSON.stringify([e, r]), avant, "le texte enregistré a changé"); return x; };
essai("« 1 gros oignon » n'est pas pris pour des grammes", () => assert.equal(de6a8("1 gros oignon"), "1½ gros oignon"));
essai("dans la phrase, le nombre collé à un ingrédient suit la liste", () => {
  assert.equal(phrase("Ajouter les 12 petits oignons et 200 g de lardons.", 8 / 6), "Ajouter les 16 petits oignons et 265 g de lardons.");
  assert.equal(phrase("Couper 1 coq de 2 kg en morceaux.", 2), "Couper 2 coqs de 2 kg en morceaux.");
  assert.equal(phrase("Peler 12 oignons.", .5), "Peler 6 oignons.");
  assert.equal(phrase("Réserver 6 petits oignons.", 2, coq, ["6 petits oignons"]), "Réserver 12 petits oignons."); // une part, dite par l'étiquette
  assert.equal(phrase("Ajouter 1 bonne poignée de farine.", 2, coq, ["1 bonne poignée de farine"]), "Ajouter 2 bonnes poignées de farine.");
});
essai("durées, températures, moules, parts, étapes et doutes restent tels quels", () => {
  for (const t of ["Cuire 12 min à 180 °C, thermostat 6.", "Verser dans un moule de 12 cm.", "Reprendre à l'étape 12.", "Déposer 12 petits oignons par assiette.", "Faire 12 tours de moulin.",
    "Foncer avec les 2/3 de la pâte, garder 1/3 de pâte.", "Couper le coq en 12.", "Couper les oignons en 12 quartiers.", "Garder 5 petits oignons.", "Poser les 12 petits oignons : un au centre, les autres autour.",
    "Mijoter 1 h 12, puis 12 minutes.", "Verser le vin sur le coq."]) assert.equal(phrase(t, 2), t);
  assert.equal(phrase("Ajouter les 12 petits oignons.", 1), "Ajouter les 12 petits oignons.");
});
essai("« Avant de commencer » suit aussi pour « 12 petits oignons »", () => assert.equal(M.mepText("Peler les 12 petits oignons", coq, 8 / 6), "Peler les 16 petits oignons"));
essai("les étapes affichées, copiées et du mode cuisine passent par phraseText", () => {
  assert.equal(html.match(/stepText\([^\n]{0,20}phraseText\(e,/g)?.length, 3); assert.doesNotMatch(html, /scaleText\(e\.texte/);
});
console.log(`${n} essais réussis`);
