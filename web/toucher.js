/* Toucher : l'appli répond au doigt, tout de suite.
   - Aucun délai au toucher (le navigateur n'attend plus un double-tap).
   - Bouton qui s'enfonce au toucher puis revient avec un petit effet élastique.
   - Pulsation quand on coche / active quelque chose, pour confirmer.
   - Icône qui change avec un léger flou au lieu de sauter.
   - Les grands éléments (cartes) bougent moins : ce qu'on touche souvent doit rester discret.
   - Rien ne bouge si le téléphone demande de réduire les animations.
   Ce fichier est le même dans toutes les applis. Il ne change ni la mise en page ni les données. */
(function () {
  if (window.__toucher) return;
  window.__toucher = true;

  var st = document.createElement("style");
  st.textContent =
    "button,a,[role=button],label,summary,select,input[type=checkbox],input[type=radio]{touch-action:manipulation;-webkit-tap-highlight-color:transparent}";
  (document.head || document.documentElement).appendChild(st);

  var calme = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  var ok = typeof Element !== "undefined" && Element.prototype.animate;
  var ELASTIQUE = "cubic-bezier(.34,1.56,.64,1)";
  var CIBLE = "button,[role=button],.btn,.chip,summary";

  function bouge() { return ok && !calme.matches; }
  function actif(el) { return el && !el.disabled && el.getAttribute("aria-disabled") !== "true"; }

  /* 1 + 4 + 7 : enfoncer puis relâcher avec un rebond, plus discret sur les grands éléments */
  var appui = null;
  function relacher() {
    if (!appui) return;
    var a = appui; appui = null;
    // On repart de la taille où le bouton est vraiment (toucher très court : il n'était pas encore tout enfoncé).
    var depuis = String(a.s);
    try { var c = getComputedStyle(a.el).scale; if (c && c !== "none") depuis = c; } catch (e) {}
    try { a.anim.cancel(); } catch (e) {}
    try { a.el.animate([{ scale: depuis }, { scale: "1" }], { duration: 380, easing: ELASTIQUE }); } catch (e) {}
  }
  document.addEventListener("pointerdown", function (e) {
    if (!bouge() || (e.button && e.button !== 0)) return;
    var el = e.target.closest && e.target.closest(CIBLE);
    if (!actif(el)) return;
    relacher();
    var s = el.offsetWidth > 240 || el.offsetHeight > 120 ? 0.985 : 0.95;
    try { appui = { el: el, s: s, anim: el.animate([{ scale: "1" }, { scale: String(s) }], { duration: 90, easing: "ease-out", fill: "forwards" }) }; } catch (e2) { appui = null; }
  }, { passive: true, capture: true });
  ["pointerup", "pointercancel", "dragstart"].forEach(function (t) { document.addEventListener(t, relacher, { passive: true, capture: true }); });
  document.addEventListener("scroll", relacher, { passive: true, capture: true });

  /* 1 : une pulsation pour confirmer */
  function pulse(el) {
    if (!bouge() || !el || !el.isConnected) return;
    try { el.animate([{ scale: "1" }, { scale: "1.18" }, { scale: "1" }], { duration: 320, easing: ELASTIQUE }); } catch (e) {}
  }
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || t.tagName !== "INPUT" || !(t.type === "checkbox" || t.type === "radio") || !t.checked) return;
    // Case cachée derrière un joli dessin : on fait pulser ce qu'on voit.
    var r = t.getBoundingClientRect();
    var vue = r.width >= 8 && getComputedStyle(t).opacity !== "0" ? t : (t.closest("label") || t.parentElement);
    pulse(vue);
  }, true);
  document.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest("[aria-pressed],[aria-checked],[aria-selected]");
    if (!el) return;
    // Pulsation seulement quand l'élément passe à « activé », pas s'il l'était déjà.
    function on() { return el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-checked") === "true"; }
    var avant = on();
    setTimeout(function () { if (!avant && on()) pulse(el); }, 0);
  }, true);

  /* 3 : changer d'icône avec un flou (seulement dans les petits boutons, quand leur contenu change) */
  var vu = new WeakMap();
  function flou(btn) {
    var now = Date.now();
    if (now - (vu.get(btn) || 0) < 250) return;
    vu.set(btn, now);
    try { btn.animate([{ filter: "blur(3px)", opacity: 0.4 }, { filter: "blur(0)", opacity: 1 }], { duration: 200, easing: "ease-out" }); } catch (e) {}
  }
  function observer() {
    if (!window.MutationObserver || !document.body) return;
    new MutationObserver(function (list) {
      if (!bouge()) return;
      for (var i = 0; i < list.length; i++) {
        var n = list[i].target; if (n.nodeType !== 1) n = n.parentElement;
        var b = n && n.closest && n.closest("button,[role=button]");
        if (b && b !== n.ownerDocument.body && b.offsetWidth && b.offsetWidth <= 64 && b.offsetHeight <= 64) flou(b);
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  }
  if (document.body) observer(); else document.addEventListener("DOMContentLoaded", observer);

  /* Finitions (reel Clic Droit, 12/2026) — trois animations que l'IA ne met pas d'elle-même :
     - Le champ « mot de passe » secoue la tête quand la connexion est refusée (ou le message d'erreur, s'il n'y a pas de mot de passe).
     - Les chiffres défilent comme un compteur : mettre data-compteur="nom" sur l'élément qui affiche le nombre.
       Le nombre ne défile que s'il change (la première fois, il part de 0).
     - Les éléments d'une liste arrivent un par un : mettre data-cascade sur le conteneur de la liste.
       Pas de cascade pendant qu'on tape dans une recherche, ni plus d'une fois toutes les 0,7 s pour la même liste. */
  function secoue(el) {
    if (!bouge() || !el || !el.isConnected) return;
    var now = Date.now();
    if (now - (vu.get(el) || 0) < 400) return;
    vu.set(el, now);
    try { el.animate([{ translate: "0" }, { translate: "-8px 0" }, { translate: "7px 0" }, { translate: "-5px 0" }, { translate: "3px 0" }, { translate: "0" }], { duration: 380, easing: "ease-out" }); } catch (e) {}
  }
  var ERREUR = ".err,.cpt-msg,[role=alert]";
  function erreur(msg) {
    if (!msg.textContent.trim() || /(^|\s)ok(\s|$)/.test(msg.className)) return;
    var zone = msg.closest("form,[role=dialog],dialog,.ac-card,.card,section") || msg.parentElement;
    var mdp = zone && zone.querySelector("input[type=password],input[autocomplete$=password]");
    if (mdp && /mot de passe|password|incorrect/i.test(msg.textContent)) secoue(mdp.closest(".ac-pw,label") || mdp);
    else secoue(msg);
  }

  var derniers = {};
  function compte(el) {
    var cle = el.getAttribute("data-compteur"), txt = el.textContent;
    if (el.__compte === txt) return;
    var m = /^(\D*?)(\d[\d\u00a0\u202f ]*\d|\d)(.*)$/.exec(txt);
    if (!m) return;
    var fin = parseInt(m[2].replace(/\D/g, ""), 10), debut = cle in derniers ? derniers[cle] : 0;
    derniers[cle] = fin;
    if (!bouge() || fin === debut || !el.isConnected) return;
    var t0 = 0, duree = Math.min(900, 380 + Math.abs(fin - debut) * 12), espace = /\D/.test(m[2]);
    function ecrit(n) {
      var s = String(n);
      if (espace) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
      el.__compte = m[1] + s + m[3]; el.textContent = el.__compte;
    }
    function pas(t) {
      if (!el.isConnected) return;
      if (!t0) t0 = t;
      var p = Math.min(1, (t - t0) / duree), e = 1 - Math.pow(1 - p, 3);
      ecrit(Math.round(debut + (fin - debut) * e));
      if (p < 1) requestAnimationFrame(pas);
    }
    ecrit(debut);
    requestAnimationFrame(pas);
  }

  var cascades = new WeakMap();
  function tape() {
    var a = document.activeElement;
    return a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|email|tel|url|)$/.test(a.type)));
  }
  function cascade(boites) {
    if (!bouge() || tape()) return;
    var now = Date.now(), n = 0;
    boites.forEach(function (b) {
      if (n >= 14 || !b.isConnected || !b.offsetParent) return;
      if (now - (cascades.get(b) || 0) < 700) return;
      for (var c = b.firstElementChild; c && n < 14; c = c.nextElementSibling) {
        if (!c.offsetHeight) continue;
        cascades.set(b, now);
        try { c.animate([{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0" }], { duration: 260, delay: n * 40, easing: "ease-out", fill: "backwards" }); } catch (e) {}
        n++;
      }
    });
  }

  function finitions() {
    if (!window.MutationObserver || !document.body) return;
    new MutationObserver(function (list) {
      var boites = [];
      function ajoute(b) { if (boites.indexOf(b) < 0) boites.push(b); }
      for (var i = 0; i < list.length; i++) {
        var r = list[i], t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        if (!t) continue;
        var msg = t.closest && t.closest(ERREUR);
        if (msg) erreur(msg);
        var cpt = t.closest && t.closest("[data-compteur]");
        if (cpt) compte(cpt);
        if (r.type !== "childList" || !r.addedNodes.length) continue;
        if (t.hasAttribute("data-cascade")) ajoute(t);
        for (var j = 0; j < r.addedNodes.length; j++) {
          var a = r.addedNodes[j];
          if (a.nodeType !== 1) continue;
          if (a.hasAttribute("data-cascade")) ajoute(a);
          a.querySelectorAll("[data-cascade]").forEach(ajoute);
          if (a.hasAttribute("data-compteur")) compte(a);
          a.querySelectorAll("[data-compteur]").forEach(compte);
        }
      }
      if (boites.length) cascade(boites);
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
    document.querySelectorAll("[data-compteur]").forEach(compte);
    cascade([].slice.call(document.querySelectorAll("[data-cascade]")));
  }
  if (document.body) finitions(); else document.addEventListener("DOMContentLoaded", finitions);
})();
