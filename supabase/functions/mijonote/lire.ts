// « Partager › Mijonote » sur iPhone (24/12/2026, demande de Tullio) : la petite fenêtre « Enregistrer » fait lire la recette par
// l'IA ICI, sur le serveur, puis la range directement dans le carnet du compte (table docs, comme l'appli). Le travail continue
// même si on ferme la fenêtre ou l'appli d'où l'on partage (EdgeRuntime.waitUntil) ; la fenêtre suit l'avancée par « suivre ».
// - La fenêtre n'a pas de session : elle s'identifie avec la clé de la boîte de partage du compte (mj_demandes, de = 📲partage),
//   que l'appli lui donne seulement quand on est connecté ET qu'on a accepté l'IA (Mon compte › Intelligence artificielle).
// - Chaque partage = une ligne de mj_envois (id choisi par la fenêtre) : etat « lecture » pendant le travail, « fait » quand la
//   recette est rangée (resultat = ce que la fenêtre montre). En cas d'échec, etat redevient vide : l'appli le lit à la prochaine
//   ouverture, comme avant (lien gardé « en attente » dans Ajouter si la lecture rate encore).
// - Mêmes consignes que l'appli (consignes.ts, recopiées de src/mijonote.html par scripts/consignes_serveur.mjs).
import { CATS, degresSurs, GOALS, lectureSure, lectureVite, RULES, SCHEMA, VITE_NOTE } from "./consignes.ts";
// Plafond du jour des comptes Jobello, lu comme dans la fonction « ia » (0 permis, défaut 300)
const totalJobello = () => { const t = (Deno.env.get("IA_TOTAL_JOBELLO") || "").trim(); const v = Number(t); return t && Number.isFinite(v) && v >= 0 ? v : 300; };

type SB = any;
type Lecteur = (lien: string) => Promise<{ texte: string; image: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const APP = "mijonote/";
const arr = (a: any) => Array.isArray(a) ? a : [];
const SOCIAL: [RegExp, string][] = [[/instagram\.com|instagr\.am/, "Instagram"], [/tiktok\.com/, "TikTok"], [/youtube\.com|youtu\.be/, "YouTube"], [/facebook\.com|fb\.watch/, "Facebook"], [/pinterest\.|pin\.it/, "Pinterest"]];
const platformOf = (u: string) => (SOCIAL.find(([rx]) => rx.test(u || "")) || [])[1] || "";
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const rid = () => { const c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", a = crypto.getRandomValues(new Uint8Array(20)); return Array.from(a, (x) => c[x % 62]).join(""); };
const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

// Le lien du partage, sans les codes de suivi (comme importOne dans l'appli) : il sert à reconnaître une recette déjà rangée.
export function lienDe(texte: string) {
  const t = String(texte || "").trim(), m = t.match(/https?:\/\/[^\s<>"']+/i), rest = (m ? t.replace(m[0], "") : t).trim();
  let url = "";
  if (m) try {
    const x = new URL(m[0]);
    if (/^https?:$/.test(x.protocol)) {
      if (platformOf(x.href)) {
        if (/(^|\.)(instagram\.com|instagr\.am|tiktok\.com)$/.test(x.hostname)) x.search = "";
        else [...x.searchParams.keys()].filter((k) => /^(utm_|igsh|si$|fbclid|mibextid|rdid|share_url)/.test(k)).forEach((k) => x.searchParams.delete(k));
        x.hash = "";
      }
      url = x.href;
    }
  } catch { /* lien abîmé */ }
  return { url, rest };
}

// Un ingrédient rendu en objet par l'IA ({q, unite, nom, note} ou {nom, quantite}) devient une phrase : jamais « [object Object] »
// (même fonction txtItem() dans l'appli).
function txtItem(x: any): string {
  if (x == null) return "";
  if (typeof x !== "object") return String(x).replace(/\[object Object\]/g, "").trim();
  if (Array.isArray(x)) return x.map(txtItem).filter(Boolean).join(" ");
  const nom = x.nom ?? x.name ?? x.ingredient ?? x.texte ?? x.text ?? "";
  const q = x.q ?? x.quantite ?? x["quantité"] ?? x.quantity ?? "";
  const out = [typeof q === "number" ? String(q).replace(".", ",") : txtItem(q), txtItem(x.unite ?? x.unit), txtItem(nom)].filter(Boolean).join(" ");
  const note = txtItem(x.note);
  return out && note ? `${out} (${note})` : out || note;
}
const txts = (v: any) => arr(v).map(txtItem).filter(Boolean);

// Une quantité écrite en texte (« 1/2 », « ½ », « 0,5 », « 1 1/2 ») devient un nombre ; sinon null.
const FRACTIONS: Record<string, number> = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅛": 1 / 8 };
const NOMBRE = String.raw`(?:\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d*\s*[½⅓⅔¼¾⅛]|\d+(?:[.,]\d+)?)`;
function nq(v: any): number | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string") return isNaN(+v) ? null : +v;
  const t = v.trim();
  let m = t.match(/^(\d*)\s*([½⅓⅔¼¾⅛])$/);
  if (m) return (+m[1] || 0) + FRACTIONS[m[2]];
  m = t.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (m) return +m[3] ? (+m[1] || 0) + +m[2] / +m[3] : null;
  const x = t.replace(",", ".");
  return !x || isNaN(+x) ? null : +x;
}

// Un ingrédient rendu en phrase (« 200 g de semoule ») est découpé en quantité, unité et nom. Au moindre doute
// (« 2 à 3 pommes », « un peu de sel »), la phrase entière reste le nom.
const UNITES: [string, string?][] = [
  [String.raw`kg`], [String.raw`mg`], [String.raw`g|gr|grammes?`, "g"], [String.raw`ml`], [String.raw`cl`], [String.raw`dl`], [String.raw`l|litres?`, "l"],
  [String.raw`c\.\s?à\s?s\.?|c\.?à\.?s\.?|cas|cuill(?:è|e)res?\s+à\s+soupe`, "c. à s."],
  [String.raw`c\.\s?à\s?c\.?|c\.?à\.?c\.?|cac|cuill(?:è|e)res?\s+à\s+café`, "c. à c."],
  [String.raw`pincées?`], [String.raw`verres?`], [String.raw`sachets?`], [String.raw`tranches?`], [String.raw`gousses?`], [String.raw`bottes?`], [String.raw`boîtes?`], [String.raw`brins?`], [String.raw`feuilles?`], [String.raw`pots?`], [String.raw`tasses?`],
];
function phrase(t: string) {
  const s = t.replace(/^\s*[-•*·]\s*/, "").trim();
  const entier = { q: null as number | null, unite: "", nom: s, note: "" };
  // « le jus d'1 citron » : 1, « jus de citron »
  const jus = s.match(new RegExp(String.raw`^(?:le |la |les )?(jus|zestes?)\s+(?:de\s+|d['’]\s*)(${NOMBRE}|une?(?=\s))\s*(.+)$`, "i"));
  if (jus) return { q: /^une?$/i.test(jus[2]) ? 1 : nq(jus[2]), unite: "", nom: `${jus[1]} de ${jus[3]}`, note: "" };
  const m = s.match(new RegExp(String.raw`^(${NOMBRE}|une?(?=\s))\s*(.*)$`, "i"));
  if (!m || !m[2] || /^(?:[-–%.,/\d]|(?:à|a|ou)\s+\d|(?:petit\s+)?peu\s)/i.test(m[2])) return entier;
  const q = /^une?$/i.test(m[1]) ? 1 : nq(m[1]);
  const reste = m[2].replace(/^(?:de\s+|d['’]\s*)/i, "");
  for (const [rx, ecrit] of UNITES) {
    const u = reste.match(new RegExp(String.raw`^(${rx})(?=\.?\s|\.?$)\.?\s*(?:de\s+|d['’]\s*)?(.+)$`, "i"));
    if (u) return { q, unite: ecrit || u[1].toLowerCase(), nom: u[2].trim(), note: "" };
  }
  return { q, unite: "", nom: m[2], note: "" };
}

// Une ligne d'ingrédient : phrase, ou objet avec les clés attendues ou leurs variantes (quantite, unit, name…).
function ligne(i: any) {
  if (typeof i === "string") return phrase(txtItem(i));
  const mot = (v: any) => typeof v === "string" ? v : txtItem(v);
  const nom = mot(i?.nom ?? i?.name ?? i?.ingredient);
  if (!nom && (i?.texte || i?.text)) return phrase(txtItem(i.texte || i.text));
  return { q: nq(i?.q ?? i?.quantite ?? i?.["quantité"] ?? i?.quantity), unite: mot(i?.unite ?? i?.unit), nom, note: String(i?.note || "") };
}

// « 6 personnes » → 6
const nbPortions = (v: any) => typeof v === "string" ? nq(v.match(/\d+(?:[.,]\d+)?/)?.[0]) || 0 : Number(v) || 0;

// Recopie de clean() de l'appli (src/mijonote.html) : une réponse de l'IA devient une recette propre.
function clean(r: any, ids: Set<string>, en: boolean): any {
  const t = r?.type === "sucré" ? "sucré" : "salé";
  const n = (v: any) => v == null || v === "" || isNaN(+v) ? null : +v;
  return {
    titre: String(r?.titre || (en ? "Untitled recipe" : "Recette sans titre")).slice(0, 140), type: t,
    categorie: CATS[t].includes(r?.categorie) ? r.categorie : (t === "sucré" ? "Gâteau" : "Plat"),
    themes: arr(r?.themes).map(String).slice(0, 6), envies: arr(r?.envies).map(String).slice(0, 6),
    saison: typeof r?.saison === "string" && r.saison ? r.saison : "toute l'année", portions: Math.max(1, Math.min(50, Math.round(nbPortions(r?.portions) || 4))),
    prepa_min: n(r?.prepa_min), cuisson_min: n(r?.cuisson_min), repos_min: n(r?.repos_min),
    difficulte: typeof r?.difficulte === "string" && r.difficulte ? r.difficulte : "facile", resume: String(r?.resume || ""),
    // liste sans groupes (des phrases ou des ingrédients directement) : un seul groupe. Jamais de ligne ni de groupe vide.
    ingredients: (arr(r?.ingredients).some((g: any) => g && !g.items) ? [{ items: arr(r.ingredients).flatMap((g: any) => g?.items ? arr(g.items) : [g]) }] : arr(r?.ingredients))
      .map((g: any) => ({ groupe: String(g?.groupe || ""), items: arr(g?.items).map(ligne).filter((i) => i.nom.trim() || i.note.trim()) }))
      .filter((g) => g.items.length || g.groupe),
    materiel: txts(r?.materiel), miseEnPlace: txts(r?.miseEnPlace),
    etapes: arr(r?.etapes).map((e: any) => typeof e === "string" ? { texte: txtItem(e) } : e).map((e: any) => ({ titre: String(e?.titre || ""), texte: String(e?.texte || ""), duree_min: n(e?.duree_min), ingredients: txts(e?.ingredients), ...(e?.partie ? { partie: String(e.partie) } : {}), ...(arr(e?.astuces).length ? { astuces: txts(e.astuces) } : {}) }))
      .filter((e) => e.titre.trim() || e.texte.trim() || e.ingredients.length),
    astuces: txts(r?.astuces),
    ...(r?.manuscrit === true ? { manuscrit: true } : {}),
    ...(arr(r?.secrets).length ? { secrets: arr(r.secrets).map(String).filter(Boolean).slice(0, 6) } : {}),
    ...(r?.histoire && String(r.histoire).trim() ? { histoire: String(r.histoire).trim().slice(0, 600) } : {}),
    base: !!r?.base || r?.categorie === "Sauce",
    nutrition: r?.nutrition && typeof r.nutrition === "object" ? { kcal: Math.round(+r.nutrition.kcal || 0), proteines: Math.round(+r.nutrition.proteines || 0), glucides: Math.round(+r.nutrition.glucides || 0), lipides: Math.round(+r.nutrition.lipides || 0), ...(r.nutrition.satures != null && !isNaN(r.nutrition.satures) ? { satures: Math.round(+r.nutrition.satures) } : {}), ...(r.nutrition.sucres != null && !isNaN(r.nutrition.sucres) ? { sucres: Math.round(+r.nutrition.sucres) } : {}) } : null,
    sport: arr(r?.sport).map(String).filter((s: string) => GOALS.includes(s)),
    // pesées de chaque ingrédient : l'appli en tire les calories et macros avec la table Ciqual (nutriMaj, PR 105)
    ...(pesees(r).length ? { pesees: pesees(r) } : {}),
    ...(arr(r?.composants).length ? { composants: arr(r.composants).slice(0, 6).map((c: any) => {
      const id = c?.id && ids.has(String(c.id)) ? String(c.id) : null, achat = !id && c?.achat === true;
      const rec = !id && !achat && c?.recette && typeof c.recette === "object" ? { ...clean({ ...c.recette, composants: [] }, ids, en), proposee: c.recette.proposee !== false } : null;
      return { nom: String(c?.nom || rec?.titre || "").slice(0, 80), achat, id, ...(rec ? { recette: rec } : {}) };
    }).filter((c: any) => c.nom) } : {}),
    origine: typeof r?.origine === "string" && r.origine.trim() ? { titre: r.origine.trim() } : (r?.origine?.titre ? { titre: String(r.origine.titre) } : null),
  };
}

// Recopie de pesOf() de l'appli
const pesees = (r: any) => arr(r?.pesees).filter((p: any) => p && typeof p === "object" && p.g != null && p.g !== "" && +p.g >= 0 && +p.g <= 5000 && String(p.nom || "").trim()).slice(0, 60)
  .map((p: any) => ({ ing: String(p.ing || "").slice(0, 120), nom: String(p.nom).slice(0, 80), g: +p.g, ...(p.estime === true ? { estime: true } : {}) }));

function parseJ(t: string) {
  t = String(t || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch { /* on cherche le JSON dans le texte */ }
  const s = t.search(/[\[{]/), e = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  if (s < 0 || e < s) throw new Error("réponse illisible");
  try { return JSON.parse(t.slice(s, e + 1)); } catch { /* une accolade en trop à la fin ? */ }
  // comme dans l'appli (web/shim.js) : on garde la première valeur JSON complète (vu sur 1 lecture de Haiku sur 40, le 26/12/2026)
  let d = 0, q = false, esc = false;
  for (let i = s; i < t.length; i++) {
    const c = t[i];
    if (q) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') q = false; continue; }
    if (c === '"') q = true;
    else if (c === "{" || c === "[") d++;
    else if ((c === "}" || c === "]") && --d === 0) return JSON.parse(t.slice(s, i + 1));
  }
  throw new Error("réponse illisible");
}

// Claude Haiku (comme la fonction « ia »), Gemini Flash-Lite en secours. Le plafond du jour est celui du compte dans « ia ».
// La fonction est coupée au bout de 150 s : tout doit finir avant (marge pour ranger la recette), sinon elle serait rangée
// à moitié puis relue par l'appli (relecture de la PR 104).
// 25/12/2026 : sur une longue légende, Haiku (effort « medium », réglage par défaut) a réfléchi jusqu'à épuiser les 16 000 jetons :
// une minute pour une recette coupée, deux fois de suite (« réponse illisible »). L'appli s'en sortait parce que la fonction « ia »
// refait alors la demande en effort « low ». Ici aussi maintenant : une lecture coupée, trop longue ou illisible est refaite en
// « low », puis par Gemini. L'effort de la 1re lecture se règle sans redéployer (secret MJ_EFFORT).
// 02/01/2027 (Tullio : « le temps de chargement d'ajout de recette est très long ») : 24 à 55 s sur ses vrais partages, dont les
// trois quarts à réfléchir. Mesuré sur 12 liens, 2 passages, depuis que la pesée est à part : « low » = 15 s en médiane, 28 s au
// pire, note 93 ; « medium » = 22 s, 68 s au pire (une lecture coupée), note 86. « low » devient donc le réglage de départ.
// Ensuite, pour un texte en français (lectureVite), la recette est lue sans réflexion : 5 s en médiane, 12 s au pire, même fidélité.
// Un doute (rien trouvé, température absente du texte, trop peu d'étapes) la fait relire en « low ». Secret MJ_VITE=non pour l'arrêter.
type Essai = { text: string; fin: string; sortie: number; ms: number };
async function claude(prompt: string, effort: string, limite: number, quoi = "recette", reflexion = true): Promise<Essai | null> {
  const ak = Deno.env.get("ANTHROPIC_API_KEY");
  if (!ak || limite < 5_000) return null;
  const t0 = Date.now();
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(limite),
      headers: { "x-api-key": ak, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 16000, ...(reflexion ? {} : { thinking: { type: "disabled" } }), output_config: { effort }, messages: [{ role: "user", content: prompt }] }),
    });
    const o = await r.json().catch(() => ({}));
    const text = arr(o?.content).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
    const e = { text, fin: String(o?.stop_reason || r.status), sortie: +o?.usage?.output_tokens || 0, ms: Date.now() - t0 };
    console.log(JSON.stringify({ lire: "claude", quoi, effort, reflexion, status: r.status, fin: e.fin, sortie: e.sortie, ms: e.ms, texte: text.length }));
    return r.ok ? e : null;
  } catch (err) {
    console.log(JSON.stringify({ lire: "claude", quoi, effort, ms: Date.now() - t0, erreur: String((err as Error)?.message || err).slice(0, 120) }));
    return null;
  }
}
async function gemini(prompt: string, fin: number): Promise<string> {
  const reste = () => fin - Date.now();
  const gk = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_API_kEY");
  if (!gk) return "";
  for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"]) {
    if (reste() < 8_000) break;
    const t0 = Date.now();
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", signal: AbortSignal.timeout(Math.min(40_000, reste())),
        headers: { "x-goog-api-key": gk, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }),
      });
      const o = await r.json().catch(() => ({}));
      const text = (o?.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || "").join("");
      console.log(JSON.stringify({ lire: "gemini", model, status: r.status, ms: Date.now() - t0, texte: text.length }));
      if (r.ok && text.trim()) return text;
    } catch { /* modèle suivant */ }
  }
  return "";
}
// Une réponse est bonne si elle est complète et donne au moins une recette avec des ingrédients ou des étapes,
// ou si elle dit clairement qu'il n'y a pas de recette ({"recettes":[]}) : inutile alors de redemander.
function lisible(e: Essai | null): any {
  if (!e || e.fin === "max_tokens" || e.fin === "refusal" || !e.text.trim()) return null;
  try { const o = parseJ(e.text); if (Array.isArray(o?.recettes) && !o.recettes.length) return o; return arr(o?.recettes).some((r: any) => arr(r?.ingredients).some((g: any) => !Array.isArray(g?.items) || g.items.length) || arr(r?.etapes).length) ? o : null; } catch { return null; }
}
// double (25/12/2026, mesuré : 30 s au lieu de 55 à 65 s, même recette) : la recette sans les pesées, et en même temps une
// 2e demande qui pèse les ingrédients et calcule la nutrition. La recette revient dès qu'elle est prête, avec la pesée encore en
// route (« pesee ») : c'est travail() qui la met dans la recette. Si elle n'arrive pas, l'appli la calcule elle-même plus tard,
// comme pour une recette ajoutée à la main. Si la lecture échoue, on refait la lecture complète (prompt), puis par Gemini.
// une réponse complète dont aucune fiche n'a d'ingrédient ni d'étape : la légende parle d'un plat sans donner la recette
function sansRecette(e: Essai | null): boolean {
  if (!e || e.fin !== "end_turn") return false;
  try { const o = parseJ(e.text); return arr(o?.recettes).length > 0 && arr(o.recettes).every((r: any) => r && typeof r === "object" && !arr(r.etapes).length && arr(r.ingredients).every((g: any) => Array.isArray(g?.items) && !g.items.length)); } catch { return false; }
}
type Lecture = { o: any; pesee: Promise<any> | null };
async function lireIA(prompt: string, fin: number, double?: { sans: string; nutri: string }, vite = ""): Promise<Lecture> {
  const reste = () => fin - Date.now();
  const effort = ["low", "medium", "high"].includes(Deno.env.get("MJ_EFFORT") || "") ? Deno.env.get("MJ_EFFORT")! : "low";
  const limite = Math.min(60_000, reste() - 45_000);
  // 1re lecture : au plus 60 s (une lecture normale prend 10 à 25 s), pour laisser le temps de la refaire
  const pesee: Promise<any> | null = double ? claude(double.nutri, effort, limite, "pesee").then((b) => b && b.fin !== "max_tokens" && b.fin !== "refusal" ? parseJ(b.text) : null).catch(() => null) : null;
  // vite = le texte à lire, s'il peut l'être sans réflexion : une lecture vide, une température qu'il ne contient
  // pas ou trop peu d'étapes ne suffisent pas (lectureSure). Effort « medium » : même sans réflexion, « low » raccourcit les étapes
  let o: any = null, secours: any = null;
  if (vite && double) {
    o = lisible(await claude(`${double.sans}\n\n${VITE_NOTE}`, "medium", Math.min(25_000, limite), "recette", false));
    if (o && !lectureSure(o, vite)) { console.log(JSON.stringify({ lire: "relue", parties: o.recettes.map((r: any) => arr(r?.ingredients).length), etapes: o.recettes.map((r: any) => arr(r?.etapes).length), degres: [...new Set(JSON.stringify(o).match(/\d+(?:[.,]\d+)?\s*°/g) || [])], ecrits: [...new Set(vite.match(/\d+\s*(?:°|º|degr)/gi) || [])] })); secours = o.recettes.length && degresSurs(o, vite) ? o : null; o = null; }
  }
  if (!o) {
    const e = await claude(double ? double.sans : prompt, effort, Math.min(limite, reste() - 45_000));
    // inutile de la relire deux fois de plus : la fenêtre propose tout de suite d'ajouter une capture
    o = sansRecette(e) ? { recettes: [] } : lisible(e);
  }
  if (o) return { o, pesee: o.recettes.length ? pesee : null };
  o = lisible(await claude(prompt, "low", Math.min(50_000, reste() - 15_000)));
  if (o) return { o, pesee: null };
  if (secours) return { o: secours, pesee }; // Claude ne répond plus : mieux vaut la 1re lecture que rien
  const g = await gemini(prompt, fin);
  if (g) try { return { o: parseJ(g), pesee: null }; } catch { /* illisible */ }
  throw new Error("IA indisponible");
}
// la pesée si elle arrive dans le délai, sinon null
async function auPlus(p: Promise<any> | null, ms: number): Promise<any> {
  if (!p) return null;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const n = await Promise.race([p, new Promise<null>((ok) => { minuterie = setTimeout(() => ok(null), ms); })]);
  clearTimeout(minuterie);
  return n;
}

// Mode « brut » de l'action « essai » (comparatif des modèles, tests/lecture/comparatif.mjs) : la consigne et les images reçues
// partent telles quelles à Claude, avec la même forme de requête que claude() (images avant le texte, comme la fonction « ia »),
// et la réponse brute revient. Rien n'est rangé, aucun quota de compte n'est compté. Réservé à la clé d'essai.
const ESSAI_MODELES = ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"];
const ESSAI_IMAGES_MAX = 5 * 1024 * 1024;
async function essaiBrut(body: any) {
  const refus = (error: string) => ({ status: 400, body: { error } });
  const modele = String(body?.modele || ""), effort = String(body?.effort || ""), texte = body?.consigne;
  if (!ESSAI_MODELES.includes(modele)) return refus("modele inconnu");
  if (!["low", "medium", "high"].includes(effort)) return refus("effort inconnu");
  if (typeof texte !== "string" || !texte.trim() || texte.length > 80_000) return refus("consigne absente ou trop longue");
  const images = body?.images ?? [];
  if (!Array.isArray(images) || images.length > 6) return refus("6 images au plus");
  let octets = 0;
  for (const i of images) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(String(i?.type)) || typeof i?.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(i.data)) return refus("image illisible");
    octets += Math.floor(i.data.length * 3 / 4);
  }
  if (octets > ESSAI_IMAGES_MAX) return refus("images trop lourdes (5 Mo au total)");
  const max = Math.round(Number(body?.max_tokens));
  const max_tokens = max >= 1 && max <= 16000 ? max : 16000;
  const sans = body?.reflexion === false; // « reflexion: false » : l'IA répond sans réfléchir avant (Haiku seulement)
  if (sans && modele !== "claude-haiku-5-5") return refus("ce modèle réfléchit toujours");
  const ak = Deno.env.get("ANTHROPIC_API_KEY");
  if (!ak) return { status: 503, body: { error: "clé Anthropic absente" } };
  const content = images.length
    ? [...images.map((i: any) => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } })), { type: "text", text: texte }]
    : texte;
  const t0 = Date.now();
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(140_000),
      headers: { "x-api-key": ak, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: modele, max_tokens, ...(sans ? { thinking: { type: "disabled" } } : {}), output_config: { effort }, messages: [{ role: "user", content }] }),
    });
    const o = await r.json().catch(() => ({}));
    const ms = Date.now() - t0;
    console.log(JSON.stringify({ lire: "essai brut", modele, effort, status: r.status, ms }));
    if (!r.ok) return { status: 502, body: { modele, effort, ms, error: `Anthropic ${r.status} : ${String(o?.error?.message || "").slice(0, 200)}` } };
    const u = o?.usage || {};
    const usage = Object.fromEntries(["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].filter((k) => u[k] != null).map((k) => [k, u[k]]));
    const brut = arr(o?.content).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
    return { status: 200, body: { modele, effort, ms, fin: String(o?.stop_reason || ""), usage, texte: brut } };
  } catch (err) {
    return { status: 502, body: { modele, effort, ms: Date.now() - t0, error: String((err as Error)?.message || err).slice(0, 160) } };
  }
}

// POST { action: "essai", cle, lien | texte } (cle = secret ESSAI_CLE) : lit la même recette en effort « low » et « medium »
// en même temps, pour comparer le temps et le résultat (rien n'est rangé). Sert à mesurer avant de changer MJ_EFFORT.
const ESSAI_EMPREINTE = "e750bca08c606c619e47957b9bf80525e676e90ee7cab6c7c4ec82e93344cfd2";
export async function essai(lire: Lecteur, body: any) {
  // la clé de l'outil : le secret ESSAI_CLE, ou celle dont l'empreinte SHA-256 est ci-dessous (la clé elle-même n'est pas dans le dépôt)
  const cle = Deno.env.get("ESSAI_CLE") || "", donnee = String(body?.cle || "");
  const empreinte = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(donnee))), (b) => b.toString(16).padStart(2, "0")).join("");
  if (donnee.length < 24 || !((cle.length >= 24 && donnee === cle) || empreinte === ESSAI_EMPREINTE)) return { status: 404, body: { error: "inconnu" } };
  if (body?.brut === true) return await essaiBrut(body);
  const { url, rest } = lienDe(String(body?.texte || body?.lien || ""));
  const plat = url ? platformOf(url) : "";
  let cap = "";
  const t0 = Date.now();
  if (url) { try { cap = String((await lire(url)).texte || "").trim(); } catch { /* rien */ } }
  const legende_ms = Date.now() - t0;
  const p = consigne(url, plat, [cap, rest].filter(Boolean).join("\n\n"), "", body?.lang === "en");
  const efforts = arr(body?.efforts).filter((x: any) => ["low", "medium", "high"].includes(x)).slice(0, 3);
  const double = body?.double === true;
  const pA = consigne(url, plat, [cap, rest].filter(Boolean).join("\n\n"), "", body?.lang === "en", SCHEMA_SANS);
  const pB = consigneNutri(url, plat, [cap, rest].filter(Boolean).join("\n\n"), body?.lang === "en");
  // double : exactement la lecture d'un vrai partage (lireIA), sans rien ranger
  const txt = [cap, rest].filter(Boolean).join("\n\n"), vite = body?.lang !== "en" && lectureVite(txt) ? txt : "";
  const doubles = double ? [(async () => {
    const t1 = Date.now();
    try {
      const { o, pesee } = await lireIA(p, t1 + 120_000, { sans: pA, nutri: pB }, vite);
      const recette_ms = Date.now() - t1, n = await pesee;
      return { effort: "double", vite: !!vite, recette_ms, ms: Date.now() - t1, recettes: arr(fusion(o, n)?.recettes) };
    } catch (e) { return { effort: "double", vite: !!vite, ms: Date.now() - t1, recettes: null, erreur: String((e as Error)?.message || e) }; }
  })()] : [];
  const res = await Promise.all([...doubles, ...(double && !efforts.length ? [] : efforts.length ? efforts : ["low", "medium"]).map(async (ef: string) => {
    const e = await claude(p, ef, 120_000);
    let recettes: any = null; try { recettes = e ? arr(parseJ(e.text)?.recettes) : null; } catch { /* illisible */ }
    return { effort: ef, ms: e?.ms, fin: e?.fin, sortie: e?.sortie, texte: e?.text.length, recettes };
  })]);
  return { status: 200, body: { legende_ms, legende: cap.length, essais: res } };
}

function consigne(url: string, plat: string, texte: string, liste: string, en: boolean, schema = SCHEMA) {
  const langue = en ? "Free text in English; fixed-list values stay in French exactly as listed." : "Tout en français.";
  if (plat) {
    let p = `Tu es un chef qui range dans une appli de cuisine des recettes vues sur les réseaux sociaux (ici ${plat}, ${url}).
Voici la légende du post (elle peut contenir des hashtags, des emojis, des mentions, des pubs : garde seulement la recette) :
"""
${texte.slice(0, 20000)}
"""
"createur" = le compte du créateur (ex. "@chef.julie") s'il apparaît dans la légende, sinon null.
${RULES}
8. ASSEMBLAGE : si le plat est un assemblage d'éléments qui sont chacun une vraie recette à part (ex. un dessert cookie + brownie + glace, un burger avec son pain et sa sauce maison), la RECETTE principale ne garde que l'assemblage :
   - ses ingrédients : un groupe "Les éléments" avec chaque élément (ex. { "q": 1, "unite": "", "nom": "cookie", "note": "voir sa recette" }), puis ce qui sert seulement au montage ;
   - ses étapes : une 1re étape « Préparer les éléments » qui dit lesquels faire et dans quel ordre, puis le montage et le service ;
   - et "composants" : un objet par élément { "nom": "Cookie", "achat": true si c'est un produit qu'on achète d'habitude tout fait (glace, biscuits, pâte feuilletée, sauce en pot…) sinon false, "id": l'id d'une recette de SON carnet qui correspond à cet élément (liste ci-dessous) ou null, "recette": si "achat" est false et "id" est null, la RECETTE complète de cet élément (même schéma, sans "composants", plus "proposee": true si tu la proposes toi-même parce que la légende ne la donne pas) }.
   N'invente jamais une recette d'élément quand la légende la donne : prends celle de la légende. Pour une recette proposée, choisis une version classique et fiable, aux quantités précises.
   Si ce n'est pas un assemblage, "composants": [].
Recettes de son carnet (id | titre | catégorie) :
§LISTE§

Réponds UNIQUEMENT avec ce JSON : {"recettes":[ RECETTE, ... ]} où chaque RECETTE suit ce schéma, plus "createur" et "composants" :
${schema}
${langue}`;
    let room = 27500 - p.length; const lignes: string[] = [];
    for (const l of liste.split("\n")) { if (!l || room - l.length - 1 < 0) break; room -= l.length + 1; lignes.push(l); }
    return p.replace("§LISTE§", () => lignes.join("\n") || "(aucune)");
  }
  return `Tu es un chef qui range des recettes trouvées sur internet dans une appli mobile de cuisine.
${url ? `La recette vient du site ${host(url)} (${url}).` : "La recette a été copiée depuis un message, un mail ou une note. Elle peut être écrite en vrac, en abrégé, avec des fautes ou sans quantités précises : remets-la au propre sans rien inventer."}
Voici le texte copié (il peut contenir d'autres choses autour, comme des menus, des publicités, des commentaires ou une conversation : ignore tout ce qui n'est pas la recette) :
"""
${texte.slice(0, 60000)}
"""
Garde seulement la ou les vraies recettes (en général une seule).
${RULES}

Réponds UNIQUEMENT avec ce JSON : {"recettes":[ RECETTE, ... ]} où chaque RECETTE suit ce schéma :
${schema}
${langue}`;
}

// Lecture « double » (essai du 25/12/2026) : la plus grande part du temps est la réflexion de l'IA, surtout pour peser chaque
// ingrédient et calculer les valeurs nutritionnelles. On essaie de faire faire ce calcul par une 2e demande, en même temps que
// la recette : le temps devient celui de la plus longue des deux.
const NUTRI_RX = /^ "(pesees|nutrition|sport)":/;
// La 1re demande ne pèse pas la recette principale, mais garde pesées, nutrition et étiquettes pour les AUTRES recettes
// (bases, sauces, éléments d'un assemblage), que la 2e demande ne regarde pas.
const SCHEMA_SANS = SCHEMA.split("\n").filter((l) => !NUTRI_RX.test(l)).join("\n")
  + "\nPour la recette PRINCIPALE, ne donne pas les champs suivants. Pour toute AUTRE recette (base, sauce, élément de \"composants\"), ajoute-les :\n"
  + SCHEMA.split("\n").filter((l) => NUTRI_RX.test(l)).join("\n").replace(/,\s*$/, "");
const ATTENTE_PESEE_MS = 10_000; // sans la fenêtre « attente », la recette est rangée tout de suite : on attend un peu la pesée
const ATTENTE_PESEE_CHOIX_MS = 2_000; // après « Enregistrer » dans la fenêtre : la pesée est presque toujours déjà là
const SCHEMA_NUTRI = "{\n \"titre\": string,\n \"portions\": nombre,\n" + SCHEMA.split("\n").filter((l) => NUTRI_RX.test(l)).join("\n").replace(/,\s*$/, "") + "\n}";
function consigneNutri(url: string, plat: string, texte: string, en: boolean) {
  return `Tu es un diététicien qui calcule les valeurs nutritionnelles d'une recette ${plat ? `vue sur ${plat} (${url})` : url ? `du site ${host(url)}` : "copiée par la personne"}.
Voici le texte (il peut contenir des hashtags, des emojis, des pubs : garde seulement la recette) :
"""
${texte.slice(0, 20000)}
"""
Prends la recette PRINCIPALE (pas une base ni un élément à part) avec TOUS ses ingrédients, toutes ses parties comprises.
Réponds UNIQUEMENT avec ce JSON :
${SCHEMA_NUTRI}
${en ? "Food names stay in French (Ciqual)." : "Tout en français."}`;
}
// la recette principale : la 1re qui n'est pas une base
const principale = (o: any) => arr(o?.recettes).find((x: any) => x && !x.base && x.categorie !== "Sauce") || arr(o?.recettes)[0];
// fusionne la pesée dans la recette principale ; les valeurs par portion suivent son nombre de portions
function fusion(o: any, n: any) {
  const r = principale(o);
  if (!r || !n || typeof n !== "object") return o;
  if (arr(n.pesees).length) r.pesees = n.pesees;
  if (n.nutrition && typeof n.nutrition === "object") {
    const k = nbPortions(n.portions) > 0 ? nbPortions(n.portions) / (nbPortions(r.portions) || 4) : 1; // sans nombre de portions, la recette est rangée pour 4 (clean)
    r.nutrition = Object.fromEntries(Object.entries(n.nutrition).map(([c, v]) => [c, typeof v === "number" ? Math.round(v * k * 10) / 10 : v]));
  }
  if (Array.isArray(n.sport)) r.sport = n.sport;
  return o;
}

const ingLignes = (r: any) => arr(r.ingredients).flatMap((g: any) => arr(g.items)).map((i: any) => [i.q != null ? String(i.q).replace(".", ",") : "", i.unite, i.nom].filter(Boolean).join(" ").trim()).filter(Boolean);

async function finir(sb: SB, id: string, etat: string | null, resultat: unknown, titre = "") {
  await sb.from("mj_envois").update({ etat, resultat, ...(titre ? { titre: titre.slice(0, 120) } : {}) }).eq("id", id);
}

// la photo de couverture de la publication (souvent le plat terminé), rangée avec les photos du compte ; "" sans photo
async function rangerPhoto(sb: SB, owner: string, image: string): Promise<string> {
  const m = image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return "";
  try {
    const bin = atob(m[2]), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const pid = hex();
    const up = await sb.storage.from("fichiers").upload(`${owner}/mijonote/${pid}`, u, { contentType: m[1], upsert: true });
    return up.error ? "" : pid;
  } catch { return ""; }
}

async function travail(sb: SB, lire: Lecteur, job: { id: string; owner: string; texte: string; en: boolean; attente: boolean }) {
  const { id, owner, texte, en, attente } = job;
  const L = (fr: string, e: string) => en ? e : fr;
  const debut = Date.now(), fin = debut + 125_000;
  try {
    const { url, rest } = lienDe(texte);
    // lien d'une recette Mijonote, ou presque rien à lire : l'appli s'en occupe à l'ouverture (comme avant)
    if ((url && /recette\.html#[0-9a-f]{32}|[?&]recette=[0-9a-f]{32}/.test(texte)) || (!url && rest.length < 20)) return await finir(sb, id, null, { appli: true });
    const plat = url ? platformOf(url) : "";
    const { data: miennes } = await sb.from("docs").select("path,titre:data->>titre,categorie:data->>categorie,lien:data->>lien").eq("owner", owner).like("path", APP + "recettes/%").limit(3000);
    const carnet = arr(miennes).map((d: any) => ({ id: String(d.path).slice((APP + "recettes/").length), titre: d.titre || "", categorie: d.categorie || "", lien: d.lien || "" }));
    const deja = url && carnet.find((r) => r.lien === url);
    if (deja) return await finir(sb, id, "fait", { deja: true, recettes: [{ titre: deja.titre }] }, deja.titre);
    let cap = "", image = "";
    if (url) { try { const o = await lire(url); cap = String(o.texte || "").trim(); image = o.image || ""; } catch { /* la page n'a pas pu être lue */ } }
    const txt = [cap, rest].filter(Boolean).join("\n\n");
    if (plat && txt.length <= 20) {
      return await finir(sb, id, null, { erreur: L(`${plat} ne laisse pas lire cette publication. Ouvre Mijonote : le lien t'attend dans Ajouter, avec une capture de la légende ce sera bon.`, `${plat} won't let this post be read. Open Mijonote: the link is waiting in Add.`) });
    }
    if (!txt.trim()) return await finir(sb, id, null, { erreur: L("Je n'ai pas pu ouvrir cette page. Ouvre Mijonote : le lien t'attend dans Ajouter.", "Couldn't open this page. Open Mijonote: the link is waiting in Add.") });
    const double = Deno.env.get("MJ_DOUBLE") !== "non"; // secret MJ_DOUBLE=non pour revenir à une seule demande
    // comme la fonction « ia » (version 23) : chaque demande à Claude compte, pour le compte ET dans le plafond du jour
    // des comptes Jobello (« *tout:jobello* », IA_TOTAL_JOBELLO), le même que les demandes de Mijonote passées par « ia »
    let ok = true;
    for (let i = 0; i < (double ? 2 : 1) && ok; i++) {
      const moi = await sb.rpc("fn_quota_hit", { p_ip: `u:${owner}`, p_fn: "ia", p_max: Number(Deno.env.get("IA_PLAFOND_JOUR")) || 300 });
      if (moi.data === false) ok = false;
      else if ((await sb.rpc("fn_quota_hit", { p_ip: "*tout:jobello*", p_fn: "ia", p_max: totalJobello() })).data === false) ok = false;
    }
    if (!ok) return await finir(sb, id, null, { erreur: L("Trop de lectures aujourd'hui : réessaie demain depuis Mijonote.", "Too many readings today: try again tomorrow.") });
    const liste = carnet.map((r) => [r.id, r.titre, r.categorie].join(" | ")).join("\n");
    const t_ia = Date.now();
    // la photo de couverture part pendant que l'IA lit : elle n'ajoute plus d'attente à la fin
    const envoiPhoto = rangerPhoto(sb, owner, image);
    const jeter = async () => { const p = await envoiPhoto; if (p) await sb.storage.from("fichiers").remove([`${owner}/mijonote/${p}`]).catch(() => {}); };
    let lecture: Lecture;
    try { lecture = await lireIA(consigne(url, plat, txt, liste, en), fin, double ? { sans: consigne(url, plat, txt, liste, en, SCHEMA_SANS), nutri: consigneNutri(url, plat, txt, en) } : undefined, !en && Deno.env.get("MJ_VITE") !== "non" && lectureVite(txt) ? txt : ""); }
    catch (e) { await jeter(); throw e; }
    const { o: out, pesee } = lecture;
    if (!attente) { const n = await auPlus(pesee, ATTENTE_PESEE_MS); if (n) fusion(out, n); }
    console.log(JSON.stringify({ lire: "temps", legende_ms: t_ia - debut, ia_ms: Date.now() - t_ia }));
    const ids = new Set(carnet.map((r) => r.id));
    const trouvees = arr(out?.recettes).map((raw: any) => ({ raw, r: clean(raw, ids, en) })).filter(({ r }) => r.ingredients.length || r.etapes.length);
    if (!trouvees.length) { await jeter(); return await finir(sb, id, null, { erreur: L("Je n'ai pas trouvé de recette dans ce partage. Ouvre Mijonote : le lien t'attend dans Ajouter.", "No recipe found in this share. Open Mijonote: the link is waiting in Add.") }); }
    const photo = await envoiPhoto;
    const lang = en ? "en" : "fr", now = () => new Date().toISOString(), livre = plat || host(url) || L("Recette perso", "Personal recipe");
    // les fiches à ranger, avec leur clé choisie d'avance : écrites tout de suite, ou (fenêtre « attente ») quand la personne
    // touche Enregistrer, ou toutes seules à la fin du délai si elle a fermé la fenêtre sans choisir
    const plan: { k: string; data: any }[] = [];
    const ecrire = (data: any) => { const k = rid(); plan.push({ k, data }); return k; };
    const ranger = async () => {
      for (const { k, data } of plan) {
        const { error } = await sb.from("docs").upsert({ owner, path: APP + "recettes/" + k, col: APP + "recettes", data, updated_at: now() });
        if (error) throw new Error(error.message);
      }
    };
    const vues: any[] = [], ids_rangees: string[] = [], fiches: any[] = [];
    let fichePrincipale: any = null; // celle qui recevra la pesée si elle arrive après la recette (fenêtre « attente »)
    for (const { raw, r } of trouvees) {
      const comps: any[] = [];
      for (const c of arr(r.composants)) {
        if (!c.recette) { comps.push({ nom: c.nom, achat: !!c.achat, id: c.id || null }); continue; }
        const { proposee, ...sub } = c.recette;
        const k = ecrire({ lang, ...sub, astuces: [...(proposee ? [L(`Recette classique proposée par Mijonote pour « ${r.titre} » : la vidéo ne la détaille pas. Elle est écrite par une IA, pas testée : vérifie les allergènes. Adapte-la à ton goût.`, `Classic recipe suggested by Mijonote for “${r.titre}”: the video doesn't show it. It is written by AI, not tested: check the allergens. Adjust it to your taste.`)] : []), ...arr(sub.astuces)], origine: { titre: r.titre }, livre, page: "", provenance: proposee ? "suggestion" : (plat ? "reseau" : "site"), ajoute: Date.now() });
        comps.push({ nom: c.nom, achat: false, id: k });
      }
      const { composants: _c, ...base } = r;
      const createur = plat ? String(raw?.createur || "").trim().slice(0, 80) : "";
      const cle = ecrire({
        lang, ...base, ...(comps.length ? { composants: comps } : {}), page: "", ...(url ? { lien: url } : {}), livre,
        ...(createur ? { auteur: createur } : {}), ...(photo ? { photo } : {}), ...(plat ? { video: true } : {}),
        provenance: plat ? "reseau" : url ? "site" : "texte", ajoute: Date.now(),
      });
      ids_rangees.push(cle);
      fiches.push(plan[plan.length - 1].data);
      if (raw === principale(out)) fichePrincipale = plan[plan.length - 1].data;
      vues.push({ titre: r.titre, resume: r.resume, portions: r.portions, temps: (r.prepa_min || 0) + (r.cuisson_min || 0) + (r.repos_min || 0) || null, ingredients: ingLignes(r).slice(0, 14) });
    }
    const fait = { recettes: vues, ids: ids_rangees, ...(photo ? { photo } : {}) };
    if (attente) {
      // la fenêtre montre les fiches (« fiches ») avec Enregistrer / Voir le détail / Ignorer ; elle répond par l'action « decider »
      await finir(sb, id, "lu", { ...fait, fiches }, vues[0].titre);
      let choix = "";
      const lue = Date.now();
      while (Date.now() < fin + 10_000) {
        await new Promise((ok) => setTimeout(ok, Date.now() - lue < 30_000 ? 1000 : 2500)); // on choisit presque toujours dans les 30 s
        const { data: e } = await sb.from("mj_envois").select("etat").eq("id", id).maybeSingle();
        if (!e) return; // effacée
        if (e.etat !== "lu") { choix = String(e.etat || ""); break; }
      }
      if (!choix) {
        // délai fini sans choix : on prend la ligne « lu » → « garder » d'un seul coup, pour qu'un « Ignorer » touché au même
        // moment ne soit pas annoncé comme fait alors que la recette est rangée (decider ne trouve plus « lu » et répond l'état)
        const { data: pris } = await sb.from("mj_envois").update({ etat: "garder" }).eq("id", id).eq("etat", "lu").select("id");
        if (pris && pris.length) choix = "garder";
        else {
          const { data: e } = await sb.from("mj_envois").select("etat").eq("id", id).maybeSingle();
          if (!e) return;
          choix = String(e.etat || "");
        }
      }
      if (choix === "ignore") { console.log(JSON.stringify({ lire: "ignorée" })); await jeter(); return await finir(sb, id, "fait", { ignore: true, recettes: vues }, vues[0].titre); }
      // « garder », ou fenêtre fermée sans choisir : on range quand même (Tullio : « qu'il continue d'enregistrer »)
      if (choix && choix !== "garder") return;
      // fiches ignorées une à une dans la fenêtre (action « decider », choix « retirer ») : elles ne sont pas rangées
      const { data: apres } = await sb.from("mj_envois").select("resultat").eq("id", id).maybeSingle();
      const sans = new Set(arr(apres?.resultat?.sans).map(String));
      if (sans.size) {
        // les sauces et bases créées pour une fiche ignorée partent avec elle, sauf si une fiche gardée s'en sert aussi
        const lies = (ignoree: boolean) => plan.filter((p) => sans.has(p.k) === ignoree && ids_rangees.includes(p.k)).flatMap((p) => arr(p.data.composants).map((c: any) => String(c.id || "")));
        const gardes = new Set(lies(false));
        for (const id2 of lies(true)) if (id2 && !gardes.has(id2) && !ids_rangees.includes(id2)) sans.add(id2);
        for (let i = plan.length - 1; i >= 0; i--) if (sans.has(plan[i].k)) plan.splice(i, 1);
        for (let i = ids_rangees.length - 1; i >= 0; i--) if (sans.has(ids_rangees[i])) { ids_rangees.splice(i, 1); vues.splice(i, 1); }
        if (!ids_rangees.length) { await jeter(); return await finir(sb, id, "fait", { ignore: true, recettes: [] }); }
      }
    }
    if (attente && fichePrincipale) {
      // la fenêtre a montré la recette sans attendre la pesée : on l'ajoute au moment de ranger
      const n = await auPlus(pesee, ATTENTE_PESEE_CHOIX_MS);
      if (n) {
        fusion(out, n);
        const { pesees: p, nutrition, sport } = clean({ ...principale(out), composants: [] }, ids, en);
        Object.assign(fichePrincipale, { nutrition, sport, ...(p ? { pesees: p } : {}) });
      }
    }
    await ranger();
    console.log(JSON.stringify({ lire: "rangée", n: vues.length, plat, photo: !!photo, attente }));
    await finir(sb, id, "fait", fait, vues[0].titre);
  } catch (e) {
    console.log(JSON.stringify({ lire: "échec", erreur: String((e as Error)?.message || e).slice(0, 160) }));
    await finir(sb, id, null, { erreur: L("La lecture n'a pas marché. Ouvre Mijonote : la recette sera relue là-bas.", "Reading failed. Open Mijonote: it will be read again there.") }).catch(() => {});
  }
}

// POST { action: "importer", token, id, texte, lang } -> { ok, id } tout de suite ; la lecture continue en arrière-plan.
export async function importer(sb: SB, lire: Lecteur, body: any, SHARE_DE: string) {
  const token = String(body?.token || ""), id = String(body?.id || "").toLowerCase(), texte = String(body?.texte || "").slice(0, 6000).trim();
  if (!/^[a-f0-9]{32}$/.test(token) || !UUID.test(id) || !texte) return { status: 400, body: { error: "requête invalide" } };
  const { data: d } = await sb.from("mj_demandes").select("owner").eq("token", token).eq("de", SHARE_DE).maybeSingle();
  if (!d) return { status: 404, body: { error: "clé inconnue : ouvre Mijonote une fois" } };
  const { data: deja } = await sb.from("mj_envois").select("id,token").eq("id", id).maybeSingle();
  if (deja) return deja.token === token ? { status: 200, body: { ok: true, id } } : { status: 409, body: { error: "requête invalide" } };
  const { count } = await sb.from("mj_envois").select("id", { count: "exact", head: true }).eq("token", token).or("etat.is.null,etat.neq.fait");
  if ((count || 0) >= 30) return { status: 429, body: { error: "Ta boîte Mijonote est pleine : ouvre l'appli pour ranger les recettes." } };
  const { data: q } = await sb.rpc("fn_quota_hit", { p_ip: `t:${token}`, p_fn: "mj_importer", p_max: 60 });
  if (q === false) return { status: 429, body: { error: "Trop de partages aujourd'hui." } };
  const { error } = await sb.from("mj_envois").insert({ id, token, owner: d.owner, qui: "Partager", titre: "", texte, fichiers: [], etat: "lecture" });
  if (error) return { status: 500, body: { error: error.message } };
  const job = travail(sb, lire, { id, owner: d.owner, texte, en: body?.lang === "en", attente: body?.attente === true });
  // @ts-ignore EdgeRuntime existe dans les fonctions Supabase
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(job); else job.catch(() => {});
  return { status: 200, body: { ok: true, id } };
}

// POST { action: "suivre", token, id } -> { etat, resultat, photo? } (photo = adresse signée 10 minutes)
export async function suivre(sb: SB, body: any) {
  const token = String(body?.token || ""), id = String(body?.id || "").toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(token) || !UUID.test(id)) return { status: 400, body: { error: "requête invalide" } };
  const { data: e } = await sb.from("mj_envois").select("owner,etat,resultat").eq("id", id).eq("token", token).maybeSingle();
  if (!e) return { status: 200, body: { etat: "parti" } }; // déjà rangée et effacée par l'appli
  let photo = "";
  const p = e.resultat?.photo;
  if (typeof p === "string" && /^[0-9a-f]{32}$/.test(p)) {
    const { data } = await sb.storage.from("fichiers").createSignedUrl(`${e.owner}/mijonote/${p}`, 600);
    photo = data?.signedUrl || "";
  }
  const { photo: _p, ...resultat } = e.resultat || {};
  return { status: 200, body: { etat: e.etat || "", resultat, ...(photo ? { photo } : {}) } };
}

// choix « retirer » + recette : une seule fiche parmi plusieurs est ignorée, la lecture reste en attente.
// POST { action: "decider", token, id, choix: "garder" | "ignore" } : réponse de la fenêtre à une lecture « attente » (etat « lu »).
// -> { ok: true } si le choix est pris, sinon { etat } (déjà rangée toute seule à la fin du délai, ou plus là).
export async function decider(sb: SB, body: any) {
  const token = String(body?.token || ""), id = String(body?.id || "").toLowerCase(), choix = String(body?.choix || "");
  if (!/^[a-f0-9]{32}$/.test(token) || !UUID.test(id) || !["garder", "ignore", "retirer"].includes(choix)) return { status: 400, body: { error: "requête invalide" } };
  if (choix === "retirer") {
    const { data: l } = await sb.from("mj_envois").select("etat,resultat").eq("id", id).eq("token", token).maybeSingle();
    if (!l || l.etat !== "lu") return { status: 200, body: { etat: l ? l.etat || "" : "parti" } };
    const sans = [...new Set([...arr(l.resultat?.sans), String(body?.recette || "").slice(0, 64)])].slice(0, 20);
    await sb.from("mj_envois").update({ resultat: { ...l.resultat, sans } }).eq("id", id).eq("token", token).eq("etat", "lu");
    return { status: 200, body: { ok: true } };
  }
  const { data } = await sb.from("mj_envois").update({ etat: choix }).eq("id", id).eq("token", token).eq("etat", "lu").select("id");
  if (data && data.length) return { status: 200, body: { ok: true } };
  const { data: e } = await sb.from("mj_envois").select("etat").eq("id", id).eq("token", token).maybeSingle();
  return { status: 200, body: { etat: e ? e.etat || "" : "parti" } };
}
