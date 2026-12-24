// Fonction Supabase « image » : crée l'image réaliste d'une étape de recette pour Mijonote.
// Elle demande l'image à Cloudflare Workers AI et garde le jeton côté serveur (jamais dans l'appli).
// Compte Cloudflare en offre payante « Workers Paid » (depuis la version 9) : 10 000 « neurones » gratuits par jour, puis environ
// 0,2 centime de dollar l'image. Cloudflare n'a pas de plafond de dépense pour Workers AI : c'est la garde ci-dessous qui en sert
// (un plafond par adresse IP et un plafond pour tout le monde, par jour). Sans offre payante, Cloudflare refuse après le gratuit (« quota »).
// Secrets : CLOUDFLARE_API_TOKEN (jeton « Workers AI ») et CLOUDFLARE_ACCOUNT_ID (l'identifiant du compte, 32 caractères).
// (Sans le second, la fonction cherche le compte du jeton, mais un jeton « Workers AI » seul ne peut pas lister les comptes.)
// Appel : POST { prompt, seed? } (ou { mode: "photo", … } : voir photoIA plus bas) avec l'en-tête apikey de l'appli -> l'image (image/jpeg) ; sinon { code } :
//   quota (plus d'images aujourd'hui), off (pas branché ; « missing » nomme le secret absent, « bad » celui dont la valeur
//   n'a pas la bonne forme), busy (réessayer plus tard), slow (Cloudflare n'a pas répondu dans les temps : redemander cette image),
//   refused (image refusée par le filtre de Cloudflare), bad_request, unauthorized.

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

// Garde (ajoutée le 2026-11-26, contrôle de sécurité) : seules tes applis peuvent appeler la fonction
// (sites tulliodisegni-art.github.io, applis mobiles Capacitor, tests en local), et chaque adresse IP a un plafond par jour,
// pour qu'un inconnu qui récupère l'adresse ne puisse pas épuiser le quota gratuit. Si le compteur ne répond pas, on laisse passer.
// Version 9 : plafond par IP relevé à 400 (un gros carnet se remplit en deux ou trois jours), et un plafond pour TOUT le monde
// (IMAGE_PLAFOND_TOTAL, 2000 par jour UTC par défaut, soit 3,80 $ au plus) : au-delà, « quota » et l'appli réessaie dans une heure.
const ORIGINES = [/^https:\/\/tulliodisegni-art\.github\.io$/, /^capacitor:\/\/localhost$/, /^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/];
const PLAFOND_JOUR = Number(Deno.env.get("IMAGE_PLAFOND_JOUR")) || 400;
const PLAFOND_TOTAL = Number(Deno.env.get("IMAGE_PLAFOND_TOTAL")) || 2000;
// 23/12/2026 (version 14, jugement de Mijonote) : l'en-tête « Origin » se falsifie hors navigateur. L'appli envoie maintenant la
// session du compte (authorization: Bearer <jeton>), vérifiée auprès de la base : le plafond devient alors par compte.
// Interrupteur IMAGE_EXIGER_COMPTE = 1 : refuse les demandes sans compte. À allumer quand les testeurs auront la nouvelle version
// de l'appli (les anciennes n'envoient pas leur session et perdraient les images des étapes).
const EXIGER_COMPTE = Deno.env.get("IMAGE_EXIGER_COMPTE") === "1";
async function compte(req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!t || !t.startsWith("eyJ") || t.split(".").length !== 3) return null;
  const sr = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const url = Deno.env.get("SUPABASE_URL") || "";
  if (!sr || !url) return null;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: sr, authorization: `Bearer ${t}` } });
    if (!r.ok) return null;
    const u = await r.json();
    return typeof u?.id === "string" && u.id ? u.id : null;
  } catch { return null; }
}
async function garde(req, fn, max, qui = null) {
  const origine = req.headers.get("origin") || "";
  if (!ORIGINES.some((r) => r.test(origine))) {
    console.log(JSON.stringify({ garde: "origine refusée", origine: origine.slice(0, 80) }));
    return "origine";
  }
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  const sr = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const url = Deno.env.get("SUPABASE_URL") || "";
  if (!sr || !url) return null;
  // false = plafond atteint ; null = compteur indisponible (on laisse passer)
  const hit = async (who, n) => {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/fn_quota_hit`, {
        method: "POST",
        headers: { apikey: sr, ...(sr.startsWith("eyJ") ? { authorization: `Bearer ${sr}` } : {}), "content-type": "application/json" },
        body: JSON.stringify({ p_ip: who, p_fn: fn, p_max: n }),
      });
      return r.ok ? (await r.json()) !== false : null;
    } catch { return null; }
  };
  if ((await hit(qui ? `u:${qui}` : ip, max)) === false) {
    console.log(JSON.stringify({ garde: "plafond du jour atteint", fn }));
    return "quota";
  }
  // (« *tout* » n'est jamais une adresse IP : c'est le compteur de tout le monde)
  if (fn === "image" && (await hit("*tout*", PLAFOND_TOTAL)) === false) {
    console.log(JSON.stringify({ garde: "plafond total du jour atteint", fn }));
    return "quota";
  }
  return null;
}

// FLUX.1 schnell : 4,8 neurones par tuile de 512 px + 9,6 par pas et par tuile, soit environ 173 neurones l'image (1024 px, 4 pas),
// c'est-à-dire environ 0,0019 $ (mesuré : le gratuit tient 58 images par jour).
const MODEL = "@cf/black-forest-labs/flux-1-schnell";
const STEPS = 4;
const MAX_PROMPT = 1500;
// Cloudflare garde parfois une demande en l'air deux minutes avant de répondre « Request timeout » (vu le 2026-11-25, alors qu'une image
// prend 2 à 6 secondes). On n'attend pas : passé ce délai, la fonction répond « slow » et l'appli redemande cette image-là.
const SLOW_MS = 22000;
// la clé publique de l'appli (celle qui est dans son code) : sans elle, la demande est refusée
const PUBLIC_KEYS = ["sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo", Deno.env.get("SUPABASE_ANON_KEY") || ""].filter(Boolean);

// Un identifiant de compte Cloudflare, c'est 32 caractères hexadécimaux et rien d'autre. Tout ce qui n'a pas cette forme
// (un jeton collé là par erreur, par exemple) n'entre jamais dans une adresse : Cloudflare la recopie dans ses messages d'erreur.
const ACCOUNT_RE = /^[0-9a-f]{32}$/i;
function accountIn(v) {
  const s = v.trim().replace(/^["']+|["']+$/g, "");
  if (ACCOUNT_RE.test(s)) return s.toLowerCase();
  // l'adresse du tableau de bord collée en entier : https://dash.cloudflare.com/<compte>/…
  const m = s.match(/(?:^|[\/=\s])([0-9a-f]{32})(?=$|[\/?#&\s])/i);
  return m ? m[1].toLowerCase() : null;
}
// le compte Cloudflare : le secret s'il est rempli, sinon celui du jeton (retrouvé une fois, quand il n'y en a qu'un)
let accountMemo = "";
async function accountOf(token) {
  const fixed = (Deno.env.get("CLOUDFLARE_ACCOUNT_ID") || "").trim();
  if (fixed) return accountIn(fixed) || "";
  if (accountMemo) return accountMemo;
  try {
    const r = await fetch("https://api.cloudflare.com/client/v4/accounts?per_page=5", { headers: { authorization: `Bearer ${token}` } });
    const d = await r.json();
    const ids = (Array.isArray(d?.result) ? d.result : []).map((a) => a?.id).filter((x) => typeof x === "string" && /^[0-9a-f]{32}$/.test(x));
    if (ids.length === 1) accountMemo = ids[0];
    else console.error("image: compte introuvable avec ce jeton", r.status, ids.length);
  } catch { /* on répondra qu'il manque */ }
  return accountMemo;
}

function bytesOf(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// 24/12/2026 (version 15) : « Créer une image » de l'onglet Livre de Mijonote. La personne choisit 0 à 3 photos à elle
// (un proche, le plat) et écrit ce qu'elle veut (« Maguy qui tient le plat d'aubergines en souriant ») : Gemini (« Nano Banana »)
// compose l'image à partir de ces photos. Environ 0,034 $ l'image (1K), donc réservé aux comptes connectés, avec un plafond
// par compte (IMAGE_IA_JOUR, 20 par jour) et pour tout le monde (IMAGE_IA_TOTAL, 300 par jour, soit 10 $ au plus).
// Appel : POST { mode: "photo", prompt, refs?: ["data:image/jpeg;base64,…", …], format?: "4:3" | "3:4" | "1:1" } -> l'image ; sinon { code }.
const IA_MODELES = (Deno.env.get("IMAGE_IA_MODELES") || "gemini-nano-banana-2.1,gemini-3.1-flash-image").split(",").map((m) => m.trim()).filter(Boolean);
const IA_JOUR = Number(Deno.env.get("IMAGE_IA_JOUR")) || 20;
const IA_TOTAL = Number(Deno.env.get("IMAGE_IA_TOTAL")) || 300;
const FORMATS = ["4:3", "3:4", "1:1", "2:3", "3:2"];
async function photoIA(req, body, qui) {
  if (!qui) return json({ code: "unauthorized" }, 401);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const refs = Array.isArray(body?.refs) ? body.refs : [];
  if (!prompt || prompt.length > MAX_PROMPT || refs.length > 3) return json({ code: "bad_request" }, 400);
  const parts = [];
  for (const d of refs) {
    const m = typeof d === "string" ? d.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!m || m[2].length > 5_000_000) return json({ code: "bad_request" }, 400);
    parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
  }
  const g = await garde(req, "image-ia", IA_JOUR, qui);
  if (g === "origine") return json({ code: "unauthorized" }, 403);
  if (g === "quota") return json({ code: "quota" }, 429);
  const sr = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", url = Deno.env.get("SUPABASE_URL") || "";
  if (sr && url) {
    try {
      const r = await fetch(`${url}/rest/v1/rpc/fn_quota_hit`, {
        method: "POST",
        headers: { apikey: sr, ...(sr.startsWith("eyJ") ? { authorization: `Bearer ${sr}` } : {}), "content-type": "application/json" },
        body: JSON.stringify({ p_ip: "*tout*", p_fn: "image-ia", p_max: IA_TOTAL }),
      });
      if (r.ok && (await r.json()) === false) return json({ code: "quota" }, 429);
    } catch { /* compteur indisponible : on laisse passer */ }
  }
  const key = (Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_API_kEY") || "").trim();
  if (!key) return json({ code: "off", missing: ["GEMINI_API_KEY"] }, 503);
  const format = FORMATS.includes(body?.format) ? body.format : "4:3";
  const consigne = `${prompt}\n\n${parts.length ? "Utilise les photos jointes comme modèles : garde fidèlement le visage, les traits et l'allure des personnes, et l'aspect des plats et des objets qu'elles montrent. " : ""}` +
    "Photo réaliste, naturelle et chaleureuse, lumière douce, pour un livre de recettes de famille. Pas de texte, pas de logo, pas de cadre.";
  parts.push({ text: consigne });
  let last = "busy";
  for (const model of IA_MODELES) {
    let r, res;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        signal: AbortSignal.timeout(90_000),
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: format } } }),
      });
      res = await r.json();
    } catch (e) {
      console.error("image ia:", model, "pas de réponse", String(e?.name || e));
      last = "slow";
      continue;
    }
    if (r.ok) {
      const c = res?.candidates?.[0];
      const img = (c?.content?.parts || []).map((p) => p.inlineData || p.inline_data).find((d) => d?.data);
      console.log(JSON.stringify({ model, refs: refs.length, fin: c?.finishReason, block: res?.promptFeedback?.blockReason, image: !!img }));
      if (img) {
        let bytes;
        try { bytes = bytesOf(img.data); } catch { return json({ code: "busy" }, 502); }
        return new Response(bytes, { headers: { ...cors, "content-type": img.mimeType || img.mime_type || "image/png", "cache-control": "no-store" } });
      }
      // pas d'image : refus du filtre (personne connue, contenu interdit…) ou réponse en texte seul
      return json({ code: "refused" }, 422);
    }
    console.error("image ia:", model, r.status, String(res?.error?.status || ""), String(res?.error?.message || "").slice(0, 160));
    if (r.status === 400 && /safety|blocked|policy/i.test(String(res?.error?.message || ""))) return json({ code: "refused" }, 422);
    if (![400, 404, 429, 500, 503].includes(r.status)) break;
    last = r.status === 429 ? "busy" : last;
  }
  return json({ code: last }, last === "slow" ? 504 : 503);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ code: "bad_request" }, 405);

  const key = (req.headers.get("apikey") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")).trim();
  if (!PUBLIC_KEYS.includes(key)) return json({ code: "unauthorized" }, 401);
  const qui = await compte(req);
  if (!qui && EXIGER_COMPTE) return json({ code: "unauthorized" }, 401);
  // Mode « photo » (24/12/2026, onglet Livre : « Créer une image ») : on lit le corps tout de suite pour savoir quel service appeler
  let body;
  try { body = await req.json(); } catch { return json({ code: "bad_request" }, 400); }
  if (body?.mode === "photo") return photoIA(req, body, qui);
  const g = await garde(req, "image", PLAFOND_JOUR, qui);
  if (g === "origine") return json({ code: "unauthorized" }, 403);
  if (g === "quota") return json({ code: "quota" }, 429);

  const token = (Deno.env.get("CLOUDFLARE_API_TOKEN") || "").trim();
  if (!token) return json({ code: "off", missing: ["CLOUDFLARE_API_TOKEN"] }, 503);
  // Les deux secrets doivent avoir la bonne forme, et c'est vérifié avant tout appel à Cloudflare :
  // un identifiant de compte à la place du jeton, ou autre chose qu'un identifiant de compte (un jeton, par exemple) à la place du compte.
  if (ACCOUNT_RE.test(token)) return json({ code: "off", bad: ["CLOUDFLARE_API_TOKEN"] }, 503);
  const fixed = (Deno.env.get("CLOUDFLARE_ACCOUNT_ID") || "").trim();
  if (fixed && !accountIn(fixed)) {
    console.error("image: CLOUDFLARE_ACCOUNT_ID n'a pas la forme d'un identifiant de compte (32 caractères)");
    return json({ code: "off", bad: ["CLOUDFLARE_ACCOUNT_ID"] }, 503);
  }

  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > MAX_PROMPT) return json({ code: "bad_request" }, 400);
  const seed = Number.isInteger(body?.seed) && body.seed >= 0 && body.seed <= 4294967295 ? body.seed : null;
  const account = await accountOf(token);
  if (!account) return json({ code: "off", missing: ["CLOUDFLARE_ACCOUNT_ID"] }, 503);

  const limit = Number(Deno.env.get("IMAGE_SLOW_MS")) || SLOW_MS;
  let late = false;
  const ask = (withSeed) => {
    const ctl = new AbortController();
    const t = setTimeout(() => { late = true; ctl.abort(); }, limit);
    return fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${MODEL}`, {
      method: "POST",
      signal: ctl.signal,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ prompt, steps: STEPS, ...(withSeed && seed !== null ? { seed } : {}) }),
    }).finally(() => clearTimeout(t));
  };

  let r;
  try {
    r = await ask(true);
    // si le modèle refuse le champ « seed », on redemande sans (une demande refusée n'est pas comptée)
    if (r.status === 400 && seed !== null) {
      const t = await r.clone().text();
      if (/seed/i.test(t)) r = await ask(false);
    }
  } catch {
    if (late) {
      console.error("image: Cloudflare ne répond pas (abandon après", limit, "ms)");
      return json({ code: "slow" }, 504);
    }
    return json({ code: "busy" }, 502);
  }

  const type = r.headers.get("content-type") || "";
  // certains modèles répondent directement par l'image
  if (r.ok && /^image\//.test(type)) {
    return new Response(r.body, { headers: { ...cors, "content-type": type, "cache-control": "no-store" } });
  }

  let out = null;
  try { out = await r.json(); } catch { /* réponse illisible */ }
  const errs = Array.isArray(out?.errors) ? out.errors : [];
  const codes = errs.map((e) => Number(e?.code));
  const text = errs.map((e) => String(e?.message || "")).join(" ");

  if (r.ok && out?.success !== false) {
    const b64 = out?.result?.image ?? out?.image;
    if (typeof b64 === "string" && b64.length > 1000) {
      let bytes;
      try { bytes = bytesOf(b64.replace(/^data:image\/\w+;base64,/, "")); } catch { return json({ code: "busy" }, 502); }
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      return new Response(bytes, { headers: { ...cors, "content-type": png ? "image/png" : "image/jpeg", "cache-control": "no-store" } });
    }
    console.error("image: réponse sans image", r.status);
    return json({ code: "busy" }, 502);
  }

  // jamais de jeton dans les journaux : on retire du message de Cloudflare le jeton et tout ce qui ressemble à un secret
  const shown = text.split(token).join("<jeton>").replace(/[A-Za-z0-9_-]{33,}/g, "<…>");
  console.error("image: Cloudflare", r.status, codes.join(","), shown.slice(0, 300));
  // 3036 = quota gratuit du jour atteint ; 3040 = service saturé pour l'instant ; 408 / 3046 = Cloudflare n'a pas fini dans les temps
  if (codes.includes(3036) || /daily free allocation/i.test(text)) return json({ code: "quota" }, 429);
  if (codes.includes(3040) || /capacity temporarily exceeded/i.test(text)) return json({ code: "busy" }, 503);
  if (r.status === 408 || codes.includes(3046) || /request timeout/i.test(text)) return json({ code: "slow" }, 504);
  if (r.status === 401 || r.status === 403) return json({ code: "off" }, 503);
  if (r.status === 429) return json({ code: "busy" }, 503);
  if (r.status >= 500) return json({ code: "busy" }, 502);
  if (r.status === 404) return json({ code: "off" }, 503); // identifiant de compte ou modèle introuvable
  return json({ code: "refused" }, 422);
});
