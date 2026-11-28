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
})();
