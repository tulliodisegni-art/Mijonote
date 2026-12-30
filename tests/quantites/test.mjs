// Étiquettes d'ingrédients des étapes (fiche et mode cuisine) : elles suivent le nombre de personnes, comme la liste.
// Les vraies fonctions de src/mijonote.html, sans navigateur ni appel à une IA.   node tests/quantites/test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error("introuvable : " + a); return html.slice(i, j); };
const code = [bloc("const norm=s=>", "\n"), bloc("const normIng=", "\n"), bloc("function qU(", "const UNIT_EN=")].join("\n");
const M = new Function(`const arr=a=>Array.isArray(a)?a:[],EN=()=>false;${code}\nreturn {useText,scaleQ,fmtQ,qU};`)();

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
console.log(`${n} essais réussis`);
