/* Mijonote+ (17/12/2026) : 5 lectures IA par mois gratuites, la première semaine illimitée, Mijonote+ illimité.
   Le compteur est tenu par Supabase (fonction mj_lecture, voir supabase/mijonote-plus.sql) : tant que le payant
   n'est pas activé là-bas, tout le monde reste illimité et cet écran n'apparaît jamais.
   Dans l'appli iPhone / Android : achat intégré par RevenueCat. L'interrupteur et les clés PUBLIQUES RevenueCat sont dans la base
   (mj_reglages) : mj_lecture ne les donne que si Mijonote+ est ouvert pour ce compte. Ouvrir ou refermer ne demande donc pas de
   nouvelle version. Sans clé pour la plateforme : aucune limite et Mijonote+ invisible, car Apple et Google refusent qu'on bloque
   une fonction sans pouvoir l'acheter dans l'appli. L'achat est relu côté serveur (fonction « mijonote-plus »).
   En cas de souci réseau, on laisse lire (mieux vaut une lecture offerte qu'une personne bloquée). */
(function () {
  let RC = { ios: "", android: "" };    // clés publiques RevenueCat, données par le serveur (noterCles)
  const DROIT = "mijonoteplus";         // droit (entitlement) RevenueCat
  const PRODUITS = { mois: "mijonoteplus_mensuel", an: "mijonoteplus_annuel" };
  const LIEN_PAIEMENT = "";        // lien de paiement Stripe du site ; vide : Mijonote+ se prend dans l'appli
  const PRIX = "2,99 € par mois ou 24,99 € par an";
  const natif = () => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; } };
  const cle = () => { try { return natif() ? RC[window.Capacitor.getPlatform()] || "" : ""; } catch (e) { return ""; } };
  const iap = () => !!cle();            // vrai seulement dans l'appli iPhone / Android, quand Mijonote+ est ouvert
  function noterCles(e) {
    const c = (e && e.formule !== "illimite" && e.cles) || {};
    RC = { ios: String(c.ios || ""), android: String(c.android || "") };
  }
  const proprio = () => { try { return JSON.parse(localStorage.getItem("mj_owner") || "false") === true; } catch (e) { return false; } };
  const compte = () => (window.Account && window.Account.user && window.Account.sb) ? window.Account : null;

  // Un essai par téléphone (appareil.js + supabase/essai-par-appareil.sql) : le serveur ne donne la semaine
  // d'essai qu'à un compte relié à un téléphone, et la compte depuis la première fois que ce téléphone a servi.
  let appareilLie = null;               // compte déjà relié pendant cette ouverture
  async function lierAppareil(A) {
    if (appareilLie === A.user.id || !window.Appareil) return;
    const e = await window.Appareil.empreinte();
    if (!e) return;
    const { error } = await A.sb.rpc("mj_appareil", { p_empreinte: e });
    if (!error) appareilLie = A.user.id;
  }

  let dernier = null;                   // dernière réponse du serveur, pour la ligne « Mijonote+ » de Mon compte
  async function etat(compter) {
    const A = compte();
    if (!A) return null;
    try {
      // réseau lent : au bout de 6 s, on laisse lire plutôt que de faire attendre
      const { data, error } = await Promise.race([
        lierAppareil(A).then(() => A.sb.rpc("mj_lecture", { p_compter: !!compter })),
        new Promise((ok) => setTimeout(() => ok({ error: "délai" }), 6000)),
      ]);
      if (error || !data) return null;
      noterCles(data);
      dernier = data;
      return data;
    } catch (e) { return null; }
  }

  // Le serveur relit l'abonnement chez RevenueCat (après un achat, une restauration, et une fois par jour).
  async function synchro() {
    const A = compte();
    if (!A) return false;
    try {
      // jamais plus de 8 s : un abonné ne reste pas bloqué si la fonction ne répond pas
      const { data, error } = await Promise.race([
        A.sb.functions.invoke("mijonote-plus", { body: {} }),
        new Promise((ok) => setTimeout(() => ok({ error: "délai" }), 8000)),
      ]);
      if (error || !data || !data.ok) return false;
      try { localStorage.setItem("mj_plus_vu", JSON.stringify({ uid: A.user.id, le: Date.now() })); } catch (e) {}
      return data.plus === true;
    } catch (e) { return false; }
  }
  const aRelire = () => {
    try { const v = JSON.parse(localStorage.getItem("mj_plus_vu") || "null"), A = compte(); return !v || !A || v.uid !== A.user.id || Date.now() - v.le > 864e5; } catch (e) { return true; }
  };

  /* ---------- achat intégré (RevenueCat) : rien n'est appelé si iap() est faux ---------- */
  // Le module Capacitor n'est jamais renvoyé par une fonction async : il serait pris pour une promesse (« then »).
  let module_ = null;
  const achats = () => {
    const C = window.Capacitor;
    return module_ || (module_ = (C.Plugins && C.Plugins.Purchases) || (C.registerPlugin ? C.registerPlugin("Purchases") : null));
  };
  let demarrage = null, uidRC = null;   // uidRC : compte Supabase déjà donné à RevenueCat
  // Dernier état connu, gardé sur le téléphone (hors ligne) ; il ne vaut que pour le compte qui l'a obtenu.
  const noter = (info) => {
    if (!info || !info.entitlements) return false;
    if (window.Retractation) window.Retractation.noter(info);   // date d'achat, pour « Renoncer au contrat ici »
    const actif = !!(info.entitlements.active && info.entitlements.active[DROIT]);
    try { localStorage.setItem("mj_plus_store", JSON.stringify({ actif, uid: uidRC })); } catch (e) {}
    return actif;
  };
  const connu = () => {
    try {
      const v = JSON.parse(localStorage.getItem("mj_plus_store") || "null"), A = compte();
      return !!(v && v.actif && (!A || !v.uid || v.uid === A.user.id));
    } catch (e) { return false; }
  };
  // Configure RevenueCat une seule fois, puis suit le compte connecté. Lève une erreur si c'est impossible.
  async function pret() {
    if (!demarrage) demarrage = (async () => {
      const A = compte(), uid = A ? A.user.id : null;
      await achats().configure(uid ? { apiKey: cle(), appUserID: uid } : { apiKey: cle() });
      uidRC = uid;
      try { Promise.resolve(achats().addCustomerInfoUpdateListener((info) => noter(info))).catch(() => {}); } catch (e) {}
    })().catch((e) => { demarrage = null; throw e; });
    await demarrage;
    const A = compte();
    if (A && uidRC !== A.user.id) {
      const uid = A.user.id, r = await achats().logIn({ appUserID: uid });
      uidRC = uid;
      noter(r && r.customerInfo);
    }
  }
  async function rafraichir() {
    try { await pret(); noter((await achats().getCustomerInfo()).customerInfo); } catch (e) {}
  }
  // Droit actif ? Un abonnement déjà connu répond tout de suite (mise à jour en arrière-plan) ; sinon on demande, 4 s au plus.
  async function abonne() {
    if (!iap()) return false;
    if (connu()) { rafraichir(); return true; }
    await Promise.race([rafraichir(), new Promise((ok) => setTimeout(ok, 4000))]);
    return connu();
  }
  // Les deux formules de l'offre « default ». Sur Google Play l'identifiant est « produit:formule_de_base ».
  async function offres() {
    await pret();
    const o = await achats().getOfferings();
    const off = (o && o.all && o.all.default) || (o && o.current);
    const liste = (off && off.availablePackages) || [];
    const trouve = (id) => liste.find((p) => p && p.product && String(p.product.identifier).split(":")[0] === id) || null;
    return { mois: trouve(PRODUITS.mois), an: trouve(PRODUITS.an) };
  }

  function message(texte) {
    const d = document.createElement("div");
    d.setAttribute("role", "status");
    d.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(118px + env(safe-area-inset-bottom,0px));z-index:10000;max-width:460px;margin:0 auto;background:#3b2a22;color:#fff8ef;border-radius:14px;padding:.8rem 1rem;text-align:center;font-family:inherit";
    d.textContent = texte;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 5000);
  }

  // Boutons de l'écran #mjplus dans l'appli : acheter (mois / an) et restaurer (exigé par Apple).
  function brancherAchats(d, fermer) {
    const boutons = [...d.querySelectorAll("[data-f], .rest")], msg = d.querySelector(".msg");
    let occupe = false, packs = null;
    const dire = (t) => { msg.textContent = t; };
    const occuper = (oui) => { occupe = oui; boutons.forEach((b) => { b.disabled = oui; }); };
    const reussi = (t) => { fermer(); message(t); };
    // prix donnés par le store (devise et montant du pays) ; sinon le texte PRIX reste affiché
    const charger = async () => {
      packs = await offres();
      const prix = (f) => packs[f] && packs[f].product.priceString;
      if (prix("mois")) d.querySelector('[data-f="mois"]').textContent = "Par mois : " + prix("mois");
      if (prix("an")) d.querySelector('[data-f="an"]').textContent = "Par an : " + prix("an");
      if (prix("mois") && prix("an")) d.querySelector(".prix").textContent = prix("mois") + " par mois ou " + prix("an") + " par an";
    };
    charger().catch(() => {});
    d.querySelectorAll("[data-f]").forEach((b) => b.onclick = async () => {
      if (occupe) return;
      occuper(true); dire("Un instant…");
      try { window.mesure && window.mesure("plus_ouvert"); } catch (x) {}
      try {
        if (!packs || !packs[b.dataset.f]) await charger();
        else await pret();   // le compte a pu changer depuis l'ouverture de l'écran
        const aPackage = packs[b.dataset.f];
        if (!aPackage) throw new Error("offre absente");
        const r = await achats().purchasePackage({ aPackage });
        if (noter(r && r.customerInfo)) { await synchro(); return reussi("Merci ! Mijonote+ est activé."); }
        dire("Achat enregistré, mais Mijonote+ n'est pas encore activé. Touche « Restaurer mes achats » dans un instant.");
      } catch (e) {
        const code = String((e && e.code) || "");
        if (code === "1" || (e && (e.userCancelled || (e.data && e.data.userCancelled)))) dire("");   // annulé par la personne
        else if (code === "20") dire("Paiement en attente : Mijonote+ s'activera dès qu'il sera validé.");
        else dire("L'achat n'a pas pu se faire. Réessaie dans un moment.");
      }
      occuper(false);
    });
    d.querySelector(".rest").onclick = async () => {
      if (occupe) return;
      occuper(true); dire("Un instant…");
      try {
        await pret();
        if (noter((await achats().restorePurchases()).customerInfo)) { await synchro(); return reussi("Mijonote+ est de retour."); }
        dire("Aucun abonnement Mijonote+ trouvé sur ce compte du store.");
      } catch (e) { dire("Impossible de restaurer pour le moment. Réessaie dans un moment."); }
      occuper(false);
    };
  }

  function moisSuivant() {
    const d = new Date(); d.setMonth(d.getMonth() + 1, 1);
    return "1er " + d.toLocaleDateString("fr-FR", { month: "long" });
  }

  function ecran(e, quoi) {
    if (document.getElementById("mjplus")) return;
    // fenêtre « Partager › Mijonote » de l'iPhone : jamais de lien de paiement du site (refusé par Apple)
    const achat = natif() ? iap() : (!!LIEN_PAIEMENT && !window.MJ_FENETRE);
    const store = natif() && iap();
    const plein = !!e && e.formule !== "gratuit";   // Mijonote+ ou semaine d'essai : le garde-fou de 300 lectures est atteint
    const d = document.createElement("div");
    d.id = "mjplus";
    d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", "mjplusT");
    if (plein && !quoi) return message(`Tu as atteint le maximum de lectures de ce mois-ci. Elles reviennent le ${moisSuivant()}.`);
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
#mjplus .no,#mjplus .rest{background:transparent;color:#3b2a22}
#mjplus .rest{text-decoration:underline}
#mjplus .msg{margin:.5rem 0 0;font-size:.875rem;text-align:center}
#mjplus .msg:empty{display:none}
#mjplus .legal{font-size:.75rem;opacity:.8;text-align:center;margin:.6rem 0 0}
#mjplus .legal a{color:inherit}
#mjplus .b{max-height:100%;overflow-y:auto;box-sizing:border-box}
#mjplus .garde{font-size:.875rem;opacity:.8}
</style><div class="b">
${quoi === "compte" ? `<h2 id="mjplusT">Mijonote+</h2>
<p>Tout ce qui est dans ton carnet reste à toi. Avec Mijonote+, tu lis tes recettes sans compter (300 par mois au plus).</p>` : quoi ? `<h2 id="mjplusT">${quoi === "livre" ? "Le livre fait partie de Mijonote+" : "Les idées font partie de Mijonote+"}</h2>
<p>Tout ce qui est dans ton carnet reste à toi. Avec Mijonote+, tu débloques aussi les lectures par l'IA sans compter (300 par mois au plus).</p>` : `<h2 id="mjplusT">Tes ${e && e.par_mois || 5} lectures du mois sont utilisées</h2>
<p>Elles reviennent le ${moisSuivant()}. Tout ce qui est déjà dans ton carnet reste à toi, et tu peux toujours ajouter une recette à la main.</p>`}
<p><b>Mijonote+</b> : <span class="prix">${PRIX}</span></p>
<ul><li>Lis tes recettes en photo, PDF, lien ou vidéo : lectures par l'IA sans compter (300 par mois au plus)</li><li>Les idées de Mijonote</li><li>Ton livre de famille à offrir, en PDF ou imprimé</li></ul>
<p class="garde">Si tu arrêtes Mijonote+, tu gardes tout : tes recettes, tes photos et tes livres restent dans ton carnet. Tu reviens seulement à ${e && e.par_mois || 5} lectures par mois.</p>
${store ? `<button class="go" data-f="mois">S'abonner au mois</button>
<button class="go" data-f="an">S'abonner à l'année</button>
<p class="msg" role="status"></p>
<button class="rest">Restaurer mes achats</button>` : `<button class="go" ${achat ? "" : "disabled"}>${achat ? "Passer à Mijonote+" : "Mijonote+ se prend dans l'appli iPhone ou Android"}</button>`}
<button class="no">Plus tard</button>${store ? `
<p class="legal">Abonnement renouvelé automatiquement, à arrêter quand tu veux dans les réglages de ton store.<br><a href="conditions.html">Conditions</a> · <a href="confidentialite.html">Confidentialité</a></p>` : ""}</div>`;
    // Échap, et le « retour » d'Android (native.js envoie Échap) : ferme l'écran
    const echap = (ev) => { if (ev.key === "Escape") fermer(); };
    const fermer = () => { document.removeEventListener("keydown", echap); d.remove(); };
    document.addEventListener("keydown", echap);
    d.querySelector(".no").onclick = fermer;
    d.addEventListener("click", (ev) => { if (ev.target === d) fermer(); });
    const go = d.querySelector(".go");
    if (achat && !store) go.onclick = () => {
      try { window.mesure && window.mesure("plus_ouvert"); } catch (x) {}
      const A = compte(), u = new URL(LIEN_PAIEMENT);
      if (A) { u.searchParams.set("client_reference_id", A.user.id); if (A.user.email) u.searchParams.set("prefilled_email", A.user.email); }
      window.open(u.toString(), "_blank", "noopener");
    };
    document.body.appendChild(d);
    if (store) brancherAchats(d, fermer);
    go.focus();
  }

  // À appeler au début de chaque lecture : true = on peut lire (et la lecture est comptée), false = écran Mijonote+.
  // Le serveur décide. Appli sans achat possible (Mijonote+ éteint, ou clé absente) : jamais de blocage.
  async function lecture() {
    if (proprio()) return true;
    let e = await etat(true);
    if (!e || e.ok !== false || (natif() && !iap())) return true;
    // abonnement pris mais pas encore connu du serveur : on le fait relire, puis on redemande
    if (e.formule === "gratuit" && (await abonne())) {
      if (await synchro()) e = await etat(true);
      if (!e || e.ok !== false || e.formule === "gratuit") return true;   // abonné : jamais bloqué par une panne de chez nous
    }
    try { window.mesure && window.mesure("limite_atteinte"); } catch (x) {}
    ecran(e);
    return false;
  }

  // Idées et livre : réservés à Mijonote+ (et à la semaine d'essai). quoi = "idees" | "livre".
  async function plus(quoi) {
    if (proprio()) return true;
    const e = await etat(false);
    if (!e || ["illimite", "plus", "essai"].includes(e.formule) || (natif() && !iap())) return true;
    if (await abonne()) { synchro(); return true; }
    try { window.mesure && window.mesure("limite_atteinte", { quoi }); } catch (x) {}
    ecran(e, quoi);
    return false;
  }

  // Semaine d'essai : le dire clairement, une fois au début puis un rappel court par jour avec les jours restants.
  // Visible seulement quand la limite existe vraiment (le serveur répond « essai » seulement si le payant est actif,
  // et rien dans l'appli des stores tant que l'achat intégré est éteint). Honnête : pas de compte à rebours ni d'alerte.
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
        ? `<b>Make the most of it:</b> no counting your AI readings for ${j} day${j > 1 ? "s" : ""} (300 a month at most). Then 5 a month, or 300 at most with Mijonote+.`
        : `<b>${j} day${j > 1 ? "s" : ""}</b> left without counting (300 readings a month at most). Then 5 a month, or 300 at most with Mijonote+.`)
      : (premier
        ? `<b>Profites-en :</b> lectures par l'IA sans compter pendant ${j} jour${j > 1 ? "s" : ""} (300 par mois au plus). Ensuite, 5 par mois, ou 300 au plus avec Mijonote+.`
        : `Encore <b>${j} jour${j > 1 ? "s" : ""}</b> de lectures sans compter (300 par mois au plus). Ensuite, 5 par mois, ou 300 au plus avec Mijonote+.`)}
<button type="button" aria-label="${en ? "Close" : "Fermer"}">×</button>`;
    const fermer = () => d.remove();
    d.querySelector("button").onclick = fermer;
    document.body.appendChild(d);
    setTimeout(fermer, premier ? 15000 : 8000);
  }
  async function essai() {
    if (proprio()) return;
    const e = await etat(false);
    if (!e || e.formule === "illimite" || (natif() && !iap())) return;
    // abonnement pris sur ce téléphone, ou connu du serveur : relu une fois par jour (renouvellement, arrêt, remboursement)
    if (iap() && (await abonne())) { if (aRelire()) { await synchro(); await etat(false); } return; }
    if (e.formule === "plus" && aRelire()) synchro();
    bandeau(e);   // abonné : pas de rappel d'essai
  }
  // Mon compte : la formule en cours, et de quoi s'abonner, restaurer ou gérer. "" tant que Mijonote+ est éteint.
  // Droit de rétractation (retractation.js) : vide sans achat récent, et gardé si la vente ferme.
  const renoncer = () => (window.Retractation ? window.Retractation.html("btn ghost block") : "");
  function ligne() {
    const e = dernier;
    if (proprio() || !e || !["gratuit", "essai", "plus"].includes(e.formule) || (natif() && !iap())) return renoncer() ? `<section class="acc"><h2>Mijonote+</h2>${renoncer()}</section>` : "";
    const actif = e.formule === "plus" || (iap() && connu());
    const gerer = natif() && iap() && connu()
      ? (window.Capacitor.getPlatform() === "ios" ? "https://apps.apple.com/account/subscriptions" : "https://play.google.com/store/account/subscriptions?package=fr.officinadisegni.mijonote") : "";
    const n = Math.max(0, +e.restant || 0);
    return `<section class="acc"><h2>Mijonote+</h2><p class="note" style="margin:0 0 .5rem">${actif ? "Mijonote+ est actif. Merci !"
      : e.formule === "essai" ? `Lectures par l'IA sans compter (300 par mois au plus) pendant encore ${joursRestants(e.fin_essai)} jour${joursRestants(e.fin_essai) > 1 ? "s" : ""}. Ensuite, ${e.par_mois || 5} par mois.`
        : `Il te reste ${n} lecture${n > 1 ? "s" : ""} ce mois-ci.`}</p>${actif
      ? (gerer ? `<a class="btn ghost block" href="${gerer}" target="_blank" rel="noopener">Résilier ou gérer mon abonnement</a>` : "")
      : `<button class="btn block" data-mjplus>Découvrir Mijonote+</button>`}${renoncer()}</section>`;
  }
  document.addEventListener("click", (ev) => {
    if (ev.target.closest && ev.target.closest("[data-mjplus]")) ecran(Object.assign({}, dernier, { formule: "gratuit" }), "compte");
  });
  // à l'ouverture (une fois connecté) et au retour dans l'appli
  let tentatives = 0;
  const attendre = () => { if (compte()) essai(); else if (++tentatives < 20) setTimeout(attendre, 1500); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attendre); else attendre();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && compte()) essai(); });

  window.MJ = window.MJ || {};
  window.MJ.formule = { lecture, plus, etat: () => etat(false), ecran, essai, ligne };
})();
