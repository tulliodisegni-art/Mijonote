// Étiquettes d'ingrédients des étapes (fiche et mode cuisine) : elles suivent le nombre de personnes, comme la liste.
// Les vraies fonctions de src/mijonote.html, sans navigateur ni appel à une IA.   node tests/quantites/test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error("introuvable : " + a); return html.slice(i, j); };
const code = [bloc("const norm=s=>", "\n"), bloc("const normIng=", "\n"), bloc("function qU(", "const uL=")].join("\n");
const charge = (en) => new Function(`const arr=a=>Array.isArray(a)?a:[],EN=()=>${en};${code}\nreturn {useText,phraseText,mepText,scaleQ,fmtQ,qU,scaleNote,scaleText,unitEN};`)();
const M = charge(false), MEN = charge(true);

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
essai("la taille d'un récipient et le poids d'une pièce ne changent pas", () => {
  for (const x of ["Beurrer un moule à cake de 1 l.", "Chauffer dans une cocotte de 4 litres.", "Verser dans un plat à gratin de 2 l.", "Prendre un saladier d'une contenance de 3 l.", "Peler des pommes de terre de 150 g.",
    "Saisir les entrecôtes de 200 g.", "Façonner des boulettes de 30 g.", "Choisir des tomates d'environ 100 g.", "Saler : 10 g de sel par litre d'eau.", "Compter 1 cuillère à soupe d'huile par kilo."]) assert.equal(phrase(x, 3), x);
  assert.equal(M.useText("10 g de sel par litre", coq, 3), "10 g de sel par litre");
  assert.equal(phrase("Ajouter les restes de 200 g de riz et 500 g de tomates.", 2), "Ajouter les restes de 400 g de riz et 1 kg de tomates.");
  assert.equal(phrase("Verser dans la casserole 1 l de lait.", 2), "Verser dans la casserole 2 l de lait.");
});
const oeufs = { ingredients: [{ groupe: "", items: [ing(4, "", "œufs"), ing(2, "", "oignons"), ing(4, "", "clous de girofle")] }] };
essai("« 2 des 4 œufs » : les deux nombres suivent, ou aucun", () => {
  assert.equal(phrase("Battre 2 des 4 œufs.", 3, oeufs), "Battre 6 des 12 œufs.");
  assert.equal(phrase("Battre 2 des 4 œufs.", .25, oeufs), "Battre 2 des 4 œufs.");
});
essai("accords : demi, clous", () => {
  assert.equal(phrase("Hacher les 2 oignons.", .25, oeufs), "Hacher le ½ oignon.");
  assert.equal(phrase("Ajouter les 4 clous de girofle.", .25, oeufs), "Ajouter le clou de girofle.");
});
essai("en anglais, les unités suivent aussi dans la phrase, avec le bon pluriel", () => {
  const r = { ingredients: [{ groupe: "", items: [ing(3, "gousses", "garlic"), ing(2, "", "eggs"), ing(2, "", "onions")] }] }, p = (texte, f) => MEN.phraseText({ texte, ingredients: [] }, r, f);
  assert.equal(p("Fry 3 cloves of garlic in 2 tbsp oil for 5 min.", 2), "Fry 6 cloves of garlic in 4 tbsp oil for 5 min.");
  assert.equal(p("Beat 2 eggs with a pinch of salt.", .5), "Beat 1 egg with a pinch of salt.");
  assert.equal(p("Use a 2 l dish and 1 cup milk.", 2), "Use a 2 l dish and 2 cups milk.");
  assert.equal(MEN.useText("1 egg", r, 3), "3 eggs");
});
essai("ce que la passe du 30/12 avait failli casser", () => {
  const r = { ingredients: [{ groupe: "", items: [ing(2, "", "lemons"), ing(3, "", "eggs")] }] }, p = (x, f) => MEN.phraseText({ texte: x, ingredients: [] }, r, f);
  for (const x of ["Add the sugar 1 cup at a time.", "Cut into 8 slices.", "Use 2 tbsp per pancake.", "Fill each tin with 2 tbsp batter."]) assert.equal(p(x, 3), x);
  assert.equal(MEN.useText("1 lemon juice", r, 3), "3 lemon juice"); assert.equal(MEN.useText("1 lemon", r, 3), "3 lemons");
  assert.equal(phrase("Verser 200 g de farine par l'ouverture, tasse par tasse.", 2), "Verser 400 g de farine par l'ouverture, tasse par tasse.");
  assert.equal(phrase("Faire revenir les 3 gousses d'ail.", .5), "Faire revenir 1½ gousse d'ail.");
  assert.equal(p("Beat in the 3 eggs.", 1 / 3), "Beat in the egg.");
  assert.equal(phrase("Garder 2 des 3 cm de pâte.", 3), "Garder 2 des 3 cm de pâte.");
  assert.equal(phrase("Ajouter 1 bouquet garni.", 3), "Ajouter 3 bouquets garnis.");
});
essai("2e tour du 30/12 : par personne, unités anglaises en toutes lettres, tailles de boîte, articles", () => {
  const r = { ingredients: [{ groupe: "", items: [ing(4, "", "œufs"), ing(2, "", "oignons")] }] }, p = (x, f) => MEN.phraseText({ texte: x, ingredients: [] }, r, f), q = (x, f) => M.phraseText({ texte: x, ingredients: [] }, r, f);
  for (const x of ["Compter 100 g de pâtes par personne.", "Verser 25 cl de soupe par convive.", "Verser 10 cl dans chaque assiette.", "Servir 150 g de riz cuit par assiette."]) assert.equal(q(x, 3), x);
  assert.equal(p("Add 2 tablespoons of oil and 1 teaspoon salt.", 3), "Add 6 tablespoons of oil and 3 teaspoons salt.");
  assert.equal(p("Brown 2 pounds of beef and 4 oz bacon, then 400 grams of rice.", 3), "Brown 6 pounds of beef and 12 oz bacon, then 1.2 kg of rice.");
  assert.equal(p("Add a 400 g can of tomatoes.", 3), "Add 3 (400 g) cans of tomatoes."); assert.equal(p("Add a 400 g can of tomatoes.", 1.5), "Add a 400 g can of tomatoes.");
  assert.equal(M.mepText("Sortir les 4 œufs du frigo.", r, .25), "Sortir l’œuf du frigo.".replace("’", M.mepText("les 4 œufs", r, .25)[1]));
  assert.equal(M.mepText("Émincer les 2 oignons.", r, .25), "Émincer le ½ oignon.");
  assert.equal(q("La moitié des 4 œufs.", .25), "La moitié de l’œuf."); assert.equal(q("Le jus d'1 citron.", 3), "Le jus de 3 citrons.");
});
essai("2e tour, suite : même arrondi que la liste, taille des boîtes, « with 4 », « one at a time », « Before you start »", () => {
  const cuil = { ingredients: [{ groupe: "", items: [ing(1, "c. à s.", "huile"), ing(2, "c. à s.", "miel"), ing(4, "c. à c.", "sel"), ing(3, "", "œufs")] }] };
  assert.equal(phrase("Mettre 1 cuillère à soupe d'huile, 2 c. à s. de miel et 4 c. à c. de sel.", 1 / 3, cuil), "Mettre ⅓ cuillère à soupe d'huile, ⅔ c. à s. de miel et 1⅓ c. à c. de sel.");
  assert.equal(M.useText("2 c. à s. de miel", cuil, 1 / 3), "⅔ c. à s. de miel");
  assert.equal(phrase("Ajouter les 3 œufs un à un.", 2, cuil), "Ajouter les 6 œufs un à un."); assert.equal(phrase("Ajouter les 3 œufs, un par un.", 2, cuil), "Ajouter les 6 œufs, un par un.");
  assert.equal(phrase("Ajouter 3 œufs à la fois.", 2, cuil), "Ajouter 3 œufs à la fois.");
  const r = { ingredients: [{ groupe: "", items: [ing(3, "cups", "flour"), ing(8, "oz", "cheddar"), ing(2, "sticks", "unsalted butter"), ing(2, "cans", "tomatoes"), ing(4, "cloves", "garlic"), ing(2, "", "eggs"), ing(4, "", "garlic cloves"), ing(1, "lb", "pasta")] }] };
  const p = (x, f) => MEN.phraseText({ texte: x, ingredients: [] }, r, f), l = (i, f) => { const [q, u] = MEN.qU(MEN.scaleQ(i.q, i.unite, f), i.unite); return MEN.fmtQ(q, u); };
  assert.equal(p("Whisk 3 cups flour.", 1.5), "Whisk 4½ cups flour."); assert.equal(p("Cook 1 lb pasta.", 1 / 3), "Cook ⅓ lb pasta.");
  assert.equal(p("Add 2 (400 g) cans of tomatoes.", 1.5), "Add 3 (400 g) cans of tomatoes."); assert.equal(p("Add 1 (14 oz) can tomatoes.", 2), "Add 2 (14 oz) cans tomatoes.");
  assert.equal(p("Fry with 4 garlic cloves, then 2 eggs.", 1.5), "Fry with 6 garlic cloves, then 3 eggs.");
  assert.equal(p("Add the 2 eggs one at a time.", 2), "Add the 4 eggs one at a time."); assert.equal(p("Add 2 eggs at a time.", 2), "Add 2 eggs at a time.");
  for (const x of ["Bake at gas mark 4.", "Preheat to thermostat 4.", "Cut into 4 garlic cloves."]) assert.equal(p(x, 2), x);
  assert.equal(MEN.mepText("Grate the 8 oz of cheddar", r, 2), "Grate the 16 oz of cheddar"); assert.equal(MEN.mepText("Soften the 2 sticks of butter", r, 2), "Soften the 4 sticks of butter");
  assert.equal(MEN.scaleNote("14 oz", 1.5, r.ingredients[0].items[3]), "14 oz"); assert.equal(MEN.scaleNote("400 g", 1.5, r.ingredients[0].items[3]), "400 g");
  // toutes les unités : la phrase dit le nombre de la liste, de 1 à 20 personnes
  for (const [q, u] of [[1, "cup"], [3, "cups"], [2, "tbsp"], [1, "tsp"], [2, "lb"], [8, "oz"], [2, "cans"], [3, "cloves"], [2, "sticks"]])
    for (let n = 1; n <= 20; n++) { const t = MEN.scaleText(`${q} ${u} x`, n / 6) || `${q} ${u} x`, w = l({ q, unite: u }, n / 6); assert.ok(t.startsWith(w + " "), `${q} ${u}, ${n} pers. : liste ${w}, phrase ${t}`); }
  assert.equal(MEN.unitEN("cups", 1.04), "cup"); assert.equal(MEN.unitEN("pint", 2), "pints");
});
essai("3e tour : lbs, « 2 to 3 », « 3 garlic cloves », « 1 can (400 g) », jus de 2 citrons", () => {
  const r = { ingredients: [{ groupe: "", items: [ing(2, "lbs", "beef"), ing(3, "cloves", "garlic"), ing(1, "can", "tomatoes"), ing(2, "", "onions")] }] }, p = (x, f) => MEN.phraseText({ texte: x, ingredients: [] }, r, f);
  assert.equal(p("Brown the 2 lbs beef.", .5), "Brown the 1 lb beef."); assert.equal(p("Add 2 to 3 tbsp oil.", 3), "Add 6 to 9 tbsp oil."); assert.equal(p("Add 2 or 3 tbsp oil.", .5), "Add 1 or 1½ tbsp oil.");
  assert.equal(p("Add 3 garlic cloves.", 3), "Add 9 garlic cloves."); assert.equal(p("Add 1 can (400 g) tomatoes.", 3), "Add 3 cans (400 g) tomatoes."); assert.equal(p("Add 2 cans (800 g) tomatoes.", 2), "Add 4 cans (1.6 kg) tomatoes.");
  assert.equal(MEN.mepText("Chop the 2 large onions", r, 2), "Chop the 4 large onions"); assert.equal(MEN.useText("juice of 1 lime", r, 3), "juice of 3 limes");
  const q = { ingredients: [{ groupe: "", items: [ing(3, "gousses", "ail"), ing(2, "c. à s.", "farine"), ing(3, "cs", "sucre")] }] };
  assert.equal(phrase("Hacher 3 grosses gousses d'ail.", 2, q), "Hacher 6 grosses gousses d'ail."); assert.equal(phrase("Ajouter 2 grosses cuillères à soupe de farine.", 2, q), "Ajouter 4 grosses cuillères à soupe de farine.");
  assert.equal(phrase("Ajouter 1 boîte de tomates (400 g).", 3, q), "Ajouter 3 boîtes de tomates (400 g)."); assert.equal(M.useText("jus de 2 citrons", q, 3), "jus de 6 citrons"); assert.equal(M.useText("zeste d'1 citron", q, 3), "zeste de 3 citrons");
  assert.equal(M.mepText("Peser les 2 c. à s. de farine", q, .5), "Peser la c. à s. de farine");
  for (const x of ["Poser 3 gousses par assiette.", "Couper en 2 grosses parts.", "Mélanger 3 petites minutes.", "Laisser 2 bonnes heures."]) assert.equal(phrase(x, 2, q), x);
});
essai("4e tour : 1 l, par bol, plat allant au four, œuf battu, gousses avant de commencer, boîte au poids", () => {
  const r = { ingredients: [{ groupe: "", items: [ing(3, "cloves", "garlic"), ing(1, "", "egg"), ing(3, "", "onions"), ing(400, "g", "tin chopped tomatoes")] }] }, p = (x, f) => MEN.phraseText({ texte: x, ingredients: [] }, r, f);
  assert.equal(phrase("Verser les 75 cl de vin sur les 750 g de bœuf.", 8 / 6), "Verser 1 l de vin sur 1 kg de bœuf.");
  for (const x of ["Poser 2 tranches de pain sur chaque bol.", "Rôtir 20 minutes par 500 g.", "Servir chaque convive avec 75 g de riz."]) assert.equal(phrase(x, 3), x);
  for (const x of ["Serve each person with 75g of rice.", "Roast for 20 minutes per 500g.", "Tip into a 2 litre ovenproof dish.", "Use a 1 litre deep pie dish.", "Put 2 slices on each plate."]) assert.equal(p(x, 3), x);
  assert.equal(p("Stir in 1 beaten egg.", 2), "Stir in 2 beaten eggs."); assert.equal(p("Add 3 large garlic cloves.", 3), "Add 9 large garlic cloves.");
  assert.equal(MEN.mepText("Soak the 30g porcini", { ingredients: [{ items: [ing(30, "g", "dried porcini")] }] }, 2), "Soak the 60g porcini");
  assert.equal(MEN.mepText("Finely chop the 3 onions, 3 garlic cloves", r, 3), "Finely chop the 9 onions, 9 garlic cloves");
  assert.equal(p("Add the 400g tin of tomatoes.", 3), "Add the 3 (400g) tins of tomatoes.");
});
essai("4e tour : les heures d'une cuisson au four suivent la pastille, un repos ne bouge pas", () => {
  const T = en => new Function(`const arr=a=>Array.isArray(a)?a:[],EN=()=>${en},L=(a,b)=>${en}?b:a;${code}\n${bloc("const mins=", "/* ---------- valeurs nutri")}\nreturn {stepText,stepMin,mins};`)();
  const r = (titre, etape, duree_min) => ({ titre, categorie: "Plat", ingredients: [], etapes: [{ texte: etape, duree_min }] });
  const v = (en, x, d, f) => { const R = r("Gratin dauphinois", x, d), t = T(en), e = R.etapes[0]; return [t.stepText(R, e, f, x), t.mins(t.stepMin(R, e, f))]; };
  assert.deepEqual(v(false, "Enfourner 1 h 15 à 160 °C.", 75, .25), ["Enfourner ≈ 45 min à 160 °C.", "45 min"]);
  assert.deepEqual(v(false, "Enfourner 1h15 environ, puis laisser reposer 10 minutes.", 75, .25), ["Enfourner ≈ 45 min, puis laisser reposer 10 minutes.", "45 min"]);
  assert.equal(v(false, "Enfourner 2 à 3 h.", 150, .25)[0], "Enfourner ≈ 1 h 10 à 1 h 50."); assert.equal(v(false, "Laisser 2 h au frais, puis enfourner 40 min.", 40, .25)[0], "Laisser 2 h au frais, puis enfourner ≈ 25 min.");
  assert.equal(v(false, "Enfourner 1 à 2 h.", 90, .25)[0], "Enfourner ≈ 35 min à 1 h 10."); assert.equal(v(false, "Enfourner 1 heure et 15 minutes.", 75, .25)[0], "Enfourner ≈ 45 min."); assert.equal(v(false, "Enfourner 2 heures et demie.", 150, .25)[0], "Enfourner ≈ 1 h 30."); assert.equal(v(false, "Enfourner 1h15-1h30.", 80, .25)[0], "Enfourner ≈ 45 min-55 min.");
  assert.deepEqual(v(true, "Bake for 45-50 mins.", 50, .25), ["Bake for ≈ 27 à 30 mins.".replace("27", "25").replace("à", "to"), "30 min"]); assert.deepEqual(v(false, "Cuire doucement 40 min.", 40, .25), ["Cuire doucement 40 min.", "40 min"]);
  { const e = { texte: "Bake for 1 hour.", duree_min: 60 }, R = { titre: "Banana bread", categorie: "Dessert", portions: 8, cuisson_min: 60, ingredients: [], etapes: [e] }; assert.equal(T(true).stepText(R, e, .5, e.texte), "Bake for ≈ 45 min."); }
  { const c = { ingredients: [{ items: [ing(2, "", "red onions"), ing(4, "", "spring onions"), ing(2, "", "yellow peppers")] }] }, p = x => MEN.phraseText({ texte: x, ingredients: [] }, c, 2);
    assert.equal(p("Slice the 2 onions."), "Slice the 4 onions."); assert.equal(p("Slice the 2 red onions, 4 spring onions and 2 peppers."), "Slice the 4 red onions, 8 spring onions and 4 peppers."); assert.equal(MEN.mepText("Chop the 2 red onions", c, 2), "Chop the 4 red onions"); }
  assert.equal(phrase("Remplir les 4 pots.", 3), "Remplir les 4 pots.");
  assert.equal(v(true, "Rest for 1 hour. Bake au four 1 hour 15 minutes.", 75, .25)[0], "Rest for 1 hour. Bake au four ≈ 45 min."); assert.equal(v(false, "Enfourner 1/2 heure.", 30, .25)[0], "Enfourner 1/2 heure.");
});
essai("carnet partagé : deux corrections de la même recette se réunissent, la même ligne reste un choix", () => {
  const F = new Function(`const arr=a=>Array.isArray(a)?a:[],window={};${bloc("const norm=s=>", "\n")}\n${bloc("const hstr=", "\n")}\n${bloc("const stepKey=", "\n")}\n${bloc("const famS=", "// le changement d'un proche")}\nreturn famUnir;`)();
  const G = (...l) => [{ groupe: "", items: l.map(([n, q]) => ing(q, "g", n)) }], b = G(["sucre", 100], ["farine", 200]), S = JSON.stringify;
  assert.equal(S(F(b, G(["sucre", 150], ["farine", 200]), G(["sucre", 100], ["farine", 200], ["beurre", 50]), "ingredients")), S(G(["sucre", 150], ["farine", 200], ["beurre", 50])));
  assert.equal(F(b, G(["sucre", 150], ["farine", 200]), G(["sucre", 80], ["farine", 200]), "ingredients"), undefined);
  assert.equal(S(F(b, G(["sucre", 150], ["farine", 200]), G(["sucre", 80], ["farine", 250]), "ingredients", "a")), S(G(["sucre", 150], ["farine", 250])));
  assert.equal(S(F(b, G(["farine", 200]), G(["sucre", 100], ["farine", 250]), "ingredients")), S(G(["farine", 250])));
  const E = (...l) => l.map(([texte, i]) => ({ titre: "", texte, ingredients: i }));
  const e0 = E(["Mélanger", ["100 g de sucre"]], ["Cuire", []]), eI = E(["Mélanger", ["150 g de sucre"]], ["Cuire", []]);
  assert.equal(S(F(e0, eI, E(["Mélanger bien", ["100 g de sucre"]], ["Cuire", []]), "etapes")), S(E(["Mélanger bien", ["150 g de sucre"]], ["Cuire", []])));
  assert.equal(S(F(e0, eI, E(["Mélanger", ["100 g de sucre"]], ["Reposer", []], ["Cuire", []]), "etapes")), S(E(["Mélanger", ["150 g de sucre"]], ["Reposer", []], ["Cuire", []])));
  // 5e tour : étiquettes d'étape, ordre, étape corrigée des deux côtés, renommage des deux côtés
  const e2 = E(["Mélanger", ["120 g de sucre"]], ["Cuire", []]);
  assert.equal(S(F(e0, eI, e2, "etapes", "a")), S(eI)); assert.equal(S(F(e0, eI, e2, "etapes", "c")), S(e2)); assert.equal(F(e0, eI, e2, "etapes"), undefined);
  assert.equal(S(F(b, G(["farine", 200], ["sucre", 100]), G(["sucre", 100], ["farine", 200], ["beurre", 50]), "ingredients", "a")), S(G(["farine", 200], ["beurre", 50], ["sucre", 100])));
  assert.equal(F(b, G(["sucre roux", 100], ["farine", 200]), G(["sucre blond", 100], ["farine", 200]), "ingredients"), undefined);
  const T = (...l) => l.map(([titre, texte]) => ({ titre, texte })), t0 = T(["Compote", "Cuire les pommes"], ["Sabler", "Mélanger"]);
  assert.equal(F(t0, T(["Compote", "Cuire doucement les pommes"], ["Sabler", "Mélanger"], ["Servir", "Tiède"]), T(["Compote", "Faire compoter les pommes"], ["Sabler", "Mélanger"]), "etapes"), undefined);
  assert.equal(S(F(t0, T(["Laver", "Laver les pommes"], ["Compote", "Cuire doucement les pommes"], ["Sabler", "Mélanger"]), T(["Compote", "Cuire les pommes"], ["Sabler", "Mélanger du bout des doigts"]), "etapes")), S(T(["Laver", "Laver les pommes"], ["Compote", "Cuire doucement les pommes"], ["Sabler", "Mélanger du bout des doigts"])));
  // au hasard : une ligne ajoutée d'un côté n'est jamais perdue, aucune en double
  let g = 7; const h = n => (g = (g * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 3000; i++) { const N = ["ail", "sel", "lait", "riz", "miel"].slice(0, 2 + h(4)).map(x => [x, 1 + h(9)]), mod = (tag) => { const l = N.map(x => [...x]); if (h(2)) l[h(l.length)][1] = 50 + h(9); if (h(3) === 0) l.splice(h(l.length), 1); if (h(2)) l.splice(h(l.length + 1), 0, [tag, 5]); if (h(4) === 0) l.reverse(); return l; };
    const x = mod("cumin"), y = mod("thym"); for (const force of [undefined, "a", "c"]) { const r = F(G(...N), G(...x), G(...y), "ingredients", force); if (r === undefined) { assert.ok(!force); continue; } const noms = r[0].items.map(z => z.nom);
      assert.equal(new Set(noms).size, noms.length, S([N, x, y, r])); for (const [l, t] of [[x, "cumin"], [y, "thym"]]) if (l.some(z => z[0] === t)) assert.ok(force || noms.includes(t), S([N, x, y, r])); } }
  assert.equal(F("a", "b", "c", "titre"), undefined); assert.equal(F("a", "b", "a", "titre"), "b"); assert.equal(F("a", "a", "c", "titre"), "c");
});
console.log(`${n} essais réussis`);
