// « Continuer avec Apple » : couper le lien avec Apple quand quelqu'un supprime son compte (règle Apple 5.1.1(v)).
// Fonction Supabase (verify_jwt désactivé : elle vérifie elle-même la connexion).
// Juste avant la suppression, l'appli iPhone redemande un « code d'autorisation » à Apple (une touche) et l'envoie ici.
// La fonction l'échange contre un jeton auprès d'Apple, puis demande à Apple de révoquer ce jeton.
// Secrets à poser dans le projet Supabase (Edge Functions › Secrets) :
//   APPLE_SIWA_KEY = contenu du fichier .p8 de la clé « Sign in with Apple » de l'appli (collé par Tullio, jamais lu par Claude)
// (APPLE_SIWA_KEY_ID et APPLE_CLIENT_ID sont facultatifs : par défaut, valeurs de CLES et APPLIS ci-dessous.)
// Sans clé, la fonction répond { ok: false } et la suppression du compte continue quand même.
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

const EQUIPE = "P5NW5SQ9Q9"; // Team ID Apple Developer d'OFFICINA DISEGNI
const APPLIS: Record<string, string> = {
  vvxkkqcmjrwytagbxdfg: "fr.officinadisegni.mijonote",
  lgccirvrgrghlczdabch: "fr.officinadisegni.goodfood",
  plfxbkyxgjeovxlahasg: "fr.officinadisegni.jobolino",
};
// Identifiant de la clé « Sign in with Apple » de chaque appli (pas secret ; la clé elle-même est dans APPLE_SIWA_KEY).
const CLES: Record<string, string> = {
  vvxkkqcmjrwytagbxdfg: "YJ32343G9T", // Mijonote Connexion Apple
  lgccirvrgrghlczdabch: "CKPGDSHPA5", // Cozy Spots Connexion Apple
  plfxbkyxgjeovxlahasg: "894SSB98RV", // Jobolino Connexion Apple
};
const BASE = Deno.env.get("SUPABASE_URL") ?? "";
const REF = (BASE.match(/^https:\/\/([a-z0-9]+)\./) ?? [])[1] ?? "";
const CLIENT = Deno.env.get("APPLE_CLIENT_ID") || APPLIS[REF] || "";
const KID = Deno.env.get("APPLE_SIWA_KEY_ID") || CLES[REF] || "";
const ORIGINS = [/^capacitor:\/\/localhost$/, /^https?:\/\/localhost(:\d+)?$/, /^https:\/\/tulliodisegni-art\.github\.io$/];

const headers = (origin: string) => ({
  "access-control-allow-origin": ORIGINS.some((o) => o.test(origin)) ? origin : "capacitor://localhost",
  "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
  "content-type": "application/json",
});

// Partie lisible d'un jeton JWT (sans vérifier la signature : il vient directement d'Apple, en HTTPS).
function charge(jwt: string): Record<string, unknown> {
  try {
    const p = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p + "===".slice((p.length + 3) % 4)));
  } catch { return {}; }
}

async function secretClient(): Promise<string> {
  const brut = (Deno.env.get("APPLE_SIWA_KEY") ?? "").replace(/\\n/g, "\n").trim();
  const pem = brut.includes("BEGIN") ? brut : `-----BEGIN PRIVATE KEY-----\n${brut}\n-----END PRIVATE KEY-----`;
  const cle = await importPKCS8(pem, "ES256");
  return await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: KID })
    .setIssuer(EQUIPE).setIssuedAt().setExpirationTime("10m")
    .setAudience("https://appleid.apple.com").setSubject(CLIENT)
    .sign(cle);
}

const formulaire = (url: string, champs: Record<string, string>) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(champs) });

Deno.serve(async (req) => {
  const h = headers(req.headers.get("origin") ?? "");
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method !== "POST") return out({ error: "méthode" }, 405);

  // 1. La personne doit être connectée à ce projet (jeton de session de l'appli).
  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const ru = auth ? await fetch(`${BASE}/auth/v1/user`, { headers: { apikey, authorization: auth } }) : null;
  const user = ru && ru.ok ? await ru.json() : null;
  if (!user?.id) return out({ error: "connexion" }, 401);

  let code = "";
  try { code = String((await req.json())?.code ?? "").trim(); } catch { /* vide */ }
  if (!code) return out({ ok: false, raison: "code" });
  if (!CLIENT || !KID || !Deno.env.get("APPLE_SIWA_KEY")) return out({ ok: false, raison: "cle-absente" });

  try {
    const secret = await secretClient();
    // 2. Échanger le code contre un jeton Apple.
    const r1 = await formulaire("https://appleid.apple.com/auth/token", { client_id: CLIENT, client_secret: secret, code, grant_type: "authorization_code" });
    const j1 = await r1.json().catch(() => ({}));
    if (!r1.ok) return out({ ok: false, raison: "echange", apple: j1?.error ?? r1.status });
    // 3. Le jeton doit appartenir au même identifiant Apple que le compte connecté.
    const sub = String(charge(String(j1.id_token ?? "")).sub ?? "");
    const apple = (user.identities ?? []).filter((i: { provider?: string }) => i.provider === "apple")
      .map((i: { id?: string; identity_data?: { sub?: string } }) => String(i.identity_data?.sub ?? i.id ?? ""));
    if (apple.length && sub && !apple.includes(sub)) return out({ ok: false, raison: "autre-identifiant" }, 403);
    // 4. Révoquer.
    const jeton = j1.refresh_token || j1.access_token;
    const type = j1.refresh_token ? "refresh_token" : "access_token";
    const r2 = await formulaire("https://appleid.apple.com/auth/revoke", { client_id: CLIENT, client_secret: secret, token: jeton, token_type_hint: type });
    return out({ ok: r2.ok });
  } catch (e) {
    return out({ ok: false, raison: "erreur", detail: String((e as Error)?.message ?? e).slice(0, 200) });
  }
});
