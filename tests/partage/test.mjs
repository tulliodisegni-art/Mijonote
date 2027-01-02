// La fenêtre « Partager › Mijonote » (importer → travail, mode « attente ») : la recette s'affiche sans attendre la pesée,
// la pesée est ajoutée au moment de ranger. Faux réseau et fausse base : aucun appel à une IA ni à Supabase.
import { chargeServeur } from "../lecture/moteur.mjs";
const serveur = await chargeServeur();
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PIXEL = "data:image/png;base64,iVBORw0KGgo=";
const RECETTE = { titre: "Gâteau au yaourt", type: "sucré", categorie: "Gâteau", portions: 4, ingredients: [{ groupe: "", items: [{ q: 200, unite: "g", nom: "farine" }] }], etapes: [{ titre: "Mélanger", texte: "Mélanger." }] };
const PESEE = { portions: 8, pesees: [{ ing: "200 g de farine", nom: "Farine de blé", g: 200 }], nutrition: { kcal: 100, proteines: 3, glucides: 20, lipides: 1 }, sport: ["léger"] };

async function joue({ attente = true, recetteMs = 50, peseeMs = 50, recette = { recettes: [RECETTE] }, pesee = PESEE, choix = "garder", choixMs = 100 }) {
  const e = { ligne: null, docs: [], photos: new Set(), vuAt: 0, debut: Date.now(), efforts: [] };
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
    await dormir(p ? peseeMs : recetteMs);
    const o = p ? pesee : recette;
    return o ? { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: JSON.stringify(o) }], stop_reason: "end_turn" }) } : { ok: false, status: 529, json: async () => ({}) };
  };
  globalThis.Deno = { env: { get: (k) => ({ ANTHROPIC_API_KEY: "fausse-cle" })[k] } };
  let travail; globalThis.EdgeRuntime = { waitUntil: (p) => { travail = p; } }; console.log = () => {};
  try {
    await serveur.importer(sb, async () => ({ texte: "200 g de farine, mélanger et cuire au four 30 minutes", image: PIXEL }),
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
  dit(e.efforts.every((x) => x === "low"), "la lecture part en réglage rapide");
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
  const e = await joue({ choix: "ignore" });
  dit(e.docs.length === 0 && e.ligne.resultat.ignore === true, "« Ignorer » : rien n'est rangé");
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
