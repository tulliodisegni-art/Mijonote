/* MJNutri : calcul nutritionnel à partir de la table Ciqual 2025 (Anses), Licence Ouverte (Etalab).
   ciqual.json : [code, nom, kcal, prot, gluc, lip, sucres, satures, fibres, sel] pour 100 g (null = absent).
   Règle : mieux vaut « non reconnu » qu'un mauvais aliment. */
(function () {
  'use strict';

  var STOP = set('de d du des la le les l un une a au aux et ou en avec pour type environ mg matiere grasse');
  var CANON = {
    crue: 'cru', cuite: 'cuit', seche: 'sec', sechee: 'sec', fraiche: 'frai', entiere: 'entier',
    blanche: 'blanc', noire: 'noir', verte: 'vert', hachee: 'hache', fumee: 'fume', grillee: 'grille',
    rotie: 'roti', bouillie: 'bouilli', surgelee: 'surgele', salee: 'sale', rapee: 'rape',
    concassee: 'concasse', egouttee: 'egoutte', fondue: 'fondu', moyenne: 'moyen', emiette: 'emiette', tamisee: 'tamise', ecrasee: 'ecrase', vegetale: 'vegetal', ramollie: 'ramolli', pulpe: 'chair', denoyautee: 'denoyaute', pelee: 'pele', rouge: 'rouge', douce: 'doux', moulue: 'moulu', liquid: 'liquide'
  };
  /* mots sans effet sur la composition : ignorés si l'alias / l'aliment ne les contient pas */
  var FILLER = set('bio fermier moyen gro grosse emince emincee coupe morceau rondelle egoutte surgele rape mur mure ferme finement cisele moulu hache ecrase presse fondu mou ramolli pommade tiede chaud tamise bien fraichement cuisson deglacer emiette pele epluche lave denoyaute');
  /* mots descriptifs sans état (cru, cuit, sec, sucré, %) : simple pénalité s'ils manquent, jamais sur le premier mot */
  var SOFT = set('table croquer pur boisson tradition traditionnel francaise chair toute ordinaire courant classique maison');
  /* termes trop vagues : aucune valeur honnête possible */
  var VAGUE = set('legume viande poisson fromage sauce');
  var COOK = set('cuit bouilli roti grille poele vapeur eau saute frit braise four etouffee');

  function set(s) { var o = Object.create(null); s.split(' ').forEach(function (w) { o[w] = 1; }); return o; }

  function tokens(s) {
    s = String(s || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/(\d)[,.](\d)/g, '$1p$2').replace(/[^a-z0-9]+/g, ' ').trim();
    var out = [];
    s.split(' ').forEach(function (w) {
      if (!w) return;
      if (w.length > 3 && /[sx]$/.test(w)) w = w.slice(0, -1);
      w = CANON[w] || w;
      if (!STOP[w]) out.push(w);
    });
    return out;
  }
  function keyOf(t) { return t.slice().sort().filter(function (w, i, a) { return w !== a[i - 1]; }).join(' '); }

  /* code Ciqual : variantes usuelles séparées par | (masses crues / telles qu'achetées) */
  var ALIASES = {
    16400: 'beurre 82|beurre 82 doux|beurre|beurre doux|beurre non salé', 16402: 'beurre demi-sel', 16403: 'beurre salé',
    16415: 'beurre allégé|beurre léger',
    17270: "huile d'olive|huile olive vierge extra|huile d'olive vierge",
    17440: 'huile de tournesol', 17130: 'huile de colza', 17001: 'huile|huile végétale|huile neutre',
    17400: 'huile de sésame|huile de sésame grillé', 17220: 'huile de noix', 17040: "huile d'arachide", 16040: 'huile de coco',
    9436: 'farine|farine de blé|farine T55|farine de blé T55|farine blanche', 9440: 'farine T45|farine de blé T45|farine pâtissière',
    9435: 'farine T65|farine de blé T65', 9445: 'farine T80', 9410: 'farine T110', 9415: 'farine complète|farine de blé complet|farine T150',
    9520: 'farine de riz', 9540: 'farine de sarrasin', 9545: 'farine de maïs',
    9510: "maïzena|fécule de maïs|amidon de maïs", 4090: 'fécule de pomme de terre|fécule',
    22000: 'oeuf|oeufs|oeuf entier|oeuf de poule|oeuf entier cru', 22001: "blanc d'oeuf|oeuf blanc|blanc d'oeuf liquide", 22002: "jaune d'oeuf|oeuf jaune",
    22010: 'oeuf dur|oeuf cuit dur', 22011: 'oeuf poché',
    19041: 'lait|lait demi-écrémé|lait de vache|lait demi-écrémé UHT', 19023: 'lait entier|lait entier UHT', 19050: 'lait écrémé',
    19026: 'lait concentré non sucré', 19027: 'lait concentré sucré', 19054: 'lait en poudre écrémé|poudre de lait écrémé',
    18041: 'lait de coco|crème de coco liquide', 18107: "lait d'amande|boisson à l'amande|lait d'amande sans sucre|lait d'amande sans sucres ajoutés", 18900: 'lait de soja|boisson au soja|boisson soja nature',
    18899: "lait d'avoine|boisson à l'avoine|boisson avoine",
    19410: 'crème fraîche|crème fraîche épaisse|crème épaisse|crème fraîche entière|crème entière épaisse|crème fraîche épaisse 30|crème épaisse 30|crème fraîche 30|crème fraîche entière 30',
    19417: 'crème liquide|crème liquide entière|crème fleurette|crème entière liquide|crème entière|crème liquide 30|crème fraîche liquide|crème fraîche liquide 30|crème fraîche liquide entière',
    19431: 'crème fraîche légère 15|crème légère 15|crème fraîche légère|crème légère|crème épaisse légère|crème fraîche épaisse légère|crème fraîche 15|crème fraîche épaisse 15|crème épaisse 15',
    19436: 'crème liquide légère|crème légère liquide|crème liquide 15|crème légère fluide|crème liquide 12|crème liquide 18',
    19593: 'yaourt|yaourt nature|yogourt nature', 19594: 'yaourt nature 0|yaourt 0', 19860: 'yaourt grec|yaourt à la grecque|yaourt grec nature',
    19646: 'fromage blanc|fromage blanc nature|fromage blanc 3|fromage blanc nature 3|faisselle', 19644: 'fromage blanc 0|fromage blanc nature 0|fromage blanc maigre|yaourt grec 0|yaourt grec nature 0|yaourt à la grecque 0|yaourt à la grecque nature 0',
    19711: 'fromage blanc entier|fromage blanc 8|fromage blanc 7', 19663: 'petit suisse 0', 19666: 'petit suisse|petit suisse nature|petit suisse nature 10|petit suisse 10',
    12068: 'fromage frais|fromage frais à tartiner|fromage à tartiner|philadelphia|cream cheese|st moret|saint moret|fromage frais à tartiner nature',
    19584: 'mascarpone', 19585: 'ricotta', 12120: 'parmesan|parmigiano|parmigiano reggiano|fromage parmesan',
    12118: 'emmental râpé|fromage râpé', 12115: 'emmental|emmenthal', 12114: 'gruyère|gruyère râpé', 12110: 'comté|comté râpé',
    19590: 'mozzarella|mozzarella di vache|boule de mozzarella', 19591: 'mozzarella di bufala|mozzarella bufflonne',
    12066: 'feta|fromage feta', 12812: 'bûche de chèvre|chèvre bûche|fromage de chèvre', 12805: 'chèvre frais|fromage de chèvre frais',
    12726: 'cheddar', 12749: 'raclette|fromage à raclette', 12045: 'reblochon', 12500: 'roquefort', 12001: 'camembert', 12524: 'gorgonzola',
    9810: 'pâtes|pâtes sèches|pâtes crues|pâtes sèches crues|spaghetti|spaghettis|penne|tagliatelles sèches|tagliatelle|fusilli|coquillettes|macaroni|farfalle|linguine|rigatoni|lasagnes sèches|feuilles de lasagne|plaques de lasagne',
    9870: 'pâtes complètes|pâtes au blé complet|spaghetti complets', 9815: 'pâtes fraîches|tagliatelles fraîches', 9811: 'pâtes cuites', 9821: 'pâtes aux oeufs',
    36018: 'blanc de poulet cuit|filet de poulet cuit|poulet filet cuit|blanc de poulet grillé',
    9100: 'riz|riz blanc|riz cru|riz long|riz rond|riz arborio|riz à risotto|riz carnaroli|riz à sushi|riz long grain',
    9119: 'riz basmati|riz thaï|riz jasmin|riz parfumé|riz thaï ou basmati', 9102: 'riz complet', 9101: 'riz étuvé',
    9104: 'riz cuit|riz blanc cuit', 9125: 'riz basmati cuit',
    9610: 'semoule|semoule de blé|semoule de blé dur|semoule fine|semoule de blé dur crue|semoule crue', 9681: 'semoule de couscous|graine de couscous|couscous semoule|semoule couscous|couscous|couscous cru|couscous sec|couscous moyen|semoule de couscous crue|graine de couscous crue',
    9340: 'quinoa', 9690: 'boulgour|boulghour', 9614: 'polenta|semoule de maïs', 32140: "flocons d'avoine|avoine flocons|porridge flocons",
    9900: 'vermicelles de riz|nouilles de riz', 9863: 'nouilles aux oeufs|nouilles chinoises', 26264: 'gnocchi|gnocchi de pomme de terre',
    7001: 'pain|pain blanc|baguette|pain baguette|pain baguette farine de blé tendre|pain baguette courante|baguette courante|pain courant', 7200: 'pain de mie|pain de mie blanc', 7110: 'pain complet', 7100: 'pain de campagne',
    7259: 'pain burger|pain à burger|bun|pain hamburger|buns', 7180: 'pain pita|pita', 7815: 'tortilla|tortilla de blé|tortilla blé|wrap|galette de blé', 7813: 'tortilla de maïs',
    7500: 'chapelure|panko', 7740: 'brioche',
    23420: 'pâte feuilletée', 23424: 'pâte feuilletée pur beurre', 23410: 'pâte brisée', 23414: 'pâte brisée pur beurre', 23440: 'pâte sablée',
    37001: 'pâte à pizza|pâte pizza', 51550: 'feuille de brick|pâte à brick|brick',
    31016: 'sucre|sucre blanc|sucre en poudre|sucre semoule|sucre fin|sucre cristal|sucre glace|sucre en morceaux|sucre de table|sucre blanc ou saccharose|saccharose|sucre blanc de canne',
    31017: 'sucre roux|cassonade|sucre brun|sucre de canne|sucre complet|vergeoise|sucre de canne roux|sucre de canne brut|sucre de canne complet', 31044: 'sucre vanillé',
    31008: 'miel|miel toutes fleurs|miel liquide|miel d\'acacia', 31034: "sirop d'érable", 31089: "sirop d'agave",
    31085: 'chocolat à pâtisser|chocolat noir à pâtisser|chocolat pâtissier', 31005: 'chocolat noir|chocolat noir 50',
    31074: 'chocolat noir 70', 31004: 'chocolat au lait|chocolat lait', 31010: 'chocolat blanc',
    18100: 'cacao en poudre non sucré|cacao|cacao en poudre|cacao non sucré|poudre de cacao|cacao maigre|cacao maigre en poudre|cacao maigre en poudre non sucré|cacao amer|cacao en poudre sans sucre|cacao amer en poudre', 31032: 'pâte à tartiner|nutella|pâte à tartiner chocolat noisette',
    31024: 'confiture de fraise', 31037: "confiture d'abricot",
    11046: 'levure chimique|levure|sachet de levure chimique', 11045: 'levure de boulanger|levure boulangère|levure de boulanger sèche|levure de boulanger déshydratée',
    11010: 'levure de boulanger fraîche|levure fraîche|levure de boulanger pressée|levure pressée', 11507: 'bicarbonate|bicarbonate de soude|bicarbonate alimentaire',
    11009: 'levure maltée|levure de bière', 11007: 'gélatine|feuille de gélatine', 11065: 'extrait de vanille|vanille liquide|arôme vanille', 11057: 'gousse de vanille|vanille',
    36017: 'poulet|blanc de poulet|filet de poulet|poulet filet|poulet blanc|escalope de poulet|poulet filet sans peau|blanc de poulet sans peau',
    36016: 'poulet entier', 36002: 'cuisse de poulet', 36019: 'haut de cuisse de poulet', 36023: 'aile de poulet',
    36304: 'escalope de dinde|blanc de dinde cru|filet de dinde|dinde', 36206: 'magret de canard|magret',
    6254: 'steak haché|boeuf haché|viande hachée|viande de boeuf hachée|viande hachée de boeuf|steak haché 15|viande hachée boeuf 15|viande de boeuf haché 15',
    6250: 'steak haché 5|boeuf haché 5|viande hachée 5|viande hachée boeuf 5|viande de boeuf haché 5', 6252: 'steak haché 10|boeuf haché 10|viande hachée 10|viande hachée boeuf 10|viande de boeuf haché 10', 6256: 'steak haché 20|boeuf haché 20|viande hachée 20|viande hachée boeuf 20|viande de boeuf haché 20',
    6201: 'steak|steak de boeuf|bifteck|boeuf steak', 6231: 'boeuf bourguignon viande|boeuf à bourguignon|viande à bourguignon|boeuf à braiser',
    6206: 'rumsteck', 6116: 'filet de boeuf', 6103: 'entrecôte',
    28204: 'filet mignon|filet mignon de porc|porc filet mignon', 28300: 'rôti de porc', 28302: 'échine de porc|sauté de porc', 28100: 'côte de porc',
    30050: 'chair à saucisse', 30110: 'saucisse de toulouse|saucisse', 30150: 'merguez', 30315: 'chorizo',
    6521: 'escalope de veau', 21502: "gigot d'agneau", 34001: 'lapin|viande de lapin',
    28501: 'lardons allumettes|lardons|lardons nature|allumettes de porc', 28720: 'lardons fumés|poitrine fumée lardons', 28502: 'poitrine fumée|lard fumé|lard fumé cru|poitrine fumée crue',
    28900: 'jambon|jambon blanc|jambon cuit|jambon de paris', 28963: 'jambon de poulet|blanc de poulet en tranche', 28964: 'jambon de dinde|blanc de dinde',
    28800: 'jambon cru', 28811: 'jambon de bayonne', 28727: 'bacon|filet de bacon', 28858: 'pancetta',
    26036: 'saumon sans peau|pavé de saumon sans peau|filet de saumon sans peau|saumon|saumon frais|filet de saumon|pavé de saumon|saumon cru', 26037: 'saumon fumé',
    26043: 'cabillaud|filet de cabillaud|dos de cabillaud', 26006: "colin d'alaska|lieu d'alaska|colin|lieu d'alaska",
    26123: 'maquereau en boîte|maquereau en conserve|maquereau au naturel|maquereau au naturel en boîte|filet de maquereau en boîte|filet de maquereau en conserve|filet de maquereau au naturel', 26086: 'maquereau à la tomate|maquereau sauce tomate|filet de maquereau à la tomate', 26096: 'maquereau à la moutarde|filet de maquereau à la moutarde',
    7352: 'galette de riz|galette de riz soufflé|galette de riz nature|galette de riz complet',
    26039: 'thon|thon au naturel|thon en boîte|thon en conserve|thon au naturel en conserve|thon naturel en boîte|thon au naturel égoutté', 26053: 'thon frais|thon cru|steak de thon',
    26180: "thon à l'huile", 26034: "sardines à l'huile|sardine à l'huile", 26040: "sardines à l'huile d'olive", 26035: 'sardines à la tomate',
    10021: 'crevettes|crevettes crues|crevettes décortiquées', 10007: 'crevettes cuites|crevettes décortiquées cuites', 10045: 'noix de saint-jacques|saint-jacques',
    26046: 'surimi', 26177: "anchois|anchois à l'huile|anchois en conserve|anchois en conserve égoutté",
    20904: 'tofu|tofu nature|tofu ferme', 20906: 'tofu soyeux', 20912: 'tofu fumé', 20917: 'tempeh', 25598: 'seitan',
    4008: 'pommes de terre à chair ferme|pomme de terre|pommes de terre crues|patate', 4003: 'pomme de terre cuite|pommes de terre vapeur', 4101: 'patate douce', 4102: 'patate douce cuite',
    20034: 'oignon', 20239: 'oignon jaune', 20238: 'oignon rouge', 20097: 'échalote', 11000: 'ail|gousse d\'ail', 11023: 'ail en poudre|ail semoule',
    20385: 'tomate|tomates fraîches', 20172: 'tomate cerise', 20169: 'tomates concassées|tomates concassées en boîte|chair de tomate|pulpe de tomate',
    20048: 'tomates pelées|tomates pelées en boîte|tomates en boîte', 20260: 'coulis de tomate|purée de tomate|passata', 20068: 'concentré de tomate|tomate concentré|concentré de tomates appertisé|concentré de tomate appertisé',
    20268: 'double concentré de tomate', 20189: 'tomates séchées', 20256: "tomates séchées à l'huile", 11107: 'sauce tomate|sauce tomate cuisinée',
    20009: 'carotte', 20020: 'courgette', 20053: 'aubergine', 20041: 'poivron', 20087: 'poivron rouge', 20085: 'poivron vert', 20168: 'poivron jaune',
    20056: 'champignon|champignons de paris|champignon de paris frais', 20057: 'brocoli|brocolis', 20016: 'chou-fleur',
    20059: 'épinard|épinards frais|pousses épinard', 20061: 'haricots verts', 20039: 'poireau|blanc de poireau', 20019: 'concombre',
    20023: 'céleri|céleri branche|branche de céleri', 20055: 'céleri-rave', 20031: 'laitue|salade', 25604: 'salade verte', 20217: 'roquette', 20099: 'mâche',
    20138: 'butternut|courge butternut', 20132: 'potimarron', 20044: 'potiron', 20139: 'courge', 20072: 'petits pois|petits pois frais', 20084: 'petits pois surgelés',
    20066: 'maïs|maïs en boîte|maïs doux|maïs en conserve', 20028: 'fenouil', 20064: 'navet', 20181: 'panais', 20026: 'endive', 20091: 'betterave crue', 20003: 'betterave|betterave cuite',
    20279: 'asperge verte', 20045: 'radis', 20069: 'chou vert|chou', 20116: 'chou blanc', 20014: 'chou rouge', 13004: 'avocat', 13186: 'olives noires', 13033: 'olives vertes|olive verte conserve|olives vertes en conserve|olives vertes en saumure|olives vertes dénoyautées', 13184: 'olives',
    11004: 'cornichons', 11040: 'câpres|câpres au vinaigre|câpre conserve au vinaigre',
    20359: 'lentilles|lentilles sèches|lentilles crues', 20585: 'lentilles vertes', 20535: 'lentilles corail', 20586: 'lentilles blondes', 20360: 'lentilles cuites',
    20532: 'pois chiches|pois chiches en boîte|pois chiches en conserve|pois chiches égouttés', 20516: 'pois chiches secs', 20507: 'pois chiches cuits',
    20524: 'haricots rouges|haricots rouges en boîte|haricots rouges en conserve', 20525: 'haricots rouges secs', 20503: 'haricots rouges cuits',
    20511: 'haricots blancs|haricots blancs en boîte|haricots blancs en conserve', 20501: 'haricots blancs secs', 20502: 'haricots blancs cuits',
    13009: 'citron|citron jaune|citron pulpe et jus|citron pulpe', 13067: 'citron vert', 13125: 'zeste de citron', 2028: 'jus de citron', 2031: 'jus de citron vert', 2070: "jus d'orange|jus d'orange pur jus|jus d'orange pur jus non concentré|pur jus d'orange", 2074: 'jus de pomme',
    13005: 'banane', 13039: 'pomme', 13037: 'poire', 13034: 'orange', 13014: 'fraise', 13015: 'framboise', 13028: 'myrtille', 13025: 'mangue', 13002: 'ananas',
    13021: 'kiwi', 13000: 'abricot', 13043: 'pêche', 13046: 'raisins secs', 13042: 'pruneaux', 13178: 'cranberries séchées|canneberges séchées|canneberge séchée sucrée|cranberry séchée sucrée|canneberge séchée|cranberry séchée', 13997: 'fruits rouges',
    13038: 'compote de pomme|compote',
    15000: 'amandes|amande sèche|amande séchée|amande entière|amande entière sèche|amande entière séchée|amande sèche crue|amandes entières avec peau', 15041: "poudre d'amande|amandes en poudre|amandes émondées|amandes effilées", 15005: 'noix|cerneaux de noix', 15004: 'noisettes', 15054: 'noix de cajou|cajou',
    15001: 'cacahuètes', 15044: 'pistaches', 15025: 'pignons|pignons de pin', 15010: 'graines de sésame|sésame', 15047: 'graines de chia|chia',
    15034: 'graines de lin', 15064: 'graines de courge', 15011: 'graines de tournesol', 15007: 'noix de coco râpée|coco râpée', 15026: 'noix de pécan',
    15202: 'beurre de cacahuète|purée de cacahuète', 15203: 'tahin|tahini|purée de sésame',
    11017: 'sel|sel fin|gros sel|fleur de sel|sel de cuisine|sel de mer|sel marin|sel iodé|sel blanc', 11015: 'poivre|poivre noir|poivre moulu', 11049: 'paprika|paprika fumé', 11042: 'cumin', 11005: 'curry|curry en poudre|poudre de curry',
    11089: 'curcuma', 11025: 'cannelle', 11048: 'muscade|noix de muscade', 11074: 'gingembre|gingembre frais', 11006: 'gingembre en poudre|gingembre moulu', 11088: 'piment de cayenne|piment en poudre',
    11014: 'persil', 11033: 'basilic', 11094: 'coriandre|coriandre fraîche', 11027: 'menthe', 11003: 'ciboulette|ciboule', 11093: 'aneth',
    11038: 'thym|thym séché', 11035: 'origan', 11060: 'herbes de provence', 11068: 'romarin', 11053: 'laurier|feuille de laurier|laurier feuille séchée|laurier feuille sec|feuille de laurier séchée|laurier sec',
    11013: 'moutarde|moutarde de dijon', 11021: "moutarde à l'ancienne", 11018: 'vinaigre|vinaigre blanc', 11090: 'vinaigre de cidre', 11091: 'vinaigre balsamique', 11220: 'vinaigre de vin|vinaigre de vin rouge',
    11104: 'sauce soja|sauce soja salée', 11216: 'sauce soja sucrée', 11054: 'mayonnaise', 11008: 'ketchup', 11179: 'pesto|sauce pesto|pesto vert', 11210: 'pesto rosso', 11194: 'nuoc mam|sauce poisson', 11112: 'harissa', 20916: 'miso',
    25947: 'bouillon de volaille|bouillon de poulet', 25948: 'bouillon de légumes', 25930: 'bouillon de boeuf',
    11174: 'bouillon cube de volaille|cube de bouillon de volaille|bouillon de volaille déshydraté', 11041: 'bouillon cube de légumes|cube de bouillon de légumes|bouillon cube|cube de bouillon', 11001: 'bouillon cube de boeuf|cube de bouillon de boeuf',
    10014: 'moules', 15013: 'crème de marrons', 4004: 'chips|chips de pomme de terre', 8328: 'foie gras cru|foie gras de canard cru', 8321: 'foie gras', 6560: 'veau|viande de veau|sauté de veau|épaule de veau', 6522: 'veau rumsteck|quasi de veau|noix de veau', 7114: 'matza|pain azyme|galette de matza|matsa', 32006: 'riz soufflé|riz soufflé nature', 32005: 'corn flakes|corn flakes nature|pétales de maïs|pétales de maïs nature', 24015: 'biscuit petit beurre|biscuit type petit beurre|petit beurre|biscuit sec petit beurre', 19600: 'yaourt nature entier|yaourt entier|yaourt au lait entier|yaourt nature au lait entier', 13032: 'olive noire conserve|olives noires en conserve|olives noires en saumure|olives noires dénoyautées', 20035: 'oignon cuit|oignon cuit à l\'eau', 13008: 'cerise|cerises fraîches', 13583: 'quetsche|prune quetsche', 7007: 'baguette de tradition|baguette de tradition française|baguette tradition|pain de tradition', 1006: 'vin muscat|muscat|vin doux|vin doux naturel', 18004: 'café|café infusé|café liquide|café noir|café filtre|café fort|café infusé non sucré', 6003: 'basse côte|boeuf basse côte', 6240: 'boeuf collier|boeuf collier maigre et gras|collier de boeuf|boeuf collier cru',
    28472: 'porc haché|viande de porc hachée',
    13026: 'melon', 13036: 'pastèque', 13024: 'clémentine|mandarine', 13023: 'litchi', 13018: 'grenade', 13011: 'dattes|datte sèche',
    18904: 'lait de riz|boisson au riz', 11214: 'crème de soja|crème soja', 16401: 'beurre clarifié|ghee', 7004: 'pain grillé',
    10001: 'calamar|calmar|encornet', 30999: 'confiture', 16601: 'margarine', 36005: 'poulet rôti|poulet cuit',
    5215: 'vin blanc|vin blanc sec', 5214: 'vin rouge', 5001: 'bière', 5006: 'cidre', 1004: 'rhum|rhum 40', 18066: 'eau|eau chaude|eau tiède|eau froide|eau du robinet|eau de robinet|eau de boisson|eau de boisson du robinet|eau de boisson du réseau|eau de distribution|eau du réseau|eau potable'
  };

  /* Aliments absents de Ciqual : valeur MOYENNE des étiquettes du commerce, pour 100 g.
     Jamais présentés comme Ciqual : la fiche les montre « étiquette moyenne ».
     [code négatif, nom, kcal, prot, gluc, lip, sucres, satures, fibres, variantes] */
  var EXTRAS = [
    [-1, 'Skyr nature', 63, 11, 4, 0.2, 4, 0.1, 0, 'skyr|yaourt skyr|skyr 0|yaourt protéiné|yaourt protéiné nature|yaourt protéiné 0|yaourt riche en protéines|fromage blanc protéiné'],
    [-2, 'Whey / protéine en poudre', 380, 78, 6, 6, 4, 3, 0, 'whey|whey en poudre|poudre de protéine whey|protéine whey en poudre|whey protéine en poudre|whey protéine|protéine whey|protéine de whey|whey neutre|whey vanille|whey chocolat|whey isolate|isolat de whey|isolat de protéine de lactosérum|protéine en poudre|protéine en poudre vanille|protéine en poudre chocolat|poudre de protéine|poudre protéinée|protéine de lactosérum'],
    [-3, 'Cottage cheese', 98, 11, 3.4, 4.3, 2.7, 2.7, 0, 'cottage cheese|cottage|fromage cottage'],
    [-4, 'Protéine végétale en poudre (pois, soja)', 380, 80, 4, 6, 1, 1, 3, 'protéine de pois|isolat de protéine de pois|protéine de pois en poudre|protéine végétale en poudre'],
    [-5, 'Edamame écossés', 121, 11.9, 8.9, 5.2, 2.2, 0.6, 5.2, 'edamame|edamame écossé|fève edamame|fève de soja edamame'],
    [-6, 'Mozzarella allégée', 165, 19, 1.5, 9, 1, 6, 0, 'mozzarella light|mozzarella allégée|mozzarella légère|boule de mozzarella light|boule de mozzarella allégée']
  ];
  /* rien dans l'assiette côté énergie : sel et eau (toute quantité), épices et herbes en toute petite quantité (< 5 g) */
  var ZERO_ALWAYS = { 11017: 1, 18066: 1 };
  var ZERO_TINY = set('11015 11049 11042 11005 11089 11025 11048 11088 11014 11033 11094 11027 11003 11093 11038 11035 11060 11068 11053 11006');
  var TINY_RE = /^(sel|poivre|eau|piment|epices?|herbes?|quatre[- ]epices|ras[- ]el[- ]hanout|garam|edulcorant|stevia)\b/;
  var WATERY_RE = /^eau de fleurs? d.oranger\b/i;
  function isZero(nom, code, g) {
    if (ZERO_ALWAYS[code] || WATERY_RE.test(String(nom || '').trim())) return true;
    if (!(g < 5)) return false;
    return !!ZERO_TINY[code] || (!code && TINY_RE.test(String(nom || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()));
  }

  var extraMap = Object.create(null);
  function extraKey(t) { return keyOf(t.filter(function (w) { return !FILLER[w] && w !== 'nature'; })); }
  EXTRAS.forEach(function (e) { e[9].split('|').forEach(function (p) { extraMap[extraKey(tokens(p))] = e[0]; }); });

  var aliasMap = Object.create(null);
  Object.keys(ALIASES).forEach(function (code) {
    ALIASES[code].split('|').forEach(function (p) { aliasMap[keyOf(tokens(p))] = +code; });
  });

  var foods = null, byCode = null, byName = null, cache = null;

  function index(rows) {
    byCode = Object.create(null); byName = Object.create(null); cache = Object.create(null);
    foods = rows.map(function (r) {
      var name = r[1], main = name.replace(/\([^)]*\)/g, ' ');
      var f = { code: r[0], name: name, v: r.slice(2), all: tokens(name), main: tokens(main), head: tokens(name.split(/,(?!\d)/)[0]) };
      f.has = Object.create(null); f.all.forEach(function (w) { f.has[w] = 1; });
      /* énergie absente de la table mais P, G, L connus : 4P + 4G + 9L + 2 × fibres, marqué « estimé » */
      if (f.v[0] === null && f.v[1] !== null && f.v[2] !== null && f.v[3] !== null) {
        f.v[0] = Math.round(4 * f.v[1] + 4 * f.v[2] + 9 * f.v[3] + 2 * (f.v[6] || 0));
        f.est = true;
      }
      byCode[f.code] = f; byName[f.all.join(' ')] = f;
      return f;
    });
    EXTRAS.forEach(function (e) { byCode[e[0]] = { code: e[0], name: e[1], v: e.slice(2, 9).concat([null]), label: true }; });
  }

  function load(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('ciqual.json : HTTP ' + r.status);
      return r.json();
    }).then(index);
  }

  function fromAlias(t) {
    var strip = function (a, bag) { return a.filter(function (w, i) { return !(bag[w] && (bag === FILLER || i > 0)); }); };
    /* du plus fidèle au plus dépouillé : tel quel, sans mots descriptifs, sans mots de préparation */
    var tries = [t, strip(t, SOFT), strip(t, FILLER), strip(strip(t, SOFT), FILLER)], i, c, w;
    for (i = 0; i < tries.length; i++) {
      c = aliasMap[keyOf(tries[i])];
      if (c && byCode[c]) return byCode[c];
    }
    /* « X, cru » : autorisé seulement si la cible de X n'est ni cuite, ni fumée, ni en conserve */
    for (i = 0; i < tries.length; i++) {
      w = tries[i].filter(function (x) { return x !== 'cru'; });
      if (!w.length || w.length === tries[i].length) continue;
      c = aliasMap[keyOf(w)];
      if (c && byCode[c] && !/cuit|fumé|appertis|bouilli/i.test(byCode[c].name)) return byCode[c];
    }
    return null;
  }

  function score(q, has, f, wantCooked) {
    /* le premier mot (l'aliment principal) doit être le même des deux côtés */
    if (q[0] !== f.head[0]) return 0;
    var i, w, penalty = 0;
    for (i = 0; i < q.length; i++) {
      w = q[i];
      if (f.has[w] || FILLER[w] || w === 'nature') continue;
      if (w === 'cru' && !f.has.cuit) continue;
      if (w === 'frai' && !(f.has.sec || f.has.fume || f.has.appertise || f.has.cuit)) continue;
      if (i && SOFT[w]) { penalty += 0.05; continue; }
      return 0; /* un mot demandé est absent */
    }
    if (has.cru && f.has.cuit) return 0;
    if (wantCooked && f.has.cru) return 0;
    var s = 1 - penalty;
    for (i = 0; i < f.main.length; i++) {
      w = f.main[i];
      if (has[w] || w === 'cru') continue;
      if (COOK[w]) s -= wantCooked ? 0.02 : 0.2;
      else if (w === 'preemballe' || w === 'aliment' || w === 'sel' || w === 'ajoute' || w === 'san') s -= 0.02;
      else s -= f.head.indexOf(w) >= 0 ? 0.45 : 0.13; /* « Crème de cassis » n'est pas « crème » */
    }
    if (f.code >= 25000 && f.code < 26000) s -= 0.15; /* plats composés */
    if (f.has.bebe || f.has.nourrisson || f.has.infantile) s -= 0.6;
    if (f.has.preleve) s -= 0.3; /* variétés d'outre-mer */
    if (f.v[0] === null || f.est) s -= 0.05;
    return s;
  }

  function differs(a, b) { /* deux candidats ex æquo mais nutritionnellement différents */
    return [0, 1, 3].some(function (k) {
      var x = a.v[k], y = b.v[k];
      if (x === null || y === null) return false;
      return Math.abs(x - y) > Math.max(k === 0 ? 25 : 3, 0.2 * Math.max(x, y));
    });
  }

  /* « 60-70 % de cacao », « margarine végétale, 80 % MG » : la teneur choisit la ligne Ciqual, à condition
     qu'aucun autre mot (noisette, orange, fourré, allégé…) ne désigne un autre produit */
  var CHOCO = set('chocolat noir cacao dessert patisser patissier minimum amer tablette degustation a');
  var MARG = set('margarine vegetal doux tartinable tartiner sel demi');
  function byPercent(t) {
    var allowed = t[0] === 'margarine' ? MARG : t[0] === 'chocolat' && t.indexOf('noir') > 0 ? CHOCO : null;
    if (!allowed) return null;
    var nums = [], i;
    for (i = 0; i < t.length; i++) {
      if (/^\d+(p\d+)?$/.test(t[i])) nums.push(parseFloat(t[i].replace('p', '.')));
      else if (allowed === MARG && /^(allege|allegee|leger|legere)$/.test(t[i]) && /(^| )\d/.test(t.join(' '))) continue;
      else if (!allowed[t[i]] && !SOFT[t[i]] && !FILLER[t[i]]) return null;
    }
    var pct = nums.length ? nums.reduce(function (a, b) { return a + b; }, 0) / nums.length : null;
    var code;
    if (allowed === CHOCO) {
      var baking = t.indexOf('dessert') > 0 || t.indexOf('patisser') > 0 || t.indexOf('patissier') > 0;
      code = pct !== null && pct >= 63 ? 31074 : baking ? 31085 : 31005;
    } else {
      var salt = t.indexOf('sel') > 0;
      if (pct === null) code = salt ? 16602 : 16601;
      else if (pct > 62) code = salt ? 16593 : 16590;
      else if (pct > 41) code = salt ? 16594 : 16591;
      else code = salt ? 16600 : 16592;
    }
    return byCode[code] || null;
  }

  function find(name) {
    var t = tokens(name);
    if (!t.length || (t.length === 1 && VAGUE[t[0]])) return null;
    var x = extraMap[extraKey(t)];
    if (x) return { f: byCode[x], score: 1 };
    /* poudres de protéines, quel que soit l'intitulé (« Protéines de lactosérum (whey) en poudre »…) : elles pèsent lourd
       dans une version « plus protéinée », on ne les laisse jamais sans valeur (test du 24/12/2026) */
    var hasT = function (re) { return t.some(function (w) { return re.test(w); }); };
    if (hasT(/^(whey|lactoserum)$/)) return { f: byCode[-2], score: 0.95 };
    if (hasT(/^proteine?$/) && hasT(/^poudre$/)) return { f: byCode[hasT(/^(poi|soja|vegetale?|riz|chanvre)$/) ? -4 : -2], score: 0.9 };
    var f = byName[t.join(' ')] || byPercent(t) || fromAlias(t);
    if (f) return { f: f, score: 1 };
    var has = Object.create(null); t.forEach(function (w) { has[w] = 1; });
    var wantCooked = t.some(function (w) { return COOK[w] && w !== 'eau'; });
    var res = [], i, s;
    for (i = 0; i < foods.length; i++) {
      s = score(t, has, foods[i], wantCooked);
      if (s >= 0.6) res.push({ f: foods[i], score: s });
    }
    if (!res.length) return null;
    res.sort(function (a, b) { return b.score - a.score || a.f.main.length - b.f.main.length || a.f.code - b.f.code; });
    var best = res[0];
    if (best.score < 0.99) {
      for (i = 1; i < res.length && best.score - res[i].score < 0.05; i++) if (differs(best.f, res[i].f)) return null;
    }
    return best;
  }

  function match(name) {
    if (!foods) return null;
    var k = String(name || '');
    if (!(k in cache)) {
      var r = find(k);
      cache[k] = r ? { code: r.f.code, name: r.f.name, score: Math.round(r.score * 100) / 100 } : null;
    }
    var m = cache[k];
    return m ? { code: m.code, name: m.name, score: m.score } : null;
  }

  /* clé de sortie -> position dans v */
  var NUT = { kcal: 0, proteines: 1, glucides: 2, lipides: 3, sucres: 4, satures: 5, fibres: 6 };

  function compute(items, portions) {
    if (!foods) throw new Error('MJNutri.load() doit être terminé avant compute()');
    var n = portions > 0 ? +portions : 1;
    var total = {}, missing = {}, matched = [], unmatched = [], gAll = 0, gOk = 0;
    Object.keys(NUT).forEach(function (k) { total[k] = 0; });
    (items || []).forEach(function (it) {
      var g = Number(String(it.g).replace(',', '.'));
      var known = isFinite(g) && g >= 0 && it.g !== null && it.g !== '';
      var m = match(it.nom);
      var zero = known && isZero(it.nom, m && m.code, g);
      if (zero) { matched.push({ ing: it.ing, nom: it.nom, code: m ? m.code : 0, ciqualName: m ? m.name : '', g: g, kcal: 0, zero: true }); return; }
      /* le sel, l'eau et les épices ne comptent pas non plus dans la couverture : 1 l d'eau ne « vérifie » rien */
      if (known) gAll += g;
      if (!m || !known) { unmatched.push({ ing: it.ing, nom: it.nom, g: known ? g : null, estime: it.estime === true }); return; }
      gOk += g;
      var f = byCode[m.code], v = f.v;
      matched.push({ ing: it.ing, nom: it.nom, estime: it.estime === true, code: m.code, ciqualName: m.name, g: g,
        kcal: v[0] === null ? null : Math.round(v[0] * g / 100), label: !!f.label, estimated: !!f.est });
      Object.keys(NUT).forEach(function (k) {
        var x = v[NUT[k]];
        if (x === null) { if (g > 0) (missing[k] || (missing[k] = [])).push(m.name); }
        else total[k] += x * g / 100;
      });
    });
    var out = {};
    Object.keys(NUT).forEach(function (k) {
      var x = total[k] / n;
      out[k] = k === 'kcal' ? Math.round(x) : Math.round(x * 10) / 10;
    });
    out.matched = matched;
    out.unmatched = unmatched;
    out.coverage = gAll ? Math.round(gOk / gAll * 1000) / 1000 : 0;
    out.incomplete = Object.keys(missing); /* nutriments sous-estimés */
    out.incompleteDetails = missing;       /* nutriment -> aliments sans valeur */
    return out;
  }

  window.MJNutri = { load: load, match: match, compute: compute };
})();
