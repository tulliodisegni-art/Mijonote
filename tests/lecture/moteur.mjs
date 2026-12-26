// Charge le VRAI code de lecture (lire.ts, et le nettoyage de src/mijonote.html) sans le modifier, avec un faux
// réseau, une fausse base et de fausses clés. Aucun appel à une IA ni à Supabase n'est possible ici.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

if (!stripTypeScriptTypes) throw new Error("Il faut Node 22.13 ou plus récent.");
// l'avertissement « fonction expérimentale » de Node ne sert à rien ici
const avertir = process.emitWarning;
process.emitWarning = (m, ...r) => { if (!String(m).includes("stripTypeScriptTypes")) avertir.call(process, m, ...r); };
const racine = new URL("../../", import.meta.url);
const lis = (p) => readFileSync(new URL(p, racine), "utf8");
const enModule = (code) => "data:text/javascript;base64," + Buffer.from(code).toString("base64");

export async function chargeServeur() {
  const consignes = enModule(stripTypeScriptTypes(lis("supabase/functions/mijonote/consignes.ts")));
  let code = stripTypeScriptTypes(lis("supabase/functions/mijonote/lire.ts"));
  if (!code.includes('"./consignes.ts"')) throw new Error("import de consignes.ts introuvable dans lire.ts");
  code = code.replace('"./consignes.ts"', JSON.stringify(consignes));
  // on rend visibles les fonctions internes, seulement dans cette copie en mémoire
  return await import(enModule(code + "\nexport { clean, fusion, parseJ, txtItem };\n"));
}

// Le nettoyage recopié dans l'appli, pour vérifier qu'il donne la même chose que celui du serveur
export async function chargeAppli() {
  const html = lis("src/mijonote.html");
  const bloc = (debut, fin) => {
    const a = html.indexOf(debut), b = html.indexOf(fin, a);
    if (a < 0 || b < 0) throw new Error("appli : « " + debut + " » introuvable");
    return html.slice(a, b);
  };
  const { CATS, GOALS } = await import(enModule(stripTypeScriptTypes(lis("supabase/functions/mijonote/consignes.ts"))));
  const code = bloc("const pesOf=", "// empreinte des ingrédients") + bloc("function txtItem(x){", "function clean(r){");
  return (en) => new Function("CATS", "GOALS", "arr", "L", "EN", "cleanComp", code + "\nreturn cleanBase;")(
    CATS, GOALS.map((k) => ({ k })), (a) => Array.isArray(a) ? a : [], (fr, e) => en ? e : fr, () => en, (c) => c);
}

// Fausse base Supabase : juste ce que importer() / travail() utilisent
function fausseBase(etat) {
  return {
    rpc: async () => ({ data: true }),
    storage: { from: () => ({ upload: async () => ({}) }) },
    from(table) {
      let op = "select", valeurs = null;
      const q = {
        select: () => q, eq: () => q, like: () => q, limit: () => q, or: () => q,
        update: (v) => { op = "update"; valeurs = v; return q; },
        insert: async () => ({}),
        upsert: async (l) => { etat.fiches.set(l.path.split("/").pop(), l.data); return {}; },
        maybeSingle: async () => ({ data: table === "mj_demandes" ? { owner: "banc" } : null }),
        then: (ok, ko) => {
          if (op === "update" && table === "mj_envois") etat.fin = valeurs;
          return Promise.resolve({ data: [], count: 0 }).then(ok, ko);
        },
      };
      return q;
    },
  };
}

// Rejoue un cas : le vrai importer() → travail() → lireIA() → clean() → rangement
export async function rejoue(serveur, cas) {
  const etat = { fiches: new Map(), fin: null, appels: { claude: 0, pesee: 0, gemini: 0 } };
  const rep = cas.reponses;
  const reponse = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
  const avant = { fetch: globalThis.fetch, Deno: globalThis.Deno, log: console.log };
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname === "api.anthropic.com") {
      const demande = JSON.parse(init.body).messages[0].content;
      if (demande.startsWith("Tu es un diététicien")) {
        etat.appels.pesee++;
        return rep.pesee ? reponse({ content: [{ type: "text", text: rep.pesee.texte }], stop_reason: rep.pesee.stop }) : reponse({}, 529);
      }
      const r = rep.claude[etat.appels.claude++];
      return r ? reponse({ content: [{ type: "text", text: r.texte }], stop_reason: r.stop }) : reponse({}, 529);
    }
    if (u.hostname === "generativelanguage.googleapis.com") {
      etat.appels.gemini++;
      return rep.gemini != null ? reponse({ candidates: [{ content: { parts: [{ text: rep.gemini }] } }] }) : reponse({}, 503);
    }
    throw new Error("réseau interdit dans le banc d'essai : " + u.hostname);
  };
  const env = { ANTHROPIC_API_KEY: "fausse-cle", GEMINI_API_KEY: "fausse-cle" };
  globalThis.Deno = { env: { get: (k) => env[k] } };
  let travail;
  globalThis.EdgeRuntime = { waitUntil: (p) => { travail = p; } };
  console.log = () => {};
  try {
    const { lien, texte, langue } = cas.entree;
    const r = await serveur.importer(fausseBase(etat), async () => ({ texte, image: "" }),
      { token: "0".repeat(32), id: "00000000-0000-0000-0000-000000000000", texte: lien || texte, lang: langue || "fr" }, "partage");
    if (r.status !== 200) throw new Error("importer a répondu " + r.status);
    await travail;
  } finally {
    globalThis.fetch = avant.fetch; globalThis.Deno = avant.Deno; console.log = avant.log; delete globalThis.EdgeRuntime;
  }
  return etat;
}
