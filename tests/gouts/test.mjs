// Alertes « Mes goûts » et unités en anglais, testées sur le code de src/mijonote.html. Lancer : node tests/gouts/test.mjs
import fs from "node:fs";
const s = fs.readFileSync(new URL("../../src/mijonote.html", import.meta.url), "utf8");
const bloc = (a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const notForMeSrc = s.slice(s.indexOf("function notForMe("), s.indexOf("\n}", s.indexOf("function notForMe(")) + 2);
const norm = s.match(/^const norm=.*$/m)[0], normIng = s.match(/^const normIng=.*$/m)[0];
const units = bloc("const UNIT_EN=", "const mins=m=>");
const m = new Function(`const arr=a=>Array.isArray(a)?a:[],L=(f,e)=>e,EN=()=>true,gouts={},ALLERG=[],recettes=[{id:"bec",titre:"Béchamel",ingredients:[{items:[{nom:"lait"},{nom:"farine"}]}]}];
  ${norm}\n${normIng}\n${bloc("const RX={", "const ingText=")}
  ${s.match(/^const ingText=.*$/m)[0]}\n${s.match(/^const compText=.*$/m)[0]}
  ${notForMeSrc}\n${bloc("function fmtQ(", "/* Portions :")}\n${bloc("const FRAC=", "// une quantité :")}\n${bloc("const NUM_SRC=", "// dans les précisions et les noms")}\n${units}\nreturn {notForMe,unitEN};`)();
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
// lait (protéines) et lactose sont deux choix ; les nouveaux allergènes
const LT = { allergies: ["lait"] }, LC = { allergies: ["lactose"] };
for (const x of ["lait sans lactose", "crème sans lactose", "lactose-free milk", "beurre", "parmesan"]) vu(x, LT, true);
for (const x of ["lait de coco", "lait de soja", "vegan butter", "dairy-free milk chocolate", "margarine sans lactose"]) vu(x, LT, false);
vu("lait sans lactose", LC, false);
for (const [k, oui, non] of [["soja", "sauce soja", "sauce tomate"], ["moutarde", "moutarde à l'ancienne", "1 verre à moutarde de riz"], ["celeri", "céleri branche", "persil"], ["sulfites", "vin blanc", "raisin frais"], ["lupin", "farine de lupin", "farine"], ["mollusques", "moules", "moules à muffins"], ["sesame", "tahini", "noix"]]) {
  vu(oui, { allergies: [k] }, true); vu(non, { allergies: [k] }, false);
}
const LAITS = { allergies: ["lait"] };
// pluriels (tour 13) : ils alertent comme le singulier, sans toucher aux tournures sûres
for (const [k, xs] of [["gluten", ["400 g de spaghettis", "linguines", "pennes", "fusillis", "rigatonis", "tortellinis", "farines", "capellinis", "orecchiettes", "pappardelle", "conchiglies", "farines de blé"]],
  ["lait", ["mozzarellas", "camemberts", "reblochons", "crèmes", "crèmes anglaises"]], ["poisson", ["thons", "saumons", "daurades", "cabillauds"]], ["crustaces", ["homards"]]]) for (const x of xs) vu(x, { allergies: [k] }, true);
for (const x of ["boudins", "saucissons", "jambons"]) { vu(x, { regime: "sansporc" }, true); vu(x, V, true); }
for (const x of ["sucre semoule", "sucres semoule", "farines de riz", "farines de pois chiches", "farines de maïs", "pâtes aux pois sans gluten", "nouilles de riz", "spaghettis sans gluten"]) vu(x, G, false);
for (const x of ["crèmes de coco", "laits d'amandes", "crèmes de marrons", "haricots beurre"]) vu(x, LAITS, false);
for (const x of ["petits pois", "noix de coco", "vins blancs", "lentilles jaunes"]) vu(x, { allergies: ["oeuf", "poisson"] }, false);
// étapes, « Avant de commencer » et recettes de base utilisées
const vr = (nom, r, g, attendu) => { n++; const x = !!m.notForMe({ titre: "Plat", ingredients: [{ items: [{ nom: "sucre" }] }], ...r }, g); if (x !== attendu) { ko++; console.log("KO", nom, "attendu", attendu); } };
vr("lait en étape", { etapes: [{ texte: "Tiédir le lait." }] }, LC, true);
vr("beurre en mise en place", { miseEnPlace: ["Sortir 100 g de beurre"] }, LC, true);
vr("lait de coco puis « le lait »", { ingredients: [{ items: [{ nom: "lait de coco" }] }], etapes: [{ texte: "Verser le lait." }] }, LT, false);
vr("farine de riz puis « la farine »", { ingredients: [{ items: [{ nom: "farine de riz" }] }], etapes: [{ texte: "Ajouter la farine." }] }, G, false);
vr("moules à muffins en étape", { etapes: [{ texte: "Remplir les moules." }] }, { allergies: ["crustaces", "mollusques"] }, false);
vr("noisette de beurre", { etapes: [{ texte: "Ajouter une noisette de beurre." }] }, { allergies: ["fruitsacoque"] }, false);
vr("composant Béchamel (carnet)", { composants: [{ nom: "Sauce blanche", id: "bec" }] }, G, true);
vr("composant proposé", { composants: [{ nom: "Sauce blanche", recette: { ingredients: [{ items: [{ nom: "lait" }] }] } }] }, LT, true);
// fausses alertes des étapes (tour 12), et ce qui doit toujours alerter
const et = (texte, k, attendu) => vr(texte, { etapes: [{ texte }] }, { allergies: [k] }, attendu);
et("Ajouter le sucre semoule en pluie.", "gluten", false); et("Ajouter la semoule.", "gluten", true); vu("sucre semoule", G, false);
et("Former des spaghetti de courgette.", "gluten", false); et("Cuire les spaghetti.", "gluten", true);
et("Ne pas utiliser de chapelure.", "gluten", false); et("Rouler dans la chapelure.", "gluten", true);
et("Une version sans œuf.", "oeuf", false); et("Sans œuf entier, avec les jaunes d'œufs.", "oeuf", true); et("Ajouter les œufs.", "oeuf", true);
et("Mélanger jusqu'à obtenir une crème.", "lactose", false); et("Jusqu'à obtenir une crème lisse.", "lait", false); et("Préparer une crème anglaise.", "lait", true); et("Ajouter la crème.", "lactose", true);
et("Ajouter la crème de tartre.", "lait", false); vu("crème de tartre", { allergies: ["lactose"] }, false);
et("Ajouter une noix de crème.", "fruitsacoque", false); et("Ajouter une noix de crème.", "lactose", true); et("Verser une noix d'huile.", "fruitsacoque", false);
et("Une boule de la taille d'une noix.", "fruitsacoque", false); et("Ajouter les noix.", "fruitsacoque", true); et("Ajouter les noix de cajou.", "fruitsacoque", true);
const u = (a, q, att, nom) => { n++; const r = m.unitEN(a, q, nom); if (r !== att) { ko++; console.log("KO unité", a, q, r, "attendu", att); } };
u("gousse", 2, "cloves"); u("clove", 2, "cloves"); u("poignée", 1, "handful"); u("grosse pincée", 1, "large pinch"); u("verres à thé", 2, "tea glasses");
u("cuillère à soupe", 2, "tbsp"); u("c. à s.", 1, "tbsp"); u("c. à c.", 3, "tsp"); u("boîte", 1, "can"); u("tablette", 1, "bar"); u("paquet", 2, "packets");
u("petit bol", 1, "small bowl"); u("pressions", 3, "squirts"); u("filet", 1, "drizzle", "huile d'olive"); u("g", 200, "g");
// tour 14 : mots manquants, sources cachées, notes/groupes/astuces, « peut contenir », et cas muets
const A = k => ({ allergies: [k] });
for (const [k, xs] of [["arachide", ["cacahouètes", "cacahouète grillée", "beurre de cacahouète", "cacahouettes", "huile d'arachide", "sauce saté", "sauce satay", "peanuts", "peanut butter"]],
  ["fruitsacoque", ["praliné", "pralinoise", "nougatine", "nougat", "gianduja", "Nutella", "pâte à tartiner", "frangipane", "pesto", "macarons", "financiers", "calissons", "turrón", "Kinder Bueno", "Ferrero", "granola", "muesli", "mélange de fruits secs", "amaretti", "sirop d'orgeat", "baklava", "éclats de Daim"]],
  ["crustaces", ["crustacés", "fumet de crustacés", "bisque de crustacés", "fruits de mer", "tourteau", "seafood"]], ["mollusques", ["fruits de mer"]],
  ["gluten", ["boulghour", "raviole", "kadaïf", "crozets", "blinis", "fajitas", "crackers"]]]) for (const x of xs) vu(x, A(k), true);
for (const x of ["saucisse", "saucisses de Toulouse", "saucisses de Morteau", "saucisse de Strasbourg", "chair à saucisse", "andouillette", "andouille", "jambonneau", "cervelas", "ventrèche", "pâté de campagne", "rillons", "rillettes", "figatelli", "knacki", "chipolatas"]) { vu(x, { regime: "sansporc" }, true); vu(x, V, true); }
// doivent rester muets
for (const x of ["merguez", "saucisse de volaille", "saucisses de poulet", "saucisse de dinde", "saucisses végétales", "saucisse végétarienne", "chair à saucisse de volaille"]) vu(x, { regime: "sansporc" }, false);
for (const x of ["chopped nuts", "nuts", "nut butter", "Brazil nuts", "filberts", "candied nuts", "nut-based milk"]) vu(x, A("fruitsacoque"), true);
for (const x of ["coconut", "nutmeg", "doughnuts", "peanuts", "butternut squash", "pine nuts", "tiger nuts", "corn nuts", "nut-free chocolate", "water chestnut"]) vu(x, A("fruitsacoque"), false);
vr("nuts en étape", { etapes: [{ texte: "Fold in the nuts." }] }, A("fruitsacoque"), true); vr("nutmeg en étape", { etapes: [{ texte: "Grate the nutmeg and the coconut." }] }, A("fruitsacoque"), false);
for (const x of ["half-and-half", "half & half", "Monterey Jack", "pepper jack", "Velveeta", "Cool Whip"]) vu(x, A("lactose"), true);
for (const x of ["butter beans", "sunflower seed butter", "apple butter", "peanut butter", "hemp milk", "haricots beurre"]) vu(x, A("lactose"), false);
for (const x of ["quark", "casein", "caséine", "dulce de leche", "butter", "butter beans and butter"]) vu(x, A("lactose"), true);
vu("scampi", A("crustaces"), true); vu("crab apples", A("crustaces"), false); vu("coques de meringue", A("crustaces"), false); vu("glass noodles", A("gluten"), false); vu("egg noodles", A("gluten"), true); vu("Snickers", A("arachide"), true); vu("hoisin sauce", A("soja"), true);
for (const x of ["noix de coco", "lait de coco", "beurre de cacao", "pâtes de fruits", "noix de muscade", "moules à financiers", "cuissot de daim"]) vu(x, A("fruitsacoque"), false);
for (const x of ["beurre de cacahouète", "beurre de cacao", "lait de coco"]) vu(x, A("lactose"), false);
for (const x of ["crackers de riz", "pâtes de fruits", "pâte de coing", "épices à fajitas"]) vu(x, G, false);
for (const x of ["tourteau fromager", "fruits rouges"]) vu(x, A("crustaces"), false);
vu("fruits de saison", A("mollusques"), false); vu("satin", A("arachide"), false); vu("pâtes aux fruits de mer", G, true);
const lab = (nom, attendu) => { n++; const x = String(m.notForMe({ titre: "Plat", ingredients: [{ items: [{ nom }] }] }, A("fruitsacoque"))); if (x !== attendu) { ko++; console.log("KO libellé", nom, x); } };
for (const x of ["granola", "muesli", "pâte à tartiner", "mélange de fruits secs"]) lab(x, "fruitsacoque (may contain)");
for (const x of ["granola aux amandes", "pâte à tartiner aux noisettes", "Nutella"]) lab(x, "fruitsacoque");
for (const t of ["Ajouter le Nutella sur le dessus", "Garnir de praliné", "Napper de pesto", "Étaler la frangipane", "Concasser le nougat", "Parsemer de gianduja", "Étaler la pâte à tartiner", "Mixer les pralines"]) vr(t, { etapes: [{ texte: t }] }, A("fruitsacoque"), true);
vr("moules à financiers en étape", { etapes: [{ texte: "Beurrer les moules à financiers." }] }, A("fruitsacoque"), false);
vr("note d'arachide", { ingredients: [{ items: [{ nom: "huile", note: "d'arachide de préférence" }] }] }, A("arachide"), true);
vr("note pralin", { ingredients: [{ items: [{ nom: "garniture", note: "pralin ou cacahuètes" }] }] }, A("arachide"), true);
vr("groupe Frangipane", { ingredients: [{ groupe: "Frangipane", items: [{ nom: "sucre" }] }] }, A("fruitsacoque"), true);
vr("astuce noix", { astuces: ["Ajouter des noix."] }, A("fruitsacoque"), true);
vr("astuce d'étape", { etapes: [{ texte: "Servir.", astuces: ["Ajouter des cacahouètes."] }] }, A("arachide"), true);
vr("groupe Pâte", { ingredients: [{ groupe: "Pâte", items: [{ nom: "sucre" }] }] }, G, false);
vr("noisette pour la poêle", { ingredients: [{ items: [{ nom: "beurre", note: "une noisette pour la poêle" }] }] }, A("fruitsacoque"), false);
vr("note sans oeufs", { ingredients: [{ items: [{ nom: "sucre", note: "recette sans oeufs" }] }] }, A("oeuf"), false);
vu("une noisette de beurre", A("fruitsacoque"), false); vu("beurre blanc", A("oeuf"), false); vu("noisettes", A("fruitsacoque"), true); vu("2 blancs d'oeufs", A("oeuf"), true); vu("blancs en neige", A("oeuf"), true);
console.log(`${n - ko}/${n} cas justes`); process.exit(ko ? 1 : 0);
