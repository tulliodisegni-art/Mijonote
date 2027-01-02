// La fenêtre « Partager › Mijonote » (importer → travail, mode « attente ») : la recette s'affiche sans attendre la pesée,
// la pesée est ajoutée au moment de ranger. Faux réseau et fausse base : aucun appel à une IA ni à Supabase.
import { chargeServeur } from "../lecture/moteur.mjs";
const serveur = await chargeServeur();
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PIXEL = "data:image/png;base64,iVBORw0KGgo=";
const RECETTE = { titre: "Gâteau au yaourt", type: "sucré", categorie: "Gâteau", portions: 4, ingredients: [{ groupe: "", items: [{ q: 200, unite: "g", nom: "farine" }] }], etapes: [{ titre: "Mélanger", texte: "Mélanger." }, { titre: "Verser", texte: "Verser dans le moule." }, { titre: "Cuire", texte: "Cuire au four 30 minutes." }] };
const LEGENDE = "200 g de farine, mélanger avec le lait et les œufs, puis cuire au four 30 minutes à 180 °C";
const PESEE = { portions: 8, pesees: [{ ing: "200 g de farine", nom: "Farine de blé", g: 200 }], nutrition: { kcal: 100, proteines: 3, glucides: 20, lipides: 1 }, sport: ["léger"] };

async function joue({ attente = true, recetteMs = 50, peseeMs = 50, recette = { recettes: [RECETTE] }, pesee = PESEE, choix = "garder", choixMs = 100, legende = LEGENDE, vite = null, reglages = {} }) {
  const e = { ligne: null, docs: [], photos: new Set(), vuAt: 0, debut: Date.now(), efforts: [], demandes: [] };
  const sb = {
    rpc: async () => ({ data: true }),
    storage: { from: () => ({ upload: async (p) => { e.photos.add(p); return {}; }, remove: async (l) => { l.forEach((p) => e.photos.delete(p)); return {}; } }) },
    from(table) {
      let op = "select", v = null; const si = {};
      const q = {
        select: () => q, like: () => q, limit: () => q, or: () => q, eq: (c, x) => { si[c] = x; return q; },
        update: (x) => { op = "update"; v = x; return q; },
        insert: async (x) => { e.ligne = { ...x }; return {}; },
        upsert: async (l) => { e.docs.push(structuredClone(l.data)); return {}; },
        maybeSingle: async () => ({ data: table === "mj_demandes" ? { owner: "banc" } : e.ligne && { ...e.ligne } }),
        then: (ok, ko) => {
          let data = [];
          if (op === "update" && table === "mj_envois" && (!si.etat || si.etat === e.ligne.etat)) {
            Object.assign(e.ligne, v); data = [{ id: e.ligne.id }];
            if (v.etat === "lu") { e.vuAt = Date.now() - e.debut; if (choix) setTimeout(() => { e.ligne.etat = choix; }, choixMs); }
          }
          return Promise.resolve({ data, count: 0 }).then(ok, ko);
        },
      };
      return q;
    },
  };
  const avant = { fetch: globalThis.fetch, Deno: globalThis.Deno, log: console.log };
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://api.anthropic.com")) return { ok: false, status: 503, json: async () => ({}) };
    const b = JSON.parse(init.body), p = b.messages[0].content.startsWith("Tu es un diététicien");
    e.efforts.push(b.output_config.effort);
    const sans = b.thinking?.type === "disabled"; if (!p) e.demandes.push(sans ? "vite" : "normale"); else if (sans) e.demandes.push("pesée vite");
    await dormir(p ? peseeMs : recetteMs);
    const o = p ? pesee : sans ? vite || recette : recette;
    return o ? { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: JSON.stringify(o) }], stop_reason: "end_turn" }) } : { ok: false, status: 529, json: async () => ({}) };
  };
  globalThis.Deno = { env: { get: (k) => ({ ANTHROPIC_API_KEY: "fausse-cle", ...reglages })[k] } };
  let travail; globalThis.EdgeRuntime = { waitUntil: (p) => { travail = p; } }; console.log = () => {};
  try {
    await serveur.importer(sb, async () => ({ texte: legende, image: PIXEL }),
      { token: "0".repeat(32), id: "00000000-0000-0000-0000-000000000000", texte: "https://www.instagram.com/reel/abc/", attente }, "partage");
    await travail;
  } finally { globalThis.fetch = avant.fetch; globalThis.Deno = avant.Deno; console.log = avant.log; delete globalThis.EdgeRuntime; }
  return e;
}

let n = 0, rate = 0;
const dit = (ok, t) => { n++; if (!ok) rate++; console.log(`  ${ok ? "✓" : "✗"} ${n}. ${t}`); };
{
  const e = await joue({ peseeMs: 1500, choixMs: 1000 });
  dit(e.vuAt < 1000, `la recette s'affiche sans attendre la pesée (${e.vuAt} ms)`);
  dit(e.docs.length === 1 && e.docs[0].pesees?.[0]?.g === 200, "la pesée arrivée ensuite est rangée avec la recette");
  dit(e.docs[0]?.nutrition?.kcal === 200 && e.docs[0]?.sport?.[0] === "léger", "ses valeurs suivent les portions de la recette");
  dit(e.ligne.etat === "fait" && e.photos.size === 1 && !!e.docs[0].photo, "la photo de couverture est rangée");
  dit(e.efforts.sort().join() === "low,medium", "sans réflexion : effort « medium » (étapes entières) ; pesée : « low »");
  dit(e.demandes.join() === "vite", "légende en français : lue sans réflexion, la pesée garde la sienne");
}
{
  const e = await joue({ legende: "200 g flour. Mix with the milk and the eggs, then bake for 30 minutes at 350 °F until golden" });
  dit(e.demandes.join() === "normale" && e.docs.length === 1, "légende en anglais : lue avec réflexion (conversions)");
}
for (const [langue, legende] of [["turc", "500 gr kıyma, 2 soğan, 1 paket makarna, 3 kaşık un, 1 litre süt, tuz. Soğanı kavurun, et de ekleyin, un ve süt ile beşamel yapın, la la. 180 °C fırında 30 dk pişirin, un un de et la"],
  ["espagnol", "Receta de la tarta: 200 g de harina, 3 huevos, un poco de sal. Mezclar la harina con la leche y los huevos, des une vez, hornear 30 minutos a 180 °C en un molde de la abuela"]]) {
  const e = await joue({ legende });
  dit(e.demandes.join() === "normale", `légende en ${langue} : lue avec réflexion`);
}
{
  const e = await joue({ vite: { recettes: [{ ...RECETTE, etapes: [...RECETTE.etapes, { titre: "Cuire", texte: "Cuire à 65 °C à cœur." }] }] } });
  dit(e.demandes.join() === "vite,normale" && !JSON.stringify(e.docs).includes("65 °C"), "température absente de la légende : relue avec réflexion");
}
{
  const e = await joue({ legende: "200 g de farine, mélanger avec le lait et les œufs, puis cuire au four pendant 30 minutes", vite: { recettes: [{ ...RECETTE, etapes: [...RECETTE.etapes, { titre: "Cuire", texte: "Cuire à 200 °C (à vérifier)." }] }] } });
  dit(e.demandes.join() === "vite", "aucune température dans la légende : pas de relecture pour rien");
}
{
  const e = await joue({ recette: { recettes: [{ ...RECETTE, ingredients: [], etapes: [] }] } });
  dit(e.demandes.join() === "vite,normale" && /pas trouvé de recette/.test(e.ligne.resultat.erreur) && e.photos.size === 0, "un plat sans ingrédients ni étapes : « pas de recette » après une seule relecture");
}
{
  const parties = ["Biscuit", "Crème", "Ganache", "Praliné", "Croustillant"].map((groupe) => ({ ...RECETTE.ingredients[0], groupe }));
  const e = await joue({ vite: { recettes: [{ ...RECETTE, ingredients: parties }] } });
  dit(e.demandes.join() === "vite,normale", "3 étapes pour 5 parties : relue avec réflexion");
  const f = await joue({ vite: { recettes: [{ ...RECETTE, ingredients: parties }] }, recette: null });
  dit(f.docs.length === 1 && f.ligne.etat === "fait", "et si la relecture échoue, la 1re lecture est gardée");
}
{
  const e = await joue({ vite: { recettes: [] } });
  dit(e.demandes.join() === "vite,normale" && e.docs.length === 1, "rien trouvé sans réflexion : relue avant de dire qu'il n'y a pas de recette");
}
{
  const e = await joue({ reglages: { MJ_VITE: "non" } });
  dit(e.demandes.join() === "normale", "MJ_VITE=non : toujours avec réflexion");
}
{
  const e = await joue({ peseeMs: 6000 });
  dit(e.ligne.etat === "fait" && e.docs.length === 1 && !e.docs[0].pesees && e.docs[0].titre === RECETTE.titre, "pesée trop lente : la recette est rangée sans elle (l'appli la calculera)");
}
{
  const e = await joue({ pesee: null });
  dit(e.ligne.etat === "fait" && e.docs.length === 1, "pesée en panne : la recette est rangée quand même");
}
{
  const sauce = { ...RECETTE, titre: "Crème pâtissière", base: true };
  const e = await joue({ recette: { recettes: [sauce, RECETTE] } });
  const de = (t) => e.docs.find((d) => d.titre === t);
  dit(!!de(RECETTE.titre)?.pesees && !de(sauce.titre)?.pesees, "deux recettes : la pesée va à la principale, pas à la base");
}
{
  const e = await joue({ recette: { recettes: [{ ...RECETTE, portions: null }] } });
  dit(e.docs[0]?.portions === 4 && e.docs[0]?.nutrition?.kcal === 200, "portions absentes : rangée pour 4, avec les valeurs qui vont avec");
}
{
  const e = await joue({ choix: "ignore" });
  dit(e.docs.length === 0 && e.ligne.resultat.ignore === true, "« Ignorer » : rien n'est rangé");
  dit(e.photos.size === 0, "« Ignorer » : la photo de couverture est effacée");
}
{
  const e = await joue({ recette: { recettes: [] } });
  dit(!e.ligne.etat && !!e.ligne.resultat.erreur && e.photos.size === 0, "pas de recette : le message le dit et la photo envoyée d'avance est effacée");
}
{
  const e = await joue({ recette: null });
  dit(!e.ligne.etat && !!e.ligne.resultat.erreur && e.photos.size === 0, "IA en panne : l'appli reprend la main et la photo est effacée");
}
{
  const e = await joue({ attente: false, peseeMs: 800 });
  dit(e.ligne.etat === "fait" && e.docs[0].pesees?.length === 1, "sans la fenêtre « attente » : la pesée est attendue comme avant");
}
console.log(rate ? `${rate} essai(s) raté(s)` : "OK");
process.exit(rate ? 1 : 0);
