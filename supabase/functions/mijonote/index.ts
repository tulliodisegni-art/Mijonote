// Fonction « mijonote » : la page d'un proche (proche.html), la lecture d'un enregistrement de voix,
// et « Partager › Mijonote » (boîte de partage du Raccourci iPhone + lecture de la légende d'un lien).
// Gemini uniquement (secret GEMINI_API_KEY ; compte payant depuis le 16/12/2026 -> modèles Flash-Lite, les moins chers). Les envois sont écrits avec la clé service.
// Copie de la version en ligne gardée dans le dépôt depuis le 24/12/2026 (version 13) : actions « importer » et « suivre »
// (la fenêtre « Enregistrer » de l'iPhone fait lire et ranger la recette ici, voir lire.ts).
import { createClient } from "npm:@supabase/supabase-js@2";
import { decider, essai, importer, suivre } from "./lire.ts";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = /^[a-f0-9]{32}$/;
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
const quota = (req: Request, fn: string, max: number) => quotaDe(ipOf(req), fn, max);
async function quotaDe(qui: string, fn: string, max: number) {
  const { data, error } = await admin().rpc("fn_quota_hit", { p_ip: qui, p_fn: fn, p_max: max });
  return error ? true : !!data; // si le compteur est en panne, on laisse passer plutôt que bloquer l'appli
}
const LIEN_JOURS = 90; // un lien « demander à un proche » ne reçoit plus rien après 90 jours
const MAX_FILES = 9, MAX_IMG = 4_000_000, MAX_AUDIO = 16_000_000, MAX_TOTAL = 24_000_000;

function bytes(b64: string) {
  const s = atob(b64.replace(/^data:[^,]+,/, ""));
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
const ext = (t: string) => /jpeg|jpg/.test(t) ? "jpg" : /png/.test(t) ? "png" : /webp/.test(t) ? "webp" : /heic/.test(t) ? "heic" : /webm/.test(t) ? "webm" : /ogg/.test(t) ? "ogg" : /mpeg|mp3/.test(t) ? "mp3" : /wav/.test(t) ? "wav" : "m4a";

async function demande(token: string) {
  const { data } = await admin().from("mj_demandes").select("qui,de,cree").eq("token", token).maybeSingle();
  if (!data) return json({ error: "lien inconnu" }, 404);
  if (data.de !== SHARE_DE && Date.now() - new Date(data.cree).getTime() > LIEN_JOURS * 864e5) return json({ error: "lien expiré" }, 410);
  return json({ qui: data.qui, de: data.de });
}

async function envoi(body: any) {
  const { token, titre = "", texte = "", fichiers = [] } = body;
  if (!TOKEN.test(String(token)) || !Array.isArray(fichiers) || fichiers.length > MAX_FILES) return json({ error: "requête invalide" }, 400);
  const sb = admin();
  const { data: d } = await sb.from("mj_demandes").select("token,owner,qui,cree").eq("token", token).maybeSingle();
  if (!d) return json({ error: "lien inconnu" }, 404);
  if (Date.now() - new Date(d.cree).getTime() > LIEN_JOURS * 864e5) return json({ error: "lien expiré" }, 410);
  const { count } = await sb.from("mj_envois").select("id", { count: "exact", head: true }).eq("token", token);
  if ((count || 0) >= 20) return json({ error: "trop d'envois sur ce lien" }, 429);
  const id = crypto.randomUUID(), out: { path: string; type: string }[] = [];
  let total = 0;
  for (const [i, f] of fichiers.entries()) {
    const type = String(f?.type || "").split(";")[0];
    if (!/^(image|audio|video)\/[\w.+-]+$/.test(type) || typeof f?.data !== "string") return json({ error: "fichier invalide" }, 400);
    const b = bytes(f.data);
    total += b.length;
    if (b.length > (type.startsWith("image") ? MAX_IMG : MAX_AUDIO) || total > MAX_TOTAL) return json({ error: "fichier trop lourd" }, 413);
    const path = `${d.owner}/${id}/${i}.${ext(type)}`;
    const up = await sb.storage.from("mj-envois").upload(path, b, { contentType: type });
    if (up.error) return json({ error: "stockage : " + up.error.message }, 500);
    out.push({ path, type });
  }
  const t = String(texte).slice(0, 8000).trim();
  if (!out.length && !t) return json({ error: "envoi vide" }, 400);
  const { error } = await sb.from("mj_envois").insert({ id, token, owner: d.owner, qui: d.qui, titre: String(titre).slice(0, 120).trim(), texte: t, fichiers: out });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
}

async function audio(body: any) {
  const { prompt, audio } = body;
  if (typeof prompt !== "string" || !prompt || prompt.length > 30000 || typeof audio?.data !== "string") return json({ error: "requête invalide" }, 400);
  if (audio.data.length > 22_000_000) return json({ error: "enregistrement trop long" }, 413);
  const key = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_API_kEY");
  if (!key) return json({ error: "clé GEMINI_API_KEY absente" }, 503);
  const base = String(audio.mime || "audio/mp4").split(";")[0];
  const mimes = [...new Set([base, base.replace(/^audio\//, "video/"), base.includes("mp4") ? "audio/aac" : "audio/ogg"])];
  let last = "";
  for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"]) {
    for (const mime of mimes) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data: audio.data } }, { text: prompt }] }] }),
      });
      const res = await r.json().catch(() => ({}));
      if (r.ok) {
        const c = res.candidates?.[0];
        const text = (c?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || "").join("");
        console.log(JSON.stringify({ model, mime, size: audio.data.length, text: text.length, fin: c?.finishReason }));
        if (text.trim()) return json({ text });
        last = `réponse vide (${c?.finishReason || "?"})`;
        break;
      }
      last = res?.error?.message || `erreur ${r.status}`;
      console.log(JSON.stringify({ model, mime, status: r.status, last }));
      if (r.status === 400 && /mime|format|unsupported/i.test(last)) continue; // essaie un autre type
      break;
    }
  }
  return json({ error: last }, 500);
}

/* ---------- 📲 Partager › Mijonote ---------- */
// La boîte de partage d'un compte = une ligne de mj_demandes (de = SHARE_DE). Le Raccourci iPhone y dépose le lien par un simple GET,
// et l'appli la vide à l'ouverture. La légende d'une publication (ou le texte d'une page de recette) est lue ici : le navigateur ne peut pas.
const SHARE_DE = "📲partage";
const txt = (t: string, status = 200) => new Response(t, { status, headers: { ...cors, "content-type": "text/plain; charset=utf-8" } });

async function partage(u: URL) {
  const tok = u.searchParams.get("partage") || "";
  if (!TOKEN.test(tok)) return txt("Lien Mijonote invalide : refais le raccourci depuis l'appli.", 400);
  const lien = (u.searchParams.get("lien") || "").slice(0, 4000).trim();
  if (!lien) return txt("Rien à envoyer à Mijonote.", 400);
  const sb = admin();
  const { data: d } = await sb.from("mj_demandes").select("token,owner").eq("token", tok).eq("de", SHARE_DE).maybeSingle();
  if (!d) return txt("Lien Mijonote inconnu : refais le raccourci depuis l'appli.", 404);
  const { count } = await sb.from("mj_envois").select("id", { count: "exact", head: true }).eq("token", tok);
  if ((count || 0) >= 30) return txt("Ta boîte Mijonote est pleine : ouvre l'appli pour ranger les recettes.", 429);
  const { error } = await sb.from("mj_envois").insert({ token: tok, owner: d.owner, qui: "Partager", titre: "", texte: lien, fichiers: [] });
  if (error) return txt("Mijonote n'a pas pu recevoir le lien : " + error.message, 500);
  return txt("Envoyé à Mijonote ✓ Ouvre l'appli : la recette s'ajoute toute seule.");
}

// Une redirection peut mener vers une adresse interne : chaque étape est revérifiée, pas seulement le lien donné (01/01/2027).
async function suivreSur(url: string, init: RequestInit): Promise<Response | null> {
  let u = safeUrl(url);
  for (let i = 0; u && i < 8; i++) {
    const r: Response = await fetch(u.href, { ...init, redirect: "manual" });
    const vers = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
    if (!vers) return r;
    await r.body?.cancel().catch(() => {});
    try { u = safeUrl(new URL(vers, u).href); } catch { return null; }
  }
  return null;
}
async function get(url: string, ua: string, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await suivreSur(url, { headers: { "user-agent": ua, "accept-language": "fr-FR,fr;q=0.9,en;q=0.8" }, signal: ctl.signal });
    if (!r?.ok) return "";
    const h = await r.text();
    return h.slice(0, 3_000_000);
  } catch { return ""; } finally { clearTimeout(t); }
}
const decode = (s: string) => s
  .replace(/&quot;/g, '"').replace(/&#039;|&#39;|&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d));
const meta = (html: string, prop: string) => {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i"))
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, "i"));
  return m ? decode(m[1]) : "";
};
const strip = (h: string) => decode(h
  .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)[\s\S]*?<\/\1>/gi, " ")
  .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n").replace(/<[^>]+>/g, " "))
  .replace(/[ \t ]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();

// Les sites de recettes décrivent souvent la recette en JSON-LD (schema.org/Recipe) : c'est la source la plus propre.
function ldRecipe(html: string) {
  const out: string[] = [];
  const isRecipe = (o: any) => [].concat(o?.["@type"] || []).some((t: any) => /recipe/i.test(String(t)));
  const steps = (x: any): string[] => typeof x === "string" ? [strip(decode(x))] : Array.isArray(x) ? x.flatMap(steps) : x?.itemListElement ? [x.name ? `— ${x.name}` : "", ...steps(x.itemListElement)].filter(Boolean) : x?.text ? [strip(decode(String(x.text)))] : [];
  const walk = (o: any) => {
    if (!o || typeof o !== "object" || out.length > 2) return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (isRecipe(o)) {
      out.push([
        o.name && `Titre : ${strip(String(o.name))}`, o.description && `Description : ${strip(String(o.description))}`,
        o.recipeYield && `Portions : ${[].concat(o.recipeYield).join(", ")}`,
        o.prepTime && `Préparation : ${o.prepTime}`, o.cookTime && `Cuisson : ${o.cookTime}`, o.totalTime && `Total : ${o.totalTime}`,
        `Ingrédients :\n${[].concat(o.recipeIngredient || o.ingredients || []).map((i: any) => "- " + strip(String(i))).join("\n")}`,
        `Étapes :\n${steps(o.recipeInstructions).join("\n")}`,
      ].filter(Boolean).join("\n"));
      return;
    }
    if (o["@graph"]) walk(o["@graph"]);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* JSON abîmé */ }
  }
  return out.join("\n\n");
}

// L'image de couverture d'une publication (souvent le plat terminé), renvoyée en data: (le navigateur ne peut pas la lire chez Instagram).
async function cover(src: string, ua: string) {
  const u = safeUrl(src);
  if (!u) return "";
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await suivreSur(u.href, { headers: { "user-agent": ua }, signal: ctl.signal });
    if (!r) return "";
    const type = (r.headers.get("content-type") || "").split(";")[0];
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return "";
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length < 2000 || b.length > 2_500_000) return "";
    let bin = "";
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(bin)}`;
  } catch { return ""; } finally { clearTimeout(t); }
}

function safeUrl(s: string) {
  try {
    const u = new URL(String(s).trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    const h = u.hostname.toLowerCase().replace(/\.+$/, "");
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^\[|^(\d+\.){3}\d+$/.test(h)) return null;
    return u;
  } catch { return null; }
}

// Légende d'une publication (Instagram, TikTok, Facebook…) ou texte d'une page de recette, pour que l'IA écrive la recette.
async function lireLien(lien: string): Promise<{ texte: string; image: string }> {
  const u = safeUrl(lien || "");
  if (!u) throw new Error("lien invalide");
  const link = u.href, bot = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
  const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
  const out: string[] = [];
  const ig = link.match(/instagram\.com\/(?:[^/]+\/)?(p|reel|reels|tv)\/([\w-]+)/i);
  const social = /(^|\.)(instagram\.com|instagr\.am|tiktok\.com|facebook\.com|fb\.watch|fb\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|pin\.it|threads\.net|x\.com|twitter\.com)$/i.test(u.hostname);
  if (/tiktok\.com/i.test(link)) {
    const t = await get(`https://www.tiktok.com/oembed?url=${encodeURIComponent(link)}`, "Mozilla/5.0");
    try { const o = JSON.parse(t); if (o.title) out.push(`Compte : ${o.author_name || ""}${o.author_unique_id ? ` (@${o.author_unique_id})` : ""}\n${o.title}`); } catch { /* rien */ }
  }
  if (/youtube\.com|youtu\.be/i.test(link)) {
    const t = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`, "Mozilla/5.0");
    try { const o = JSON.parse(t); if (o.title) out.push(`Chaîne : ${o.author_name || ""}\n${o.title}`); } catch { /* rien */ }
  }
  const pages: [string, string][] = ig
    ? [[`https://www.instagram.com/p/${ig[2]}/embed/captioned/`, ios], [`https://www.instagram.com/p/${ig[2]}/`, bot]]
    : social ? (out.length && !/youtube|youtu\.be/i.test(link) ? [] : [[link, bot]]) : [[link, ios], [link, bot]];
  const htmls = await Promise.all(pages.map(([p, ua]) => get(p, ua)));
  let imgUrl = "";
  for (const h of htmls) {
    if (!h) continue;
    if (!imgUrl) {
      const e = h.match(/class="EmbeddedMediaImage"[^>]*src="([^"]+)"/) || h.match(/<img[^>]+src="([^"]+)"[^>]*class="EmbeddedMediaImage"/);
      imgUrl = e ? decode(e[1]) : meta(h, "og:image") || meta(h, "twitter:image");
    }
    const c = h.match(/class="Caption"[^>]*>([\s\S]*?)<div class="CaptionComments/);
    if (c) out.push(strip(c[1]));
    const d = [meta(h, "og:title"), meta(h, "og:description"), meta(h, "description")].filter(Boolean).join("\n");
    if (d && !/log ?in|connexion|se connecter/i.test(d.slice(0, 40))) out.push(d);
    if (!social) {
      const ld = ldRecipe(h);
      if (ld) out.push(ld);
      else out.push(strip((h.match(/<(article|main)[\s\S]*<\/\1>/i) || h.match(/<body[\s\S]*<\/body>/i) || [h])[0]).slice(0, 12000));
      break; // une seule version de la page suffit
    }
  }
  const texte = [...new Set(out.map((x) => x.trim()).filter(Boolean))].join("\n\n").slice(0, 14000);
  const image = social ? await cover(imgUrl, ios) : "";
  console.log(JSON.stringify({ legende: u.hostname, n: texte.length, image: image.length }));
  return { texte, image };
}
async function legende(body: any) {
  if (!safeUrl(body?.lien || "")) return json({ error: "lien invalide" }, 400);
  return json(await lireLien(body.lien));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET" && new URL(req.url).searchParams.has("partage")) {
    try { return await partage(new URL(req.url)); } catch (e) { return txt("Mijonote n'a pas pu recevoir le lien : " + String((e as Error)?.message || e), 500); }
  }
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  try {
    const body = await req.json();
    if (body?.action === "demande") return TOKEN.test(String(body.token)) ? await demande(body.token) : json({ error: "lien inconnu" }, 404);
    if (body?.action === "envoi") {
      if (!(await quota(req, "mj_envoi", 40))) return json({ error: "trop d'envois aujourd'hui" }, 429);
      return await envoi(body);
    }
    if (body?.action === "importer") {
      if (!(await quota(req, "mj_importer_ip", 80))) return json({ error: "trop de partages aujourd'hui" }, 429);
      const r = await importer(admin(), lireLien, body, SHARE_DE);
      return json(r.body, r.status);
    }
    if (body?.action === "suivre") {
      if (!(await quota(req, "mj_suivre", 4000))) return json({ error: "trop de demandes aujourd'hui" }, 429);
      const r = await suivre(admin(), body);
      return json(r.body, r.status);
    }
    if (body?.action === "decider") {
      if (!(await quota(req, "mj_suivre", 4000))) return json({ error: "trop de demandes aujourd'hui" }, 429);
      const r = await decider(admin(), body);
      return json(r.body, r.status);
    }
    if (body?.action === "essai") {
      if (!(await quota(req, "mj_essai", 250))) return json({ error: "trop de demandes aujourd'hui" }, 429);
      const r = await essai(lireLien, body);
      return json(r.body, r.status);
    }
    if (body?.action === "legende") {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const { data } = jwt ? await admin().auth.getUser(jwt) : { data: null };
      if (!data?.user) return json({ error: "connecte-toi à Mijonote" }, 401);
      if (!(await quota(req, "mj_legende", 100))) return json({ error: "trop de demandes aujourd'hui" }, 429);
      return await legende(body);
    }
    // Fenêtre « Partager › Mijonote » de l'iPhone (24/12/2026) : l'extension affiche la vraie page de l'appli, avec sa propre
    // session. L'appli connectée la demande ici (une 2e session du même compte, jamais la sienne : si l'extension faisait
    // tourner le jeton de l'appli, Supabase déconnecterait l'appli). Lien magique fabriqué sans e-mail envoyé ; l'appli
    // l'échange aussitôt contre une session (verifyOtp) et la range dans le trousseau partagé avec l'extension.
    if (body?.action === "session") {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const sb = admin();
      const { data } = jwt ? await sb.auth.getUser(jwt) : { data: null };
      const email = data?.user?.email;
      if (!data?.user) return json({ error: "connecte-toi à Mijonote" }, 401);
      if (!email) return json({ error: "compte sans adresse e-mail" }, 400);
      if (!(await quota(req, "mj_session", 30))) return json({ error: "trop de demandes aujourd'hui" }, 429);
      const { data: l, error } = await sb.auth.admin.generateLink({ type: "magiclink", email });
      const h = l?.properties?.hashed_token;
      if (error || !h || l?.user?.id !== data.user.id) return json({ error: "session impossible" }, 500);
      return json({ token_hash: h });
    }
    if (body?.action === "audio") {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const { data } = jwt ? await admin().auth.getUser(jwt) : { data: null };
      if (!data?.user) return json({ error: "connecte-toi à Mijonote" }, 401);
      // appel payant : un plafond par compte, puis un pour tous les comptes (01/01/2027)
      if (!(await quotaDe("u:" + data.user.id, "mj_audio", 30)) || !(await quotaDe("*", "mj_audio_total", 200))) return json({ error: "trop d'enregistrements aujourd'hui" }, 429);
      return await audio(body);
    }
    return json({ error: "action inconnue" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
