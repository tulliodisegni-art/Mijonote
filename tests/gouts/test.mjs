// Alertes « Mes goûts » et unités en anglais, testées sur le code de src/mijonote.html. Lancer : node tests/gouts/test.mjs
import fs from "node:fs";
const s = fs.readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const notForMeSrc = s.slice(s.indexOf("function notForMe("), s.indexOf("\n}", s.indexOf("function notForMe(")) + 2);
const norm = s.match(/^const norm=.*$/m)[0], normIng = s.match(/^const normIng=.*$/m)[0];
const units = bloc("const UNIT_EN=", "const mins=m=>");
const m = new Function(`const arr=a=>Array.isArray(a)?a:[],L=(f,e)=>e,EN=()=>true,gouts={},ALLERG=[];
  ${norm}\n${normIng}\n${bloc("const RX={", "const ingText=")}
  const ingText=r=>normIng(arr(r.ingredients).flatMap(g=>arr(g.items).map(i=>i.nom)).join(" ; ")+" ; "+r.titre);
  ${notForMeSrc}\n${units}\nreturn {notForMe,unitEN};`)();
let ko = 0, n = 0;
const vu = (nom, g, attendu, titre = "Recipe") => {
  n++; const r = !!m.notForMe({ titre, ingredients: [{ items: [{ nom }] }] }, g);
  if (r !== attendu) { ko++; console.log("KO", nom, JSON.stringify(g), "attendu", attendu); }
};
const G = { allergies: ["gluten"] }, V = { regime: "vegetarien" };
for (const x of ["bagel", "burger buns", "bread rolls", "pitta", "pita bread", "pizza dough", "pie crust", "toast", "orzo", "udon", "ramen", "wonton wrappers", "dumpling wrappers", "phyllo dough", "filo", "lasagna sheets", "lasagne sheets", "muffins", "doughnuts", "donut", "croissant", "brioche", "crackers", "breadcrumbs", "panko", "seitan", "couscous", "bulgur", "semolina", "barley", "rye", "spelt", "farro", "freekeh", "wheatberries", "breading", "bagels et buns", "flour tortillas"]) vu(x, G, true);
for (const x of ["corn tortillas", "tortillas de maïs", "gluten-free bread rolls", "gluten free lasagne sheets", "gluten-free soy sauce", "lasagne sheets, gluten-free", "pâtes sans gluten", "rice noodles", "rice paper rolls", "buckwheat flour", "toasted sesame seeds", "rolled rice"]) vu(x, G, false);
vu("gluten-free flour and wheat bran", G, true);
vu("eggs", G, false, "Flourless chocolate cake"); vu("lettuce wraps", G, false); vu("cauliflower steaks", V, false); vu("tuna steaks", V, true); vu("sirloin steaks", V, true);
for (const x of ["lardo", "guanciale", "mortadella", "nduja", "'nduja", "lamb kidneys", "oxtail", "chicken liver", "pancetta", "chorizo", "salami", "prosciutto", "anchovy", "gelatin", "gelatine", "mortadelle", "bacon rashers", "vegetable stock and bacon"]) vu(x, V, true);
for (const x of ["kidney beans", "red kidney-beans", "vegan bacon", "vegetarian sausages", "plant-based chicken", "veggie mince", "vegan chicken stock", "lardons végétaux", "saucisses végétariennes"]) vu(x, V, false);
vu("vegan butter", { allergies: ["lactose"] }, false); vu("butter", { allergies: ["lactose"] }, true);
// sécurité d'abord : un « sans … » entre parenthèses ou en option ne lève pas l'alerte
for (const x of ["wheat flour (gluten-free optional)", "pasta (sans gluten si besoin)", "pasta (gluten-free if needed)", "pâtes (sans gluten)", "farine de blé, sans gluten si besoin", "pasta, gluten-free if needed", "pâtes ou sans gluten", "wheat flour or gluten-free", "soy sauce (or gluten-free)", "pasta or gluten-free pasta"]) vu(x, G, true);
for (const x of ["gluten-free pasta", "pâtes sans gluten", "gluten-free flour, if needed", "farine de riz"]) vu(x, G, false);
vu("milk (lactose-free if needed)", { allergies: ["lactose"] }, true); vu("butter or vegan", { allergies: ["lactose"] }, true);
vu("egg free milk chocolate", { allergies: ["lactose"] }, true); vu("egg free milk chocolate", { allergies: ["oeuf"] }, false);
vu("dairy-free milk chocolate", { allergies: ["lactose"] }, false); vu("egg-free mayonnaise", { allergies: ["oeuf"] }, false);
vu("rice flour", G, false, "Cake à la farine de riz"); vu("rice flour", G, false, "Rice flour cake"); vu("wheat flour", G, true, "Cake à la farine de riz");
for (const x of ["chocolate bar", "candy bar", "granola bar", "cereal bar"]) { vu(x, V, false); vu(x, { allergies: ["poisson"] }, false); }
vu("bar", V, true); vu("filet de bar", { allergies: ["poisson"] }, true);
const u = (a, q, att, nom) => { n++; const r = m.unitEN(a, q, nom); if (r !== att) { ko++; console.log("KO unité", a, q, r, "attendu", att); } };
u("gousse", 2, "cloves"); u("clove", 2, "cloves"); u("poignée", 1, "handful"); u("grosse pincée", 1, "large pinch"); u("verres à thé", 2, "tea glasses");
u("cuillère à soupe", 2, "tbsp"); u("c. à s.", 1, "tbsp"); u("c. à c.", 3, "tsp"); u("boîte", 1, "can"); u("tablette", 1, "bar"); u("paquet", 2, "packets");
u("petit bol", 1, "small bowl"); u("pressions", 3, "squirts"); u("filet", 1, "drizzle", "huile d'olive"); u("g", 200, "g");
console.log(`${n - ko}/${n} cas justes`); process.exit(ko ? 1 : 0);
