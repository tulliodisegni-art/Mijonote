/* « Renoncer au contrat ici » (droit de rétractation de 14 jours, 30/12/2026) pour l'abonnement Mijonote+.
   Obligatoire en ligne depuis le 19/06/2026 (Code de la consommation, L. 221-21 et D. 221-5) : un bouton « Renoncer au
   contrat ici », puis « Confirmer la rétractation », puis un accusé de réception daté.
   Le bouton dépend d'un VRAI achat récent, donné par RevenueCat (noter), jamais de l'interrupteur de vente : sans achat,
   personne ne le voit ; si la vente ferme, ceux qui viennent d'acheter le gardent. La demande est enregistrée par la base
   (supabase/retractation.sql). L'argent est rendu par Apple ou Google, jamais d'ici. */
(function () {
  const NOM = "Mijonote+", DROIT = "mijonoteplus", RPC = "mj_retracter", CLE = "mj_retract.", MAIL = "contact@officinadisegni.fr";
  const PRODUITS = { "mijonoteplus_mensuel": NOM + ", 1 mois", "mijonoteplus_annuel": NOM + ", 1 an" };
  const lire = (k, d) => { try { const v = JSON.parse(localStorage.getItem(CLE + k)); return v === null ? d : v; } catch (e) { return d; } };
  const ecrire = (k, v) => { try { localStorage.setItem(CLE + k, JSON.stringify(v)); } catch (e) {} };
  const E = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const compte = () => window.Account || {};
  const uid = () => String((compte().user || {}).id || "");
  const jour = (d) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  // Dernier jour : le 14e après l'achat, repoussé au lundi s'il tombe un week-end (la base garde 3 jours de marge de plus).
  function fin(le) {
    const d = new Date(le); d.setDate(d.getDate() + 14); d.setHours(23, 59, 59, 0);
    if (d.getDay() === 6) d.setDate(d.getDate() + 2); else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
    return d;
  }
  // Appelé à chaque lecture de RevenueCat. Un renouvellement n'ouvre pas de nouveau délai ; un nouvel abonnement, si : autre
  // formule, ou reprise après la fin du précédent (RevenueCat garde alors la date du tout premier achat, d'où « suite »).
  // À vérifier avec un vrai achat de test avant d'ouvrir la vente.
  function noter(info) {
    const e = info && info.entitlements && ((info.entitlements.all || {})[DROIT] || (info.entitlements.active || {})[DROIT]);
    const premier = e && Date.parse(e.originalPurchaseDate || "");
    if (!premier) { if (info && info.entitlements) ecrire("achat", null); return; }   // autre compte sur ce téléphone, sans achat
    const produit = String(e.productIdentifier || "").split(":")[0], dernier = Date.parse(e.latestPurchaseDate || "") || premier;
    const s = lire("suite", null), suivi = s && s.compte === uid() ? s : null;
    const nouveau = suivi && dernier > suivi.le && (suivi.produit !== produit || (suivi.fin && dernier > suivi.fin + 36e5));
    const le = nouveau ? dernier : suivi ? suivi.le : premier;
    ecrire("suite", { compte: uid(), produit, le, fin: Date.parse(e.expirationDate || "") || 0 });
    ecrire("achat", { produit, store: String(e.store || ""), le: new Date(le).toISOString() });
  }
  // Chacun ne voit que ses demandes (nom et e-mail dedans) ; une demande faite sans compte reste sur le téléphone.
  const toutes = () => lire("demandes", []);
  const demandes = () => toutes().filter((d) => !d.compte || d.compte === uid());
  function achat() {
    const a = lire("achat", null);
    if (!a || !PRODUITS[a.produit] || Date.now() > fin(a.le).getTime() + 3 * 864e5) return null;
    return demandes().some((d) => d.achat === a.produit + a.le) ? null : a;
  }

  function html(classe) {
    return (achat() ? `<button type="button" class="${classe}" data-retract="ouvrir">Renoncer au contrat ici</button>` : "")
      + (demandes().length ? `<button type="button" class="${classe}" data-retract="accuse">Ma rétractation : accusé de réception</button>` : "");
  }

  function feuille(titre, corps) {
    const avant = document.activeElement, o = document.createElement("div");
    o.className = "retract"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-label", titre);
    o.innerHTML = `<style>
.retract{position:fixed;inset:0;z-index:10001;background:rgba(20,20,30,.45);display:flex;align-items:flex-end;justify-content:center;font-family:inherit}
.retract>div{background:#fff8ef;color:#3b2a22;width:100%;max-width:460px;max-height:90vh;overflow:auto;box-sizing:border-box;border-radius:18px 18px 0 0;padding:1.4rem 1.3rem calc(1.4rem + env(safe-area-inset-bottom,0px))}
@media(min-width:600px){.retract{align-items:center}.retract>div{border-radius:18px}}
.retract h2{margin:0 0 .5rem;font-size:1.375rem}.retract p{margin:.5rem 0;line-height:1.45}
.retract label{display:block;margin:.8rem 0 0;font-size:.875rem}
.retract input{display:block;width:100%;box-sizing:border-box;margin-top:.25rem;padding:.75rem;font:inherit;font-size:1rem;color:inherit;background:transparent;border:1px solid currentColor;border-radius:10px}
.retract button,.retract a.b{display:block;width:100%;box-sizing:border-box;margin-top:.7rem;padding:.85rem;border:1px solid currentColor;border-radius:12px;background:transparent;color:inherit;font:inherit;font-weight:600;text-align:center;text-decoration:none;cursor:pointer}
.retract .go{background:#c4492f;color:#fff;border-color:transparent}.retract button[disabled]{opacity:.55}
.retract pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:.875rem;line-height:1.45;border:1px solid currentColor;border-radius:12px;padding:.8rem;margin:.6rem 0}
</style><div><h2>${E(titre)}</h2>${corps}<button type="button" data-non>Fermer</button></div>`;
    const fermer = () => { o.remove(); document.removeEventListener("keydown", touche, true); try { avant && avant.focus(); } catch (e) {} };
    const touche = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); fermer(); } };
    o.addEventListener("click", (ev) => { if (ev.target === o || ev.target.closest("[data-non]")) fermer(); });
    document.addEventListener("keydown", touche, true);
    document.body.appendChild(o);
    return { $: (s) => o.querySelector(s), fermer };
  }

  const boutique = (s) => (s === "APP_STORE" || s === "MAC_APP_STORE" ? "apple" : s === "PLAY_STORE" ? "google" : "");

  function ouvrir() {
    const a = achat(); if (!a) return;
    const u = compte().user || {}, b = boutique(a.store);
    const f = feuille("Renoncer au contrat", `<p>Tu as 14 jours après l'achat pour changer d'avis, sans donner de raison. Pour cet achat, c'est jusqu'au ${jour(fin(a.le))}.</p>
<p><b>${E(PRODUITS[a.produit])}</b>, pris le ${jour(a.le)}.</p>
<label>Tes prénom et nom<input data-nom type="text" autocomplete="name" maxlength="120"></label>
<label>${u.email ? "E-mail de ton compte, pour l'accusé de réception" : "E-mail pour l'accusé de réception"}<input data-mail type="email" autocomplete="email" autocapitalize="off" maxlength="200" value="${E(u.email || "")}"${u.email ? " readonly" : ""}></label>
<p>${b === "apple" ? "Apple a encaissé ton paiement et fait les remboursements : après avoir confirmé, tu auras le lien pour lui faire ta demande." : b === "google" ? "Google a encaissé ton paiement : le remboursement passe par Google Play." : "Le remboursement passe par le magasin où tu as payé."} Pense aussi à couper le renouvellement dans les abonnements de ton compte ${b === "google" ? "Google" : "Apple"}.</p>
<button type="button" class="go" data-ok>Confirmer la rétractation</button><p data-msg role="status"></p>`);
    const ok = f.$("[data-ok]"), msg = f.$("[data-msg]");
    ok.addEventListener("click", async () => {
      if (ok.disabled) return;
      const nom = f.$("[data-nom]").value.trim(), mail = f.$("[data-mail]").value.trim(), sb = compte().sb;
      if (nom.length < 2) { msg.textContent = "Indique ton nom."; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { msg.textContent = "Indique une adresse e-mail valide."; return; }
      ok.disabled = true; msg.textContent = "J'enregistre ta demande…";
      let r;
      try { r = sb ? await sb.rpc(RPC, { p_produit: a.produit, p_store: a.store, p_achete_le: a.le, p_nom: nom, p_email: mail }) : { error: {} }; } catch (e) { r = { error: e }; }
      if (r.error || !r.data || !r.data.accuse) {
        ok.disabled = false;
        const m = r.error && r.error.code === "P0001" ? r.error.message : navigator.onLine === false ? "tu es hors connexion" : "réessaie dans un moment";
        msg.textContent = `Ta demande n'est pas enregistrée : ${m}. Tu peux aussi écrire à ${MAIL}, ça compte pareil.`; return;
      }
      const d = { compte: uid(), achat: a.produit + a.le, reference: r.data.reference, accuse: r.data.accuse, mail: r.data.mail === true, email: mail, store: a.store };
      ecrire("demandes", [d].concat(toutes()).slice(0, 10));
      f.fermer(); accuse(d);
      try { document.dispatchEvent(new CustomEvent("retractation")); } catch (e) {}
    });
  }

  function accuse(d) {
    d = d || demandes()[0]; if (!d) return;
    const f = feuille("Rétractation bien reçue", `<pre>${E(d.accuse)}</pre>
<p>${d.mail ? `Une copie doit arriver à ${E(d.email)}. Si tu ne la reçois pas, enregistre cet accusé : il prouve ta demande.` : "Garde cet accusé de réception : il prouve ta demande."} Tu le retrouves aussi ici, sur cet appareil.</p>
${boutique(d.store) === "apple" ? `<a class="b go" href="https://reportaproblem.apple.com" target="_blank" rel="noopener">Demander le remboursement à Apple</a>` : ""}
<button type="button" data-garder>${navigator.share ? "Enregistrer ou envoyer l'accusé" : "Copier l'accusé"}</button><p data-msg role="status"></p>`);
    f.$("[data-garder]").addEventListener("click", async () => {
      try {
        if (navigator.share) await navigator.share({ title: "Rétractation " + d.reference, text: d.accuse });
        else { await navigator.clipboard.writeText(d.accuse); f.$("[data-msg]").textContent = "Copié."; }
      } catch (e) { if (!e || e.name !== "AbortError") f.$("[data-msg]").textContent = "Impossible ici : fais une capture d'écran."; }
    });
  }

  document.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-retract]"); if (!b) return;
    ev.preventDefault(); b.dataset.retract === "ouvrir" ? ouvrir() : accuse();
  });
  window.Retractation = { noter, html, ouvrir, accuse, _fin: fin };
})();
