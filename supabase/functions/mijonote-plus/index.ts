// Mijonote+ : l'abonnement pris dans l'appli (Apple / Google) est relu chez RevenueCat, puis noté dans la base (mj_plus).
// L'appli appelle cette adresse après un achat, une restauration, et une fois par jour quand elle est ouverte.
// On n'écoute jamais ce que l'appli déclare : le compte vient de sa session, l'abonnement vient de RevenueCat.
// Pas de webhook ni de secret à poser : la clé PUBLIQUE RevenueCat (mj_reglages) suffit pour lire un abonné.
// Tant que Mijonote+ est éteint pour ce compte, RevenueCat n'est pas appelé.
import { createClient } from "npm:@supabase/supabase-js@2";

const DROIT = "mijonoteplus";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

// Fin du droit chez RevenueCat, ou null s'il n'y en a pas. Lève une erreur si la réponse n'est pas lisible.
export function lire(o: any): { fin: string | null; source: string } {
  const s = o?.subscriber;
  if (!s || typeof s !== "object" || !s.entitlements) throw new Error("réponse RevenueCat illisible");
  const d = s.entitlements[DROIT];
  if (!d) return { fin: null, source: "apple" };
  const achat = s.subscriptions?.[d.product_identifier] || {};
  const source = achat.store === "play_store" ? "google" : "apple";
  // délai de grâce (carte refusée, le store réessaie) : le droit reste ouvert jusqu'à sa fin
  const dates = [d.expires_date, d.grace_period_expires_date].filter(Boolean).map((x: string) => Date.parse(x)).filter(Number.isFinite);
  return { fin: dates.length ? new Date(Math.max(...dates)).toISOString() : null, source };
}

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data } = jwt ? await sb.auth.getUser(jwt) : { data: null };
    const uid = data?.user?.id;
    if (!uid) return json({ error: "connecte-toi à Mijonote" }, 401);
    const { data: actif } = await sb.rpc("mj_payant_pour", { p_uid: uid });
    if (actif !== true) return json({ ok: true, formule: "illimite" });
    const { data: libre } = await sb.rpc("fn_quota_hit", { p_ip: `u:${uid}`, p_fn: "mj_plus", p_max: 60 });
    if (libre === false) return json({ error: "trop de demandes aujourd'hui" }, 429);
    const { data: r } = await sb.from("mj_reglages").select("rc_ios,rc_android").eq("id", 1).maybeSingle();
    const cle = r?.rc_ios || r?.rc_android; // les deux applis sont dans le même projet RevenueCat : mêmes abonnés
    if (!cle) return json({ error: "abonnement pas encore branché" }, 503);
    const rep = await fetch(`https://api.revenuecat.com/v1/subscribers/${uid}`, {
      headers: { authorization: `Bearer ${cle}`, "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    if (!rep.ok) { console.log(JSON.stringify({ revenuecat: rep.status })); return json({ error: "abonnement illisible pour le moment" }, 502); }
    const { fin, source } = lire(await rep.json());
    const { error } = await sb.rpc("mj_plus_noter", { p_uid: uid, p_jusqu_au: fin, p_source: source });
    if (error) throw new Error(error.message);
    const actuel = !!fin && Date.parse(fin) > Date.now();
    console.log(JSON.stringify({ mijonoteplus: actuel, source: fin ? source : null }));
    return json({ ok: true, plus: actuel, jusqu_au: fin });
  } catch (e) {
    console.log(JSON.stringify({ erreur: String((e as Error)?.message || e).slice(0, 160) }));
    return json({ error: "abonnement illisible pour le moment" }, 500);
  }
});
