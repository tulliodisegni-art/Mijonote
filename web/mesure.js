/* Mesure d'audience anonyme (PostHog, serveurs en Europe).
   Sert à voir où les gens décrochent dans l'appli (inscription, premiers pas...).
   - Rien n'est gardé sur l'appareil (ni cookie ni stockage local) : pas de bandeau de consentement à afficher.
   - Pas d'enregistrement d'écran, pas de nom ni d'e-mail envoyés, pas de suivi entre sites.
   - Le propriétaire de l'appli n'est pas compté.
   - Si l'appli plante chez quelqu'un, l'erreur est envoyée (événement « plantage ») : Tullio reçoit une alerte sur QG.
   - Si l'ouverture ou une requête dépasse 3 s, un signal « chargement_lent » est envoyé (durée, type de réseau, serveur).
   Tant que POSTHOG_KEY est vide, ce fichier ne fait rien. */
(function () {
  var POSTHOG_KEY = "phc_y5cWoGTcpHRKDv9aSehcBT9c93CXSmsN2TqcGBN4W3wj";
  var APP = "mijonote";
  window.mesure = function () {};
  if (!POSTHOG_KEY) return;
  try { if (window.GATE_CFG && window.GATE_CFG.isOwner && window.GATE_CFG.isOwner()) return; } catch (e) {}
  try { if (localStorage.getItem("mesure.off") === "1") return; } catch (e) {} // refusé dans « Mon compte › Données »
  if (navigator.doNotTrack === "1" || window.doNotTrack === "1" || navigator.globalPrivacyControl) return;
  /* chargeur officiel PostHog */
  !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="capture identify alias people.set people.set_once set_config register register_once unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled onFeatureFlags getFeatureFlag getFeatureFlagPayload reloadFeatureFlags group updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures getActiveMatchingSurveys getSurveys onSessionId".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
  posthog.init(POSTHOG_KEY, {
    api_host: "https://eu.i.posthog.com",
    persistence: "memory",
    disable_session_recording: true,
    disable_surveys: true,
    capture_pageview: "history_change",
    capture_pageleave: true,
    autocapture: true,
    // jamais le texte ni les attributs des boutons touchés : ils contiennent des titres de recettes et des noms de proches
    // (« Carnet de … »). On garde seulement le fait qu'un bouton a été touché (RGPD, politique de confidentialité).
    mask_all_text: true,
    mask_all_element_attributes: true,
    person_profiles: "never",
    advanced_disable_flags: true, // cette demande-là envoyait l'adresse complète (code d'invitation compris), sans passer par before_send
    capture_exceptions: true,
    // l'adresse de la page sans ses paramètres : un code d'invitation (?famille=…) ou un lien de partage n'a rien à faire ici
    before_send: function (ev) {
      try { [ev.properties, ev.$set, ev.$set_once].forEach(function (o) { for (var k in o || {}) if (typeof o[k] === "string" && /url|referrer|href/i.test(k)) o[k] = o[k].replace(/[?#].*$/, ""); }); } catch (e) {}
      return ev;
    },
    loaded: function (ph) { ph.register({ app: APP }); }
  });
  posthog.register({ app: APP });
  /* Pour marquer une étape importante : mesure("recette_ajoutee") */
  window.mesure = function (nom, infos) { try { posthog.capture(nom, Object.assign({ app: APP }, infos || {})); } catch (e) {} };
  /* Plantages : erreurs JavaScript non rattrapées (5 au plus par ouverture de l'appli) */
  var plantages = 0;
  function plantage(message, source, ligne, pile) {
    message = String(message || "").slice(0, 300);
    if (!message || /^Script error\.?$|ResizeObserver loop|AbortError|NetworkError when attempting|Load failed$/i.test(message)) return;
    if (++plantages > 5) return;
    window.mesure("plantage", { message: message, source: String(source || "").slice(0, 200), ligne: ligne || 0,
      pile: String(pile || "").slice(0, 1500), page: location.pathname + location.hash.slice(0, 40) });
  }
  window.addEventListener("error", function (e) {
    if (e && e.message) plantage(e.message, e.filename, e.lineno, e.error && e.error.stack);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    plantage(r && r.message ? r.message : r, "promesse", 0, r && r.stack);
  });
  /* Chargements trop longs (événement « chargement_lent ») : l'ouverture de l'appli ou une requête qui dépasse 3 s.
     Les gens partent sans que rien ne plante : ce signal montre où ça traîne (vieux téléphone, réseau lent).
     Seulement le nom du serveur (et, pour Supabase, le début du chemin), jamais le contenu. 5 au plus par ouverture. */
  var lents = 0, SEUIL = 3000;
  function reseau() { try { var c = navigator.connection; return c ? (c.effectiveType || "") : ""; } catch (e) { return ""; } }
  function lent(type, ms, adresse) {
    if (++lents > 5) return;
    var infos = { type: type, ms: Math.round(ms), reseau: reseau(), page: location.pathname };
    if (adresse) try {
      var u = new URL(adresse, location.href);
      infos.hote = u.hostname;
      // Chemin gardé seulement pour les serveurs de l'appli (Supabase), et seulement ses 3 premiers morceaux
      // (ex. /functions/v1/ia, /rest/v1/recettes) : jamais un nom de fichier ni ce que la personne regarde.
      if (/\.supabase\.co$/.test(u.hostname)) infos.chemin = "/" + u.pathname.split("/").filter(Boolean).slice(0, 3).join("/");
    } catch (e) {}
    window.mesure("chargement_lent", infos);
  }
  window.addEventListener("load", function () {
    setTimeout(function () {
      try {
        var n = performance.getEntriesByType("navigation")[0];
        var ms = n ? n.loadEventEnd || n.domContentLoadedEventEnd : 0;
        if (ms > SEUIL) lent("ouverture", ms);
      } catch (e) {}
    }, 0);
  });
  try {
    new PerformanceObserver(function (liste) {
      liste.getEntries().forEach(function (r) {
        if (r.duration > SEUIL && (r.initiatorType === "fetch" || r.initiatorType === "xmlhttprequest") &&
            !/posthog\.com/.test(r.name)) lent("requete", r.duration, r.name);
      });
    }).observe({ type: "resource", buffered: true });
  } catch (e) {}
})();
