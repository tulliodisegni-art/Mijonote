// Fonction « ia » partagée (Mijonote, QG Business…) : garde la clé de l'IA côté serveur.
// Copie de la version en ligne (version 23), gardée dans le dépôt de Mijonote depuis le 23/12/2026 pour qu'elle soit relue.
// 16/12/2026 (version 12) : choix de Tullio = Claude pour les textes (Claude Haiku 5.5, crédits API offerts par son forfait Max),
//   Gemini pour la recherche web (5 000 recherches Google offertes par mois) et en secours si Claude ne répond pas
//   (crédits du mois épuisés, saturation, refus). Option « qualite: true » = Claude Sonnet 5.5, pour un texte soigné (CV final).
// 16/12/2026 (version 13) : Jobolino passe par ici (fin de la clé Anthropic gardée sur le téléphone).
//   - images : base64 JPEG comme avant, ou adresse « data:image/png;base64,… » (le type est repris) ;
//   - textes jusqu'à 80 000 caractères (CV + annonce + fiche) ;
//   - « qualite » limité par adresse IP et par jour (IA_QUALITE_JOUR, 60 par défaut) : au-delà, Claude Haiku répond ;
//   - modèle soigné en effort « medium » et un délai total sous les 150 s de Supabase (sinon la fonction est coupée) ;
//   - la réponse dit si le texte a été coupé faute de place (truncated: true).
// 17/12/2026 (version 14) : choix de Tullio = Claude Opus 5.5 pour les textes soignés (« qualite » : CV et lettres de Jobolino)
//   au lieu de Sonnet. Modèle changeable sans toucher au code : secret IA_MODELE_QUALITE.
// 17/12/2026 (version 15) : « audio » (Cozy Spots, « Dicter mon avis » sur iPhone) : un enregistrement « data:audio/wav;base64,… »
//   (au plus 6 Mo). Claude ne lit pas l'audio : ces demandes vont directement à Gemini. Rien ne change pour les autres appels.
// 23/12/2026 (version 21, jugement de Mijonote) : l'en-tête « Origin » se falsifie hors navigateur, donc n'importe qui pouvait
//   appeler la fonction sans compte et dépenser les crédits. Maintenant :
//   - une demande qui porte la session d'un compte de cette base (en-tête authorization: Bearer <jeton>) est comptée par compte
//     (IA_PLAFOND_JOUR par compte et par jour) ;
//   - une demande sans compte garde l'ancien plafond par adresse IP, plus un plafond pour tous les « sans compte » (IA_ANON_TOTAL,
//     100 par jour par défaut depuis le 26/12), et n'a plus droit au modèle soigné (Opus) que dans la limite de IA_QUALITE_ANON_TOTAL (0 par défaut depuis le 26/12 : Opus coupé sans compte) ;
//   - interrupteur IA_EXIGER_COMPTE = 1 : les demandes sans compte sont refusées (401). À allumer quand toutes les applis
//     qui appellent la fonction envoient leur session (Mijonote : fait ; QG, Repz, Mach-1, Jobolino : pas encore).
import Anthropic from "npm:@anthropic-ai/sdk@1";
// Appel : POST { prompt, images?, audio?, web?, rapide?, qualite? } avec l'en-tête apikey -> { text, truncated? } ; sinon { error }.
// « rapide » (ajouté le 2026-11-25 pour les descriptions des photos d'étapes de Mijonote) : un petit travail de fond où la vitesse compte.
//   On commence par le modèle léger (c'est lui qui répond, en une à deux secondes), aucun essai n'attend plus de RAPIDE_MS,
//   et le tout ne dépasse pas RAPIDE_TOTAL_MS : un modèle qui ne répond pas ne bloque plus les suivants. Raison : le 2026-11-25,
//   des appels sont restés 150 secondes sans réponse (jusqu'à l'arrêt de la fonction) parce qu'un des premiers modèles ne répondait pas.
// « lecture » (02/01/2027, Mijonote : recette lue dans un texte ou une légende, sans image) : Haiku en effort « low », sans le délai
//   court de « rapide ». Mesuré sur 12 vrais liens : 15 s au lieu de 22 s, et de meilleures notes (voir mijonote/lire.ts).
// « vite » (avec « lecture ») : texte en français, sans réflexion du tout (5 s), effort « medium » (« low » raccourcit les étapes) ; l'appli redemande avec réflexion si elle a un doute.
//   Sans « rapide », rien ne change pour l'appelant : mêmes modèles, même ordre, pas de délai.
// 21/12/2026 (version 19) : plafonds pour tout le monde par jour (IA_PLAFOND_TOTAL 3000, IA_QUALITE_TOTAL 300), en plus de ceux par adresse IP.
// 25/12/2026 (version 23, demande de Tullio : « limiter pour chaque appli ») : un plafond du jour PAR APPLI au lieu d'un seul pour toutes.
//   L'appli est reconnue à la base qui a créé le compte, jamais à ce que l'appel déclare (impossible à falsifier) :
//   - compte de la base Jobello (Mijonote, site Jobolino, QG…) -> IA_TOTAL_JOBELLO / IA_QUALITE_JOBELLO ;
//   - compte de la base Jobolino (appli des stores, plfxbkyxgjeovxlahasg) -> IA_TOTAL_JOBOLINO / IA_QUALITE_JOBOLINO ;
//   - sans compte -> IA_ANON_TOTAL / IA_QUALITE_ANON_TOTAL, comme avant.
//   Un inconnu sans compte ne peut donc plus vider que le compteur « sans compte » : Mijonote et Jobolino continuent de répondre.
//   Cozy Spots n'est pas concernée : elle a sa propre fonction « ia » dans la base Good Food, avec ses propres plafonds.
// 26/12/2026 (version 25, choix de Tullio après une mesure sur 20 recettes) : « photo: true » avec au moins une image = une photo de
//   recette à lire (Mijonote) -> Claude Sonnet 5.6 (97/100 contre 88 pour Haiku, ~0,06 $ la photo). Réservé aux comptes de la base Jobello.
//   Plafonds à part : IA_PHOTO_JOUR par compte (10) et IA_PHOTO_TOTAL pour tous (30, soit ~1,80 $ par jour). Au-delà, Haiku répond.
//   Liens et textes : Haiku, comme avant.
// 30/12/2026 (version 26) : abonnement « Coach » de Jobolino (CV et lettres soignés). Le contrôle existait dans l'appli seulement ; il est
//   maintenant aussi ici, en demandant à la base Jobolino (coach_etat, avec la session de la personne). ÉTEINT tant que
//   coachplus.config.coach_payant = false dans cette base : la réponse est alors toujours oui. Rien ne change pour les autres applis.
// 30/12/2026 (version 27) : les versions de l'appli iPhone d'avant le 26/12 (groupe « Testeurs ») n'envoient pas « photo: true » : leurs pages
//   manuscrites étaient lues par Haiku. On reconnaît leur consigne de lecture de photos ; mêmes plafonds, donc même dépense au pire.
const photoAncienne = (p: string) => /^Tu es un chef qui transcrit des recettes[^\n]*\nLes \d+ image\(s\) sont (?:des photos de page|les photos \d)/.test(p);
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

// Garde (ajoutée le 2026-11-26, contrôle de sécurité) : seules tes applis peuvent appeler la fonction
// (sites tulliodisegni-art.github.io, applis mobiles Capacitor, tests en local), et chaque adresse IP a un plafond par jour,
// pour qu'un inconnu qui récupère l'adresse ne puisse pas épuiser le quota gratuit. Si le compteur ne répond pas, on laisse passer.
const ORIGINES = [/^https:\/\/tulliodisegni-art\.github\.io$/, /^capacitor:\/\/localhost$/, /^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/];
// 0 est permis (coupe le modèle concerné)
const num = (k: string, d: number) => { const t = (Deno.env.get(k) || "").trim(); const v = Number(t); return t && Number.isFinite(v) && v >= 0 ? v : d; };
const PLAFOND_JOUR = Number(Deno.env.get("IA_PLAFOND_JOUR")) || 300;
const QUALITE_JOUR = Number(Deno.env.get("IA_QUALITE_JOUR")) || 60;
const PHOTO_JOUR = num("IA_PHOTO_JOUR", 10);
const PHOTO_TOTAL = num("IA_PHOTO_TOTAL", 30);
type Appli = "jobello" | "jobolino" | "anon";
// Plafonds du jour (UTC) par appli. 26/12/2026 (Tullio : « 160 € par jour c'est pas rentable ») : bas avant la sortie,
// 300 + 300 + 100 demandes et 20 Opus (Jobolino seulement), soit ~30 $ par jour au pire ; l'usage réel du 24/12 était de 118 demandes.
// Pour les changer sans toucher au code : secrets de la fonction.
// (0 est permis : par exemple IA_QUALITE_ANON_TOTAL = 0 coupe Opus pour les demandes sans compte)
const TOTAUX: Record<Appli, { ia: number; qualite: number }> = {
  jobello: { ia: num("IA_TOTAL_JOBELLO", 300), qualite: num("IA_QUALITE_JOBELLO", 0) }, // Mijonote, site Jobolino, QG
  jobolino: { ia: num("IA_TOTAL_JOBOLINO", 300), qualite: num("IA_QUALITE_JOBOLINO", 20) }, // appli Jobolino des stores
  anon: { ia: num("IA_ANON_TOTAL", 100), qualite: num("IA_QUALITE_ANON_TOTAL", 0) }, // sans compte (QG, Repz, Mach-1, anciennes versions)
};
// Base Jobolino (comptes de l'appli des stores) : adresse et clé PUBLIQUE, celles que l'appli contient déjà.
const JOBOLINO_URL = Deno.env.get("IA_JOBOLINO_URL") || "https://plfxbkyxgjeovxlahasg.supabase.co";
const JOBOLINO_KEY = Deno.env.get("IA_JOBOLINO_KEY") || "sb_publishable_SqXqsjyHPQ9D8bb7k_JdfQ_VYYqN8Hv";
const EXIGER_COMPTE = Deno.env.get("IA_EXIGER_COMPTE") === "1";

const SR = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const URL_BASE = () => Deno.env.get("SUPABASE_URL") || "";
// false = plafond atteint ; true = OK ; null = compteur indisponible (on laisse passer)
async function hit(who: string, fn: string, max: number): Promise<boolean | null> {
  const sr = SR(), url = URL_BASE();
  if (!sr || !url) return null;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/fn_quota_hit`, {
      method: "POST",
      headers: { apikey: sr, ...(sr.startsWith("eyJ") ? { authorization: `Bearer ${sr}` } : {}), "content-type": "application/json" },
      body: JSON.stringify({ p_ip: who, p_fn: fn, p_max: max }),
    });
    return r.ok ? (await r.json()) !== false : null;
  } catch { return null; }
}
// Le compte qui appelle : la session envoyée dans « authorization » est vérifiée auprès de SA base (jamais crue sur parole).
// L'émetteur écrit dans le jeton (« iss ») sert seulement à choisir quelle base interroger ; c'est cette base qui dit oui ou non.
// Renvoie { id: « u:… » (base Jobello) ou « j:… » (base Jobolino), appli }, ou null (pas de session, session expirée, clé publique).
type Qui = { id: string; appli: Appli };
async function compte(req: Request): Promise<Qui | null> {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!t || !t.startsWith("eyJ") || t.split(".").length !== 3) return null;
  let iss = "";
  try { iss = String(JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).iss || ""); } catch { return null; }
  const jobolino = iss.startsWith(JOBOLINO_URL + "/");
  const sr = SR(), url = jobolino ? JOBOLINO_URL : URL_BASE();
  const key = jobolino ? JOBOLINO_KEY : sr;
  if (!key || !url) return null;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = await r.json();
    if (typeof u?.id !== "string" || !u.id) return null;
    return jobolino ? { id: `j:${u.id}`, appli: "jobolino" } : { id: `u:${u.id}`, appli: "jobello" };
  } catch { return null; }
}
// Vrai seulement si la base Jobolino dit clairement « Coach est payant et ce compte ne l'a pas ». Base muette ou en panne : on laisse
// passer, un abonné ne doit pas être bloqué (la dépense reste bornée par IA_QUALITE_JOBOLINO).
async function sansCoach(req: Request): Promise<boolean> {
  try {
    const r = await fetch(`${JOBOLINO_URL}/rest/v1/rpc/coach_etat`, {
      method: "POST",
      headers: { apikey: JOBOLINO_KEY, authorization: req.headers.get("authorization") || "", "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return false;
    const e = await r.json();
    return e?.payant === true && e?.actif === false;
  } catch { return false; }
}
async function garde(req: Request, fn: string, max: number, qui: Qui | null, sansOrigine = false): Promise<"origine" | "quota" | null> {
  const origine = req.headers.get("origin") || "";
  if (!sansOrigine && !ORIGINES.some((r) => r.test(origine))) {
    console.log(JSON.stringify({ garde: "origine refusée", origine: origine.slice(0, 80) }));
    return "origine";
  }
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  // avec un compte : le plafond est par compte (« u: » / « j: » ne sont jamais une adresse IP) ; sans compte : par adresse IP
  if ((await hit(qui ? qui.id : ip, fn, max)) === false) {
    console.log(JSON.stringify({ garde: "plafond du jour atteint", fn, compte: !!qui }));
    return "quota";
  }
  // Plafond du jour de l'appli (version 23) : chaque appli a le sien, une appli qui l'atteint ne bloque pas les autres.
  // Ces compteurs bornent la dépense du jour quoi qu'il arrive (origine falsifiée, adresses IP changées) ; aucun n'est une adresse IP.
  const appli: Appli = qui ? qui.appli : "anon";
  const total = fn === "ia-photo" ? PHOTO_TOTAL : fn === "ia-qualite" ? TOTAUX[appli].qualite : TOTAUX[appli].ia;
  const cle = appli === "anon" ? "*sans-compte*" : `*tout:${appli}*`;
  if ((await hit(cle, fn, total)) === false) {
    console.log(JSON.stringify({ garde: "plafond du jour de l'appli atteint", fn, appli }));
    return "quota";
  }
  return null;
}

// 16/12/2026 (version 11 en ligne) : compte Gemini passé en payant -> Flash-Lite seulement, le moins cher d'abord
// (3.5 Flash-Lite 0,30 $ / 2,50 $ le million de jetons). Plus de « gemini-flash-latest » (= 3.8 Flash, prix doublé au 01/01/2027).
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];
const RAPIDE = MODELS;
const RAPIDE_MS = 12000; // un essai
const RAPIDE_TOTAL_MS = 26000; // tous les essais (Mijonote, de son côté, n'attend pas plus de 30 secondes)

// Une image : base64 (JPEG) ou « data:image/png;base64,… ». Types acceptés par Claude et Gemini.
const TYPES_IMAGE = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type TypeImage = typeof TYPES_IMAGE[number];
function lireImage(d: unknown): { type: TypeImage; data: string } {
  const s = String(d || "");
  const m = s.match(/^data:([^;,]+)[^,]*,/);
  const t = (m ? m[1].toLowerCase() : "image/jpeg") as TypeImage;
  return { type: TYPES_IMAGE.includes(t) ? t : "image/jpeg", data: m ? s.slice(m[0].length) : s };
}
// Un enregistrement : « data:audio/wav;base64,… » (types lus par Gemini).
const TYPES_AUDIO = ["audio/wav", "audio/mp3", "audio/mpeg", "audio/aac", "audio/ogg", "audio/flac", "audio/aiff", "audio/webm", "audio/mp4"];
function lireAudio(d: unknown): { mime_type: string; data: string } | null {
  const m = String(d || "").match(/^data:(audio\/[a-z0-9.+-]+)[^,]*,([A-Za-z0-9+/=]+)$/i);
  if (!m || !TYPES_AUDIO.includes(m[1].toLowerCase())) return null;
  return { mime_type: m[1].toLowerCase(), data: m[2] };
}

async function gemini(key: string, prompt: string, images: string[], web: boolean, rapide = false, audio: { mime_type: string; data: string } | null = null) {
  const parts = [
    ...images.map(lireImage).map((i) => ({ inline_data: { mime_type: i.type, data: i.data } })),
    ...(audio ? [{ inline_data: audio }] : []),
    { text: prompt },
  ];
  const limit = Number(Deno.env.get("IA_RAPIDE_MS")) || RAPIDE_MS;
  const until = Date.now() + (Number(Deno.env.get("IA_RAPIDE_TOTAL_MS")) || RAPIDE_TOTAL_MS);
  let last = "";
  for (const model of rapide ? RAPIDE : MODELS) {
    let r: Response, res: any;
    try {
      let signal: AbortSignal | undefined;
      if (rapide) {
        const left = until - Date.now();
        if (left < Math.min(3000, limit)) { last = last || "pas de réponse dans les temps"; break; }
        signal = AbortSignal.timeout(Math.min(limit, left));
      }
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        ...(signal ? { signal } : {}),
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          ...(web ? { tools: [{ google_search: {} }, { url_context: {} }] } : {}),
        }),
      });
      res = await r.json();
    } catch (e) {
      if (!rapide) throw e;
      // ce modèle ne répond pas (ou sa réponse est illisible) : on passe au suivant
      last = `${model} : pas de réponse`;
      console.log(JSON.stringify({ model, rapide: true, sans_reponse: String((e as Error)?.name || e) }));
      continue;
    }
    if (r.ok) {
      const c = res.candidates?.[0];
      const text = (c?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || "").join("");
      console.log(JSON.stringify({ model, prompt: prompt.length, text: text.length, fin: c?.finishReason, block: res.promptFeedback?.blockReason, ...(rapide ? { rapide: true } : {}), ...(audio ? { audio: audio.data.length } : {}) }));
      if (text.trim()) return text;
      last = `réponse vide (${c?.finishReason || res.promptFeedback?.blockReason || "?"})`;
      continue;
    }
    last = res?.error?.message || `erreur ${r.status}`;
    // pour comprendre pourquoi un modèle est sauté (saturé, retiré…) : le statut et le début du message de Google (la clé n'y figure jamais)
    console.log(JSON.stringify({ model, erreur: r.status, raison: res?.error?.status, message: String(res?.error?.message || "").slice(0, 160), ...(rapide ? { rapide: true } : {}) }));
    if (![400, 404, 429, 500, 503].includes(r.status)) break;
  }
  throw new Error(last);
}

// Claude (secret ANTHROPIC_API_KEY). Renvoie null si Claude n'a pas pu répondre : la fonction passe alors à Gemini.
const HAIKU = "claude-haiku-5-5";
const QUALITE = Deno.env.get("IA_MODELE_QUALITE") || "claude-opus-5-5";
const PHOTO = "claude-sonnet-5-6";
let client: Anthropic | null = null;
async function claude(prompt: string, images: string[], rapide: boolean, model: string, relance = false, lecture = false, vite = false): Promise<{ text: string; truncated: boolean } | null> {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return null;
  client ??= new Anthropic({ apiKey });
  try {
    // Délai total sous les 150 s de Supabase, en gardant de quoi laisser Gemini répondre en secours
    const res = await client.messages.create({
      model,
      max_tokens: 16000,
      ...(vite && model === HAIKU && !relance ? { thinking: { type: "disabled" as const } } : {}),
      output_config: { effort: rapide || relance || (lecture && !vite) ? "low" : "medium" },
      messages: [{
        role: "user",
        content: [
          ...images.map(lireImage).map((i) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: i.type, data: i.data },
          })),
          { type: "text" as const, text: prompt },
        ],
      }],
    }, rapide ? { timeout: 12_000, maxRetries: 0 } : relance ? { timeout: 45_000, maxRetries: 0 } : { timeout: 100_000, maxRetries: 1, signal: AbortSignal.timeout(105_000) });
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    console.log(JSON.stringify({ model, fin: res.stop_reason, entree: res.usage?.input_tokens, sortie: res.usage?.output_tokens }));
    if (res.stop_reason === "refusal" || !text.trim()) return null;
    // 24/12/2026 (version 22) : la réflexion du modèle (effort « medium ») a mangé les 16 000 jetons et la recette JSON
    // de « Version plus protéinée » est arrivée coupée (Mijonote affichait « réponse illisible »). On refait alors une fois
    // la demande en effort « low » (presque sans réflexion, une quinzaine de secondes) avant de renvoyer un texte coupé.
    if (res.stop_reason === "max_tokens" && !rapide && !relance) {
      // (une photo est relancée avec Haiku : le coût d'une photo reste borné)
      const again = await claude(prompt, images, rapide, model === PHOTO ? HAIKU : model, true);
      if (again && !again.truncated) return again;
    }
    return { text, truncated: res.stop_reason === "max_tokens" };
  } catch (e) {
    // crédits épuisés, saturation, panne : on note la raison (jamais la clé) et Gemini prend le relais
    const err = e as { status?: number; message?: string };
    console.log(JSON.stringify({ model, erreur: err?.status, message: String(err?.message || e).slice(0, 160) }));
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  const qui = await compte(req);
  if (!qui && EXIGER_COMPTE) return json({ error: "connexion nécessaire", status: 401 }, 401);
  const g = await garde(req, "ia", PLAFOND_JOUR, qui);
  if (g === "origine") return json({ error: "non autorisé" }, 403);
  if (g === "quota") return json({ error: "trop de demandes aujourd'hui", status: 429 }, 429);
  try {
    const { prompt, images = [], audio: audioIn = null, web = false, rapide = false, qualite = false, photo = false, lecture = false, vite = false } = await req.json();
    if (typeof prompt !== "string" || !prompt || prompt.length > 80000 || !Array.isArray(images) || images.length > 6) {
      return json({ error: "requête invalide" }, 400);
    }
    let audio: { mime_type: string; data: string } | null = null;
    if (audioIn != null) {
      audio = typeof audioIn === "string" && audioIn.length <= 8_000_000 ? lireAudio(audioIn) : null;
      if (!audio) return json({ error: "enregistrement illisible ou trop long" }, 400);
    }
    if (web !== true && !audio) {
      if (qualite === true && qui?.appli === "jobolino" && (await sansCoach(req))) {
        return json({ error: "Cette partie fait partie de Coach.", code: "coach", status: 402 }, 402);
      }
      // Modèle soigné (Opus, plus cher) : plafond à part par compte (ou adresse IP) ; au-delà, Haiku répond
      const soigne = qualite === true && rapide !== true && (await garde(req, "ia-qualite", QUALITE_JOUR, qui, true)) === null;
      // Photo de recette (Sonnet) : même principe, plafond à part ; au-delà, Haiku répond
      const lirePhoto = !soigne && (photo === true || photoAncienne(prompt)) && rapide !== true && images.length > 0 && qui?.appli === "jobello" &&
        (await garde(req, "ia-photo", PHOTO_JOUR, qui, true)) === null;
      const debut = Date.now();
      const lireTexte = lecture === true && !soigne && !images.length;
      let t = await claude(prompt, images, rapide === true, soigne ? QUALITE : lirePhoto ? PHOTO : HAIKU, false, lireTexte, lireTexte && vite === true);
      // Sonnet indisponible (panne, saturation) : Haiku essaie avant Gemini, s'il reste du temps avant l'arrêt de la fonction (150 s)
      if (!t && lirePhoto && Date.now() - debut < 60_000) t = await claude(prompt, images, false, HAIKU, true);
      if (t) return json(t.truncated ? { text: t.text, truncated: true } : { text: t.text });
    }
    const gkey = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_API_kEY");
    if (!gkey) return json({ error: "clé GEMINI_API_KEY absente", status: 503 }, 503);
    return json({ text: await gemini(gkey, prompt, images, web, rapide === true, audio) });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
