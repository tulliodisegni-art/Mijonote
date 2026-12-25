/* Trois micro-animations de Mijonote : « maintenir pour supprimer », barre pendant la lecture (et l'ajout au panier),
   pastille qui glisse dans la barre d'onglets. Seulement transform et opacity ; la page fonctionne pareil sans ce fichier. */
(function () {
  if (window.__mjAnim || !Element.prototype.animate) return;
  window.__mjAnim = true;

  var calme = matchMedia("(prefers-reduced-motion: reduce)");
  var doigt = matchMedia("(pointer: coarse)");
  var SUPPR = '#e-del,[data-alb="del"]';
  var TENIR = 800;

  var css = document.createElement("style");
  css.textContent =
    "#e-del,[data-alb=del]{position:relative;overflow:hidden;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}" +
    "[data-alb=del]{padding:.45rem .8rem;border-radius:999px}" +
    ".mj-jauge{position:absolute;inset:0;background:currentColor;opacity:0;transform:scaleX(0);transform-origin:left;pointer-events:none}" +
    ".mj-aide{display:block;margin-top:.35rem;font-size:.8125rem;color:var(--muted);text-align:center}" +
    ".mj-barre{height:10px;flex:none;border-radius:999px;overflow:hidden;background:var(--basil-soft);border:1px solid var(--line)}" +
    ".mj-barre i,.mj-plein{display:block;height:100%;background:var(--basil);transform:scaleX(0);transform-origin:left}" +
    "[data-sh=cart],.mj-hote{position:relative;overflow:hidden}" +
    "[data-sh=cart] .mj-plein,.mj-hote .mj-plein{position:absolute;inset:0;background:currentColor;opacity:.25;pointer-events:none}" +
    "#tabs.mj-glisse{position:relative}" +
    "#tabs.mj-glisse button{position:relative;z-index:1}" +
    '#tabs.mj-glisse button[aria-current="page"]{background:transparent}' +
    ".mj-pastille{position:absolute;left:0;top:0;pointer-events:none;transition:opacity .2s}" +
    ".mj-pastille i{position:absolute;left:0;top:0;height:100%;background:var(--basil-soft);transform-origin:left}" +
    ".mj-pastille i:nth-child(1){width:19px;border-radius:18px 0 0 18px}" +
    ".mj-pastille i:nth-child(2){width:100px}" +
    ".mj-pastille i:nth-child(3){width:19px;border-radius:0 18px 18px 0}";
  document.head.appendChild(css);

  /* ---------- 1. Maintenir pour supprimer ----------
     Un raccourci au doigt, qui ne bloque rien : un toucher bref, la souris, le clavier et le lecteur d'écran
     font exactement comme avant. Seuls sont avalés le clic qui suit un appui long ou un doigt qui a glissé. */
  var tenu = null, avaleJusqu = 0, clicVu = null;

  function lacher() {
    if (!tenu) return;
    var t = tenu; tenu = null;
    clearTimeout(t.minuteur);
    var j = t.jauge, s = getComputedStyle(j), depuis = { transform: s.transform, opacity: s.opacity };
    t.anim.cancel();
    j.animate([depuis, calme.matches ? { transform: depuis.transform, opacity: 0 } : { transform: "scaleX(0)", opacity: depuis.opacity }], { duration: 180, easing: "ease-out" });
  }
  function dehors(el, g, e) {
    var r = el.getBoundingClientRect();
    return Math.abs(e.clientX - g.x) > 24 || Math.abs(e.clientY - g.y) > 24 ||
      e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }

  document.addEventListener("pointerdown", function (e) {
    avaleJusqu = 0; // un nouveau geste : on oublie le précédent
    var el = e.target.closest && e.target.closest(SUPPR);
    if (!el || el.disabled || e.isPrimary === false || !/^(touch|pen)$/.test(e.pointerType)) return;
    lacher();
    el.__mjBloque = 0;
    var j = el.querySelector(".mj-jauge");
    if (!j) { j = document.createElement("span"); j.className = "mj-jauge"; j.setAttribute("aria-hidden", "true"); el.appendChild(j); }
    var vers = calme.matches
      ? [{ transform: "scaleX(1)", opacity: 0 }, { transform: "scaleX(1)", opacity: .25 }]
      : [{ transform: "scaleX(0)", opacity: .25 }, { transform: "scaleX(1)", opacity: .25 }];
    var g = tenu = { el: el, jauge: j, x: e.clientX, y: e.clientY, glisse: false, fait: false,
      anim: j.animate(vers, { duration: TENIR, fill: "forwards" }) };
    g.minuteur = setTimeout(function () {
      if (tenu !== g) return;
      tenu = null;
      if (!el.isConnected || el.disabled) return;
      g.fait = true;
      el.click(); // detail 0 : passe par l'action d'origine
      g.anim.cancel();
    }, TENIR);
    var bouge = function (ev) { if (!g.glisse && !g.fait && dehors(el, g, ev)) { g.glisse = true; if (tenu === g) lacher(); } };
    // écouteurs sur le bouton lui-même : ils reçoivent le relâchement même s'il a quitté la page
    var fin = function (ev) {
      el.removeEventListener("pointermove", bouge);
      el.removeEventListener("pointerup", fin);
      el.removeEventListener("pointercancel", fin);
      if (tenu === g) lacher();
      if (ev.type === "pointercancel") return; // la page défile : rien
      if (g.fait || g.glisse || dehors(el, g, ev)) {
        // le relâchement ne doit rien déclencher, ni ici ni dessous
        el.__mjBloque = avaleJusqu = Date.now() + 400;
        return;
      }
      // toucher bref : le clic normal suit. Après un appui un peu long, certains téléphones ne l'envoient pas : on le fait alors.
      clicVu = null;
      setTimeout(function () {
        if (clicVu === el || !el.isConnected || el.disabled) return;
        el.click();
        el.__mjBloque = Date.now() + 400; // un clic natif en retard ne doit pas compter deux fois
      }, 350);
    };
    el.addEventListener("pointermove", bouge, { passive: true });
    el.addEventListener("pointerup", fin);
    el.addEventListener("pointercancel", fin);
  }, true);
  window.addEventListener("blur", lacher);
  document.addEventListener("contextmenu", function (e) { if (e.target.closest && e.target.closest(SUPPR)) e.preventDefault(); }, true);
  window.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest(SUPPR);
    if (el) clicVu = el;
    if (e.detail === 0) return; // clavier, lecteur d'écran, clic renvoyé
    var t = Date.now();
    if ((el && el.__mjBloque > t) || (avaleJusqu > t && !(e.target.closest && e.target.closest("#toast")))) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);

  function aides() {
    if (!doigt.matches) return; // à la souris, rien ne change
    document.querySelectorAll(SUPPR).forEach(function (el) {
      if (el.nextElementSibling && el.nextElementSibling.className === "mj-aide") return;
      var a = document.createElement("small");
      a.className = "mj-aide";
      a.setAttribute("aria-hidden", "true"); // VoiceOver garde le double-toucher habituel
      a.textContent = typeof L === "function" ? L("ou maintiens pour supprimer", "or hold to delete") : "ou maintiens pour supprimer";
      el.insertAdjacentElement("afterend", a);
    });
  }

  /* ---------- 3. Barre de progression (lecture d'une recette, ajout au panier) ----------
     La vraie durée est inconnue : la barre ralentit vers 90 %, puis finit à la réponse. */
  var lecture = 0, arret = false;

  function avance(el, depuis) {
    var images = [];
    for (var i = 0; i <= 30; i++) images.push({ transform: "scaleX(" + (.9 * (1 - Math.exp(-i * 3 / 16))).toFixed(3) + ")" });
    el.animate(images, { duration: 90000, fill: "forwards" }).currentTime = Date.now() - depuis;
  }
  function barres() {
    var scan = typeof st === "object" && st && st.scan;
    if (scan && scan.busy && !scan.prog) {
      var stop = document.querySelector('#app .status [data-act="stop"]');
      var statut = stop && stop.closest(".status");
      if (statut && !(statut.previousElementSibling && statut.previousElementSibling.className === "mj-barre")) {
        var premiere = !lecture;
        if (premiere) { lecture = Date.now(); arret = false; }
        if (!calme.matches) {
          var b = document.createElement("div");
          b.className = "mj-barre"; b.setAttribute("aria-hidden", "true"); b.innerHTML = "<i></i>";
          statut.parentNode.insertBefore(b, statut);
          // le bouton se resserre en barre
          if (premiere) b.animate([{ transform: "scaleY(4.6)" }, { transform: "scaleY(1)" }], { duration: 320, easing: "cubic-bezier(.3,.7,.2,1)" });
          avance(b.firstChild, lecture);
        }
      }
    } else if (lecture && scan && !scan.busy) {
      var bouton = document.querySelector('#app [data-act="extract"],#app [data-act="extractlink"],#app [data-act="extractsocial"]');
      var part = .9 * (1 - Math.exp(-(Date.now() - lecture) / 16000));
      lecture = 0;
      // réponse arrivée : la barre se termine dans le bouton revenu à sa forme
      if (bouton && !arret && !scan.err && !calme.matches) {
        bouton.classList.add("mj-hote");
        var p = document.createElement("span");
        p.className = "mj-plein"; p.setAttribute("aria-hidden", "true");
        bouton.appendChild(p);
        p.animate([{ transform: "scaleX(" + part + ")", opacity: .25 }, { transform: "scaleX(1)", opacity: .25, offset: .55 }, { transform: "scaleX(1)", opacity: 0 }], { duration: 600, easing: "ease-out" })
          .onfinish = function () { p.remove(); bouton.classList.remove("mj-hote"); };
        bouton.animate([{ transform: "scaleY(.35)" }, { transform: "scaleY(1)" }], { duration: 260, easing: "ease-out" });
      }
    }
    var panier = document.querySelector('[data-sh="cart"]');
    if (panier && typeof shop === "object" && shop) {
      if (shop.busy !== "cart") shop.mjDebut = 0;
      else if (!calme.matches && !panier.querySelector(".mj-plein")) {
        var q = document.createElement("span");
        q.className = "mj-plein"; q.setAttribute("aria-hidden", "true");
        panier.appendChild(q);
        avance(q, shop.mjDebut || (shop.mjDebut = Date.now()));
      }
    }
  }
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest('[data-act="stop"]')) arret = true; }, true);

  /* ---------- 4. La pastille de l'onglet actif glisse : l'avant part, l'arrière rattrape ---------- */
  function onglets() {
    var nav = document.getElementById("tabs");
    if (!nav || calme.matches) return;
    var pil = document.createElement("span");
    pil.className = "mj-pastille"; pil.setAttribute("aria-hidden", "true");
    pil.innerHTML = "<i></i><i></i><i></i>";
    var parts = pil.children, ici = null, cours = [], trace = null;

    function formes(g, d) {
      return ["translateX(" + g + "px)", "translateX(" + (g + 18) + "px) scaleX(" + Math.max(0, d - g - 36) / 100 + ")", "translateX(" + (d - 19) + "px)"];
    }
    function aller(anime) {
      var b = nav.querySelector('button[aria-current="page"]');
      if (!b || !b.offsetWidth) return;
      var g = b.offsetLeft, d = g + b.offsetWidth;
      pil.style.top = b.offsetTop + "px"; pil.style.height = b.offsetHeight + "px";
      pil.style.opacity = b.classList.contains("add") ? "0" : "1";
      if (ici && ici[0] === g && ici[1] === d) return;
      var de = ici;
      // interrompue en route : on repart de l'endroit où elle est
      if (trace && cours[0] && cours[0].playState === "running") de = trace[Math.min(24, Math.round(cours[0].currentTime / 440 * 24))];
      cours.forEach(function (a) { a.cancel(); });
      ici = [g, d]; trace = null;
      formes(g, d).forEach(function (t, i) { parts[i].style.transform = t; });
      if (!anime || !de || calme.matches) return;
      var droite = g > de[0];
      trace = [];
      for (var i = 0; i <= 24; i++) {
        var t = i / 24;
        var avant = 1 - Math.pow(1 - Math.min(1, t / .6), 3);
        var u = Math.max(0, (t - .15) / .85) - 1;
        var arriere = 1 + 2.1 * u * u * u + 1.1 * u * u; // léger dépassement puis retour
        trace.push([de[0] + (g - de[0]) * (droite ? arriere : avant), de[1] + (d - de[1]) * (droite ? avant : arriere)]);
      }
      cours = [0, 1, 2].map(function (i) {
        return parts[i].animate(trace.map(function (p) { return { transform: formes(p[0], p[1])[i] }; }), { duration: 440 });
      });
    }
    nav.appendChild(pil);
    nav.classList.add("mj-glisse");
    aller(false);
    new MutationObserver(function () { aller(true); }).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
    if (window.ResizeObserver) new ResizeObserver(function () { aller(false); }).observe(nav);
  }

  function voir() { aides(); barres(); }
  function partir() {
    onglets();
    new MutationObserver(voir).observe(document.body, { childList: true, subtree: true });
    voir();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", partir); else partir();
})();
