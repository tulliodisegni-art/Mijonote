/* Mijonote+ (17/12/2026) : 5 lectures IA par mois gratuites, la première semaine illimitée, Mijonote+ illimité.
   Le compteur est tenu par Supabase (fonction mj_lecture, voir supabase/mijonote-plus.sql) : tant que le payant
   n'est pas activé là-bas, tout le monde reste illimité et cet écran n'apparaît jamais.
   Dans l'appli iPhone / Android : aucune limite tant que l'achat intégré n'existe pas (IAP = false), car Apple et Google
   refusent qu'on bloque une fonction sans pouvoir l'acheter dans l'appli.
   En cas de souci réseau, on laisse lire (mieux vaut une lecture offerte qu'une personne bloquée). */
(function () {
  const IAP = false;               // passer à true avec la version 1.1 (achats intégrés)
  const LIEN_PAIEMENT = "";        // lien de paiement Stripe du site, posé quand le compte Stripe est validé
  const PRIX = "2,99 € par mois ou 24,99 € par an";
  const natif = () => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; } };
  const proprio = () => { try { return JSON.parse(localStorage.getItem("mj_owner") || "false") === true; } catch (e) { return false; } };
  const compte = () => (window.Account && window.Account.user && window.Account.sb) ? window.Account : null;

  async function etat(compter) {
    const A = compte();
    if (!A) return null;
    try {
      const { data, error } = await A.sb.rpc("mj_lecture", { p_compter: !!compter });
      return error ? null : data;
    } catch (e) { return null; }
  }

  function moisSuivant() {
    const d = new Date(); d.setMonth(d.getMonth() + 1, 1);
    return "1er " + d.toLocaleDateString("fr-FR", { month: "long" });
  }

  function ecran(e, quoi) {
    if (document.getElementById("mjplus")) return;
    const achat = natif() ? IAP : !!LIEN_PAIEMENT;
    const d = document.createElement("div");
    d.id = "mjplus";
    d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", "mjplusT");
    d.innerHTML = `<style>
#mjplus{position:fixed;inset:0;z-index:9999;background:rgba(60,40,30,.35);display:flex;align-items:flex-end;justify-content:center;font-family:inherit}
#mjplus .b{background:#fff8ef;color:#3b2a22;width:100%;max-width:460px;border-radius:18px 18px 0 0;padding:1.5rem 1.4rem calc(1.4rem + env(safe-area-inset-bottom,0px));box-shadow:0 -8px 30px rgba(0,0,0,.12)}
@media(min-width:600px){#mjplus{align-items:center}#mjplus .b{border-radius:18px}}
#mjplus h2{margin:0 0 .4rem;font-size:1.375rem}
#mjplus p{margin:.3rem 0 .8rem;line-height:1.45}
#mjplus ul{margin:.2rem 0 1rem;padding-left:1.2rem;line-height:1.6}
#mjplus .prix{font-weight:600;color:#c4492f}
#mjplus button{display:block;width:100%;border:0;border-radius:12px;padding:.85rem;font:inherit;font-weight:600;margin-top:.5rem;cursor:pointer}
#mjplus .go{background:#c4492f;color:#fff}#mjplus .go[disabled]{opacity:.55;cursor:default}
#mjplus .no{background:transparent;color:#3b2a22}
#mjplus .garde{font-size:.875rem;opacity:.8}
</style><div class="b">
${quoi ? `<h2 id="mjplusT">${quoi === "livre" ? "Le livre fait partie de Mijonote+" : "Les idées font partie de Mijonote+"}</h2>
<p>Tout ce qui est dans ton carnet reste à toi. Avec Mijonote+, tu débloques aussi les lectures sans limite.</p>` : `<h2 id="mjplusT">Tes ${e && e.par_mois || 5} lectures du mois sont utilisées</h2>
<p>Elles reviennent le ${moisSuivant()}. Tout ce qui est déjà dans ton carnet reste à toi, et tu peux toujours ajouter une recette à la main.</p>`}
<p><b>Mijonote+</b> : <span class="prix">${PRIX}</span></p>
<ul><li>Lis toutes tes recettes en photo, PDF, lien ou vidéo, sans compter</li><li>Les idées de Mijonote</li><li>Ton livre de famille à offrir, en PDF ou imprimé</li></ul>
<p class="garde">Si tu arrêtes Mijonote+, tu gardes tout : tes recettes, tes photos et tes livres restent dans ton carnet. Tu reviens seulement à ${e && e.par_mois || 5} lectures par mois.</p>
<button class="go" ${achat ? "" : "disabled"}>${achat ? "Passer à Mijonote+" : "Mijonote+ arrive très bientôt"}</button>
<button class="no">Plus tard</button></div>`;
    const fermer = () => d.remove();
    d.querySelector(".no").onclick = fermer;
    d.addEventListener("click", (ev) => { if (ev.target === d) fermer(); });
    const go = d.querySelector(".go");
    if (achat) go.onclick = () => {
      try { window.mesure && window.mesure("plus_ouvert"); } catch (x) {}
      if (natif()) return; // version 1.1 : achat intégré ici
      const A = compte(), u = new URL(LIEN_PAIEMENT);
      if (A) { u.searchParams.set("client_reference_id", A.user.id); if (A.user.email) u.searchParams.set("prefilled_email", A.user.email); }
      window.open(u.toString(), "_blank", "noopener");
    };
    document.body.appendChild(d);
    go.focus();
  }

  // À appeler au début de chaque lecture : true = on peut lire (et la lecture est comptée), false = écran Mijonote+.
  async function lecture() {
    if (proprio() || (natif() && !IAP)) return true;
    const e = await etat(true);
    if (!e || e.ok !== false) return true;
    try { window.mesure && window.mesure("limite_atteinte"); } catch (x) {}
    ecran(e);
    return false;
  }

  // Idées et livre : réservés à Mijonote+ (et à la semaine d'essai). quoi = "idees" | "livre".
  async function plus(quoi) {
    if (proprio() || (natif() && !IAP)) return true;
    const e = await etat(false);
    if (!e || ["illimite", "plus", "essai"].includes(e.formule)) return true;
    try { window.mesure && window.mesure("limite_atteinte", { quoi }); } catch (x) {}
    ecran(e, quoi);
    return false;
  }

  // Semaine d'essai : le dire clairement, une fois au début puis un rappel court par jour avec les jours restants.
  // Visible seulement quand la limite existe vraiment (le serveur répond « essai » seulement si le payant est actif,
  // et rien dans l'appli des stores tant que l'achat intégré n'existe pas). Honnête : pas de compte à rebours ni d'alerte.
  function joursRestants(fin) {
    const ms = new Date(fin) - Date.now();
    return ms > 0 ? Math.max(1, Math.ceil(ms / 864e5)) : 0;
  }
  function bandeau(e) {
    if (!e || e.formule !== "essai" || !e.fin_essai || document.getElementById("mjessai")) return;
    const j = joursRestants(e.fin_essai);
    if (!j) return;
    const jour = new Date().toISOString().slice(0, 10);
    let vu = null;
    try { vu = JSON.parse(localStorage.getItem("mj_essai_vu") || "null"); } catch (x) {}
    if (vu && vu.jour === jour) return;
    const premier = !vu;
    const en = /^en/i.test(document.documentElement.lang || "");
    try { localStorage.setItem("mj_essai_vu", JSON.stringify({ jour })); } catch (x) {}
    const d = document.createElement("div");
    d.id = "mjessai";
    d.setAttribute("role", "status");
    d.innerHTML = `<style>
#mjessai{position:fixed;left:12px;right:12px;bottom:calc(118px + env(safe-area-inset-bottom,0px));z-index:9000;max-width:460px;margin:0 auto;background:#fff8ef;color:#3b2a22;border-radius:14px;padding:.8rem 2.6rem .8rem 1rem;box-shadow:0 6px 24px rgba(0,0,0,.18);font-family:inherit;font-size:.9375rem;line-height:1.4}
#mjessai b{color:#c4492f}
#mjessai button{position:absolute;top:.35rem;right:.35rem;width:2.2rem;height:2.2rem;border:0;background:transparent;color:#3b2a22;font-size:1.25rem;cursor:pointer;border-radius:50%}
</style>${en
      ? (premier
        ? `<b>Make the most of it:</b> unlimited readings for ${j} day${j > 1 ? "s" : ""} to fill your cookbook. Then 5 a month, or unlimited with Mijonote+.`
        : `<b>${j} day${j > 1 ? "s" : ""}</b> of unlimited readings left. Then 5 a month, or unlimited with Mijonote+.`)
      : (premier
        ? `<b>Profites-en :</b> lectures illimitées pendant ${j} jour${j > 1 ? "s" : ""} pour remplir ton carnet. Ensuite, 5 par mois, ou illimité avec Mijonote+.`
        : `Encore <b>${j} jour${j > 1 ? "s" : ""}</b> de lectures illimitées. Ensuite, 5 par mois, ou illimité avec Mijonote+.`)}
<button type="button" aria-label="${en ? "Close" : "Fermer"}">×</button>`;
    const fermer = () => d.remove();
    d.querySelector("button").onclick = fermer;
    document.body.appendChild(d);
    setTimeout(fermer, premier ? 15000 : 8000);
  }
  async function essai() {
    if (proprio() || (natif() && !IAP)) return;
    bandeau(await etat(false));
  }
  // à l'ouverture (une fois connecté) et au retour dans l'appli
  let tentatives = 0;
  const attendre = () => { if (compte()) essai(); else if (++tentatives < 20) setTimeout(attendre, 1500); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attendre); else attendre();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && compte()) essai(); });

  window.MJ = window.MJ || {};
  window.MJ.formule = { lecture, plus, etat: () => etat(false), ecran, essai };
})();
