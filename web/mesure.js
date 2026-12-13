/* Mesure d'audience anonyme (PostHog, serveurs en Europe).
   Sert à voir où les gens décrochent dans l'appli (inscription, premiers pas...).
   - Rien n'est gardé sur l'appareil (ni cookie ni stockage local) : pas de bandeau de consentement à afficher.
   - Pas d'enregistrement d'écran, pas de nom ni d'e-mail envoyés, pas de suivi entre sites.
   - Le propriétaire de l'appli n'est pas compté.
   Tant que POSTHOG_KEY est vide, ce fichier ne fait rien. */
(function () {
  var POSTHOG_KEY = "phc_y5cWoGTcpHRKDv9aSehcBT9c93CXSmsN2TqcGBN4W3wj";
  var APP = "mijonote";
  window.mesure = function () {};
  if (!POSTHOG_KEY) return;
  try { if (window.GATE_CFG && window.GATE_CFG.isOwner && window.GATE_CFG.isOwner()) return; } catch (e) {}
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
    person_profiles: "never",
    loaded: function (ph) { ph.register({ app: APP }); }
  });
  posthog.register({ app: APP });
  /* Pour marquer une étape importante : mesure("recette_ajoutee") */
  window.mesure = function (nom, infos) { try { posthog.capture(nom, Object.assign({ app: APP }, infos || {})); } catch (e) {} };
})();
