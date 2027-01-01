/* Comptes (e-mail + mot de passe) et sauvegarde en ligne, communs à Repz, Mijonote et Good Food.
   Même projet Supabase que Jobello (table « docs », dossier « fichiers »), chaque ligne est privée à son compte.
   Un seul compte sert pour toutes les applis. Les données restent aussi sur le téléphone (marche hors ligne) :
   chaque modification part en ligne, et au lancement on récupère ce qui a changé ailleurs.
   Réglages : window.ACCT_CFG = { app, name, url, key, logo, link } défini avant ce fichier, après vendor/supabase.js. */
(function () {
  const C = window.ACCT_CFG || {};
  if (!C.url || !C.key || !window.supabase) { window.Account = null; return; }
  const sb = window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, storageKey: "td.auth", detectSessionInUrl: true } });
  const A = C.app + "/";
  // Écrans de connexion en anglais : la langue choisie dans l'appli, sinon celle du téléphone à la première ouverture.
  const EN = () => { try { const v = localStorage.getItem("lang"); return v == null ? /^en/i.test(navigator.language || "") : v === '"en"'; } catch (e) { return false; } };
  const T = (fr, en) => (EN() ? en : fr);
  let user = null, readyRes;
  const ready = new Promise((r) => (readyRes = r));
  // Téléphone plein : une écriture refusée reste en mémoire (la file d'envoi n'est plus perdue en silence, sinon la version en ligne
  // écrasait la modification au retour de la synchro). Passe légère du 25/12/2026.
  const MEM = new Map();
  const LS = {
    get: (k, d) => { if (MEM.has(k)) { const m = MEM.get(k); return m === undefined ? d : JSON.parse(JSON.stringify(m)); } try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); MEM.delete(k); } catch (e) { MEM.set(k, v); if (!LS.dit && window.toast) { LS.dit = 1; try { window.toast(/^en/.test(document.documentElement.lang || "") ? "Phone storage full: free some space so nothing is lost" : "Plus de place sur le téléphone : libère de l'espace pour ne rien perdre"); } catch (x) {} } } },
  };
  // Sans session (expirée, hors ligne), la file reste celle du dernier compte connu sur cet appareil : rien n'est perdu
  // si l'appli est fermée avant le retour de la session (2e jugement du 23/12/2026). Un autre compte a sa propre file.
  const lastKey = "acct." + C.app + ".dernier";
  const okey = () => "acct." + C.app + "." + (user ? user.id : (LS.get(lastKey, "") || "x")) + ".outbox";
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  /* ---------- connexion avec Google / Apple ----------
     Les boutons n'apparaissent que si le fournisseur est activé dans Supabase (Authentication › Providers) :
     rien à republier le jour où on l'active. Dans l'appli iPhone / Android, Google refuse qu'on se connecte dans la page de l'appli :
     « Continuer avec Google » s'ouvre donc dans le navigateur du téléphone, puis revient dans l'appli (googleNatif ci-dessous). */
  const SOC_ICON = {
    google: '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>',
    apple: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.8 1.2 1.8 2.6 3.1 2.5 1.3-.1 1.7-.8 3.3-.8 1.5 0 1.9.8 3.3.8 1.4 0 2.2-1.2 3-2.4 1-1.4 1.3-2.7 1.4-2.8-.1 0-2.6-1-2.4-4.2zM13.9 5c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z"/></svg>',
  };
  const SOC_NAME = { google: "Google", apple: "Apple" };
  const native = () => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; } };
  // Appli iPhone : « Continuer avec Apple » par le module natif (ios/App/App/AppleConnexion.swift), sans mot de passe.
  const appleNatif = () => { try { return !!(window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === "ios" && window.Capacitor.Plugins && window.Capacitor.Plugins.AppleConnexion); } catch (e) { return false; } };
  async function socialProviders(url, key) {
    const natif = !!(native());
    // Site : Google seulement (Apple sur le web demanderait un « Services ID » et un secret à renouveler tous les 6 mois).
    // iPhone : Apple puis Google. Android : Google.
    const voulus = !natif ? ["google"] : appleNatif() ? ["apple", "google"] : ["google"];
    try { const r = await fetch(url + "/auth/v1/settings", { headers: { apikey: key } }); const j = await r.json(); return voulus.filter((p) => j && j.external && j.external[p]); } catch (e) { return []; }
  }
  /* « Continuer avec Google » dans l'appli : la page de Google s'ouvre dans le navigateur du téléphone (iPhone : fenêtre de
     connexion d'Apple, ASWebAuthenticationSession, module ConnexionWeb dans AppleConnexion.swift ; Android : onglet Chrome,
     @capacitor/browser). Google renvoie ensuite vers mijonote://connexion?code=…, que l'appli lit pour ouvrir la session.
     Cette adresse doit être dans Supabase › Authentication › URL Configuration › Redirect URLs. */
  const RETOUR = (C.schema || "mijonote") + "://connexion";
  // Client à part, en PKCE, rien que pour « Continuer avec Google » dans l'appli : le « code » renvoyé ne sert qu'avec le
  // secret (code_verifier) gardé sur ce téléphone au moment où l'appli a lancé la connexion. Un lien piégé qui porterait
  // directement des jetons (…://connexion#access_token=…) ou le code de quelqu'un d'autre est donc refusé.
  const PK_KEY = "td.auth" + ".google";
  let pk = null;
  const pkce = () => pk || (pk = window.supabase.createClient(C.url, C.key, { auth: { flowType: "pkce", storageKey: PK_KEY, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } }));
  async function poserSession(u) {
    let x; try { x = new URL(u); } catch (e) { throw new Error("ERREUR"); }
    const p = new URLSearchParams((x.hash || "").replace(/^#/, "") + "&" + (x.search || "").replace(/^\?/, ""));
    if (p.get("error")) throw new Error(p.get("error_description") || p.get("error"));
    if (!p.get("code")) throw new Error("ERREUR");
    try {
      const r = await pkce().auth.exchangeCodeForSession(p.get("code"));
      if (r.error) return r;
      return await sb.auth.setSession({ access_token: r.data.session.access_token, refresh_token: r.data.session.refresh_token });
    } finally {
      // la session passe au client habituel ; la copie du client PKCE (et son secret, déjà utilisé) est effacée
      try { Object.keys(localStorage).forEach((k) => { if (k.indexOf(PK_KEY) === 0) localStorage.removeItem(k); }); } catch (e) {}
    }
  }
  async function googleNatif() {
    const P = window.Capacitor.Plugins;
    const o = await pkce().auth.signInWithOAuth({ provider: "google", options: { redirectTo: RETOUR, skipBrowserRedirect: true } });
    if (o.error) throw o.error;
    if (window.Capacitor.getPlatform() === "ios") {
      const r = await P.ConnexionWeb.ouvrir({ url: o.data.url, schema: RETOUR.split(":")[0] });
      return poserSession(r.url);
    }
    // Android : l'onglet Chrome se ferme tout seul quand Google renvoie vers l'appli ; s'il est fermé à la main, c'est annulé.
    const url = await new Promise((ok, ko) => {
      const fini = []; let rendu = false;
      const stop = (f, v) => { if (rendu) return; rendu = true; fini.forEach((h) => { try { h.remove(); } catch (e) {} }); f(v); };
      Promise.resolve(P.App.addListener("appUrlOpen", (e) => { if (e && e.url && e.url.indexOf(RETOUR) === 0) stop(ok, e.url); })).then((h) => fini.push(h));
      Promise.resolve(P.Browser.addListener("browserFinished", () => setTimeout(() => stop(ko, new Error("ANNULE")), 1500))).then((h) => fini.push(h));
      P.Browser.open({ url: o.data.url }).catch((e) => stop(ko, e));
    });
    return poserSession(url);
  }
  // Android a pu fermer l'appli pendant la connexion : elle se rouvre alors directement sur l'adresse de retour.
  async function retourAuLancement() {
    try {
      if (!native() || !window.Capacitor.Plugins.App) return;
      const r = await window.Capacitor.Plugins.App.getLaunchUrl();
      if (!r || !r.url || r.url.indexOf(RETOUR) !== 0) return;
      if (sessionStorage.getItem("connexion.lue") === r.url) return;
      sessionStorage.setItem("connexion.lue", r.url);
      await poserSession(r.url);
    } catch (e) {}
  }
  // Jeton d'Apple donné à Supabase : le nonce brut part ici, sa version hachée (SHA-256) part chez Apple (module natif).
  // Même e-mail vérifié qu'un compte existant (si on choisit « Partager mon adresse e-mail ») : Supabase rattache Apple à ce compte.
  async function appleNatifConnexion(sb) {
    const brut = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const a = await window.Capacitor.Plugins.AppleConnexion.connecter({ nonce: brut });
    const r = await sb.auth.signInWithIdToken({ provider: "apple", token: a.identityToken, nonce: brut });
    const nom = [a.givenName, a.familyName].filter(Boolean).join(" "); // Apple ne le donne qu'à la toute première connexion
    if (!r.error && nom && r.data && r.data.user && !(r.data.user.user_metadata || {}).full_name) { try { await sb.auth.updateUser({ data: { full_name: nom } }); } catch (e) {} }
    return r;
  }

  /* ---------- envoi des modifications (avec file d'attente hors ligne) ---------- */
  let flushing = null;
  // L'appli peut donner une fonction qui relit la valeur au moment de l'envoi : la file d'attente ne garde alors que le nom
  // de ce qui a changé (avant, chaque recette modifiée hors ligne était recopiée dans le petit stockage du navigateur, ~5 Mo,
  // et tout ce qui dépassait était perdu sans prévenir).
  let reader = null;
  // fields : champs du haut changés (une modification) ; absent = valeur entière. À l'envoi, une modification est appliquée
  // sur la version EN LIGNE, champ par champ : un 2e téléphone pas encore à jour n'efface plus la note ou « Je l'ai faite »
  // posées ailleurs, et ne fait plus revenir une recette supprimée ailleurs.
  function push(key, val, fields) {
    // n : numéro de la modification. Une valeur changée PENDANT un envoi garde son entrée et repart (avant, elle était effacée sans partir).
    // Aucun compte connu sur l'appareil (tout premier lancement, après une déconnexion) : on attend la connexion, comme avant.
    if (!user && !LS.get(lastKey, "")) { ready.then((u) => u && push(key, val)); return; }
    const n = Date.now().toString(36) + "." + (++push.seq);
    const ob = LS.get(okey(), {}), prev = ob[key];
    // champs à envoyer : ceux d'avant + ceux-ci ; une valeur entière en attente le reste
    const f = val !== undefined && Array.isArray(fields) && (!prev || (Array.isArray(prev.f) && !prev.del)) ? [...new Set([...(prev ? prev.f : []), ...fields])] : null;
    ob[key] = val === undefined ? { del: 1, n } : reader ? { s: 1, n } : { v: val, n };
    if (f) { if (!f.length && !prev) return; ob[key].f = f; }
    LS.set(okey(), ob);
    // Session expirée : la file est celle du dernier compte (A). Si un autre compte (B) se connecte ensuite, ces modifications
    // restent dans la file de A et partent quand A se reconnecte : rien ne passe d'un compte à l'autre.
    if (!user) { if (!push.w) { push.w = 1; ready.then((u) => { push.w = 0; if (u) flush(); }); } return; }
    clearTimeout(push.t); push.t = setTimeout(flush, 400);
  }
  push.seq = 0;
  function flush() {
    if (!user) return Promise.resolve();
    if (flushing) { flush.again = true; return flushing; }
    let encore = false;
    flushing = (async () => {
      // session retirée (déconnexion depuis l'autre téléphone, mot de passe changé) : la base répondrait « rien » et
      // une modification passerait pour une recette supprimée ailleurs. On garde la file intacte et on attend.
      try { const { data: s } = await sb.auth.getSession(); if (!s || !s.session || !s.session.user || s.session.user.id !== user.id) return; } catch (e) { return; }
      const ob = LS.get(okey(), {});
      for (const [key, op] of Object.entries(ob)) {
        const path = A + key, col = A + key.slice(0, Math.max(0, key.lastIndexOf("/")));
        let val = op.v;
        if (op.s) { try { val = reader ? await reader(key) : undefined; } catch (e) { break; } }
        // relue absente du téléphone (vidé au changement de compte…) : ce n'est PAS une suppression, on n'efface rien en ligne
        if (!op.del && val === undefined) { const cur = LS.get(okey(), {}); if (JSON.stringify(cur[key]) === JSON.stringify(op)) { delete cur[key]; LS.set(okey(), cur); } continue; }
        const del = !!op.del;
        if (!del && Array.isArray(op.f)) {
          // modification : on repart de la version en ligne et on n'y change que nos champs
          const g = await sb.from("docs").select("data").eq("path", path).abortSignal(delai(45000)).maybeSingle();
          if (g.error) { flush.again = false; return; }
          if (!g.data) { const cur = LS.get(okey(), {}); if (JSON.stringify(cur[key]) === JSON.stringify(op)) { delete cur[key]; LS.set(okey(), cur); } continue; } // supprimée ailleurs : on ne la recrée pas
          const base = g.data.data && typeof g.data.data === "object" ? { ...g.data.data } : {};
          for (const k of op.f) { if (val[k] === undefined) delete base[k]; else base[k] = val[k]; }
          val = base;
        }
        const r = del ? await sb.from("docs").delete().eq("path", path).abortSignal(delai(45000)) : await sb.from("docs").upsert({ owner: user.id, path, col, data: val, updated_at: new Date().toISOString() }).abortSignal(delai(45000));
        if (r.error) { flush.again = false; return; }
        if (!del) try { document.dispatchEvent(new CustomEvent("acct-envoye", { detail: key })); } catch (e) {}
        const cur = LS.get(okey(), {}); if (JSON.stringify(cur[key]) === JSON.stringify(op)) { delete cur[key]; LS.set(okey(), cur); } else if (cur[key]) encore = true;
      }
      // ajouté ou changé pendant l'envoi : on repart pour ces entrées-là
      const reste = LS.get(okey(), {}); if (Object.keys(reste).some((k) => !(k in ob))) encore = true;
    })().finally(() => { flushing = null; if (encore || flush.again) { flush.again = false; setTimeout(flush, 50); } });
    return flushing;
  }
  const delai = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  async function pullAll() {
    // sans session valide, la base renverrait une liste vide : on s'arrête plutôt que de faire croire que tout a été effacé
    const { data: s } = await sb.auth.getSession(); if (!s || !s.session) throw new Error("not_signed_in");
    const out = []; let from = 0; // page par page jusqu'à une page vide
    for (;;) {
      const { data, error } = await sb.from("docs").select("path,data,updated_at").like("path", A + "%").order("path").range(from, from + 999).abortSignal(delai(45000)); // sans réponse du tout, « Réessayer » restait bloqué
      if (error) throw error; out.push(...data.map((r) => ({ key: r.path.slice(A.length), data: r.data, at: r.updated_at }))); if (!data.length) break; from += data.length; // pas « < 1000 » : si la base rend moins de lignes par page, on ne s'arrête pas avant la fin
    }
    return out;
  }
  const pending = () => Object.keys(LS.get(okey(), {}));
  const syncedKey = () => "acct." + C.app + "." + (user ? user.id : "x") + ".synced";

  /* ---------- fichiers (photos) ---------- */
  const fpath = (id) => user.id + "/" + C.app + "/" + id;
  async function putBlob(id, blob) { if (!user) return; const { error } = await sb.storage.from("fichiers").upload(fpath(id), blob, { upsert: true, contentType: blob.type || "application/octet-stream" }); if (error) throw error; }
  async function getBlob(id) { if (!user) return null; const { data, error } = await sb.storage.from("fichiers").download(fpath(id)); return error ? null : data; }
  async function delBlob(id) { if (!user) return; await sb.storage.from("fichiers").remove([fpath(id)]); }
  async function listBlobs() {
    if (!user) return []; const out = []; let offset = 0;
    for (;;) { const { data, error } = await sb.storage.from("fichiers").list(user.id + "/" + C.app, { limit: 1000, offset }); if (error || !data) break; out.push(...data.map((f) => f.name)); if (data.length < 1000) break; offset += 1000; }
    return out;
  }

  /* ---------- écran de connexion ---------- */
  const css = `.ac-ov{position:fixed;inset:0;z-index:2147482000;background:var(--ac-bg,#0E1838);display:flex;align-items:flex-start;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 20px) 20px calc(env(safe-area-inset-bottom,0px) + 20px);font-family:var(--body,system-ui,-apple-system,"Segoe UI",sans-serif);overflow:auto;-webkit-overflow-scrolling:touch}
.ac-card{background:#fff;color:#0A1330;border-radius:18px;padding:24px 20px;width:100%;max-width:380px;margin:auto 0;display:flex;flex-direction:column;gap:12px;box-shadow:0 8px 24px rgba(0,0,0,.25)}
.ac-card img{width:72px;height:72px;border-radius:18px;align-self:center}
.ac-card h1{margin:0;text-align:center;font-size:1.375rem;font-weight:600} .ac-card p{margin:0;color:#4A5270;font-size:1rem;text-align:center;line-height:1.4}
.ac-card label{font-size:.8125rem;font-weight:500;color:#626A87;display:grid;gap:4px}
.ac-card input{font:inherit;font-size:1rem;padding:12px 14px;min-height:48px;border-radius:12px;border:1px solid rgba(10,19,48,.16);background:#F4F5F8;color:#0A1330;width:100%;box-sizing:border-box}
.ac-card button{font:inherit;font-weight:600;min-height:48px;padding:12px 20px;border-radius:12px;border:0;background:var(--ac-acc,#E9B949);box-shadow:inset 0 1px 0 rgba(255,255,255,.3);color:var(--ac-on,#0A1330);cursor:pointer}
.ac-card button.ghost{background:none;box-shadow:none;border:1px solid rgba(10,19,48,.16);font-weight:500;color:#0A1330}
.ac-pw{position:relative;display:block} .ac-pw input{padding-right:92px}
.ac-card button.ac-eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);min-height:40px;padding:6px 12px;background:none;box-shadow:none;font-weight:500;font-size:.8125rem;color:#4A5270}
.ac-card button.soc{display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;box-shadow:none;border:1px solid rgba(10,19,48,.16);color:#0A1330;font-weight:600}
.ac-or{display:flex;align-items:center;gap:10px;color:#4A5270;font-size:.8125rem;margin:2px 0}.ac-or::before,.ac-or::after{content:"";flex:1;height:1px;background:rgba(10,19,48,.12)}
.ac-card button.link{background:none;box-shadow:none;border:0;min-height:0;padding:8px;font-weight:500;font-size:.875rem;color:#4A5270;text-decoration:underline;text-underline-offset:3px}
.ac-card .err{min-height:1.2em;font-size:.875rem;text-align:center;color:#C8352B} .ac-card .err.ok{color:#15803D}
.ac-card h1{font-family:var(--display,inherit)}
.ac-lang{display:flex;gap:4px;justify-content:flex-end;margin:-10px -6px -6px 0}
.ac-card .ac-lang button{min-height:36px;min-width:44px;padding:4px 10px;font-size:.75rem;border-radius:999px;background:none;box-shadow:none;border:1px solid var(--line,rgba(10,19,48,.16));color:inherit}
.ac-card .ac-lang button[aria-pressed="true"]{background:var(--ac-acc,#E9B949);color:var(--ac-on,#0A1330);border-color:transparent}
/* Mijonote : le premier écran reprend les couleurs de l'appli (crème en clair, brun chaud en sombre) au lieu d'un blanc pur */
html[data-theme] .ac-card{background:var(--surface,#fff);color:var(--ink,#0A1330)}
html[data-theme] .ac-card h1{color:var(--ink,#0A1330)}
html[data-theme] .ac-card p,html[data-theme] .ac-card label,html[data-theme] .ac-or,html[data-theme] .ac-card button.link,html[data-theme] .ac-card button.ac-eye{color:var(--muted,#4A5270)}
html[data-theme] .ac-card input{background:var(--bg,#F4F5F8);color:var(--ink,#0A1330);border-color:var(--line,rgba(10,19,48,.16))}
html[data-theme] .ac-card button.ghost{background:var(--surface,#fff);color:var(--ink,#0A1330);border-color:var(--line,rgba(10,19,48,.16))}
html[data-theme] .ac-or::before,html[data-theme] .ac-or::after{background:var(--line,rgba(10,19,48,.12))}
html[data-theme=dark] .ac-ov{background:var(--bg,#171411)}`;
  const st = document.createElement("style"); st.textContent = css; (document.head || document.documentElement).appendChild(st);

  // couleurs de l'appli (sinon : bleu nuit et jaune)
  const colors = (el) => { if (C.bg) el.style.setProperty("--ac-bg", C.bg); if (C.accent) el.style.setProperty("--ac-acc", C.accent); if (C.onAccent) el.style.setProperty("--ac-on", C.onAccent); };
  /* Code reçu par e-mail (6 chiffres) : confirmer l'inscription, se connecter sans mot de passe, ou choisir un nouveau
     mot de passe, sans quitter l'appli. Le même mail garde un lien pour le site ; dans l'appli iPhone / Android, ce lien
     ouvrirait le site (sur invitation) au lieu de l'appli. */
  let codeRecovery = false; // « mot de passe oublié » par code : l'écran du code demande lui-même le nouveau mot de passe
  const isMail = (m) => /.+@.+\..+/.test(m);
  const MAIL_INCOMPLET = () => T("Adresse e-mail incomplète (ex. nom@exemple.fr).", "Incomplete email address (e.g. name@example.com).");
  const tooSoon = (m) => /security purposes|only request this after|rate limit|too many/i.test(m || "");
  const offline = (m) => /network|fetch/i.test(m || "");
  function login() {
    return new Promise((res) => {
      const d = document.createElement("div"); d.className = "ac-ov"; colors(d);
      document.body.appendChild(d); try { window.mesure && mesure("ecran_connexion"); } catch (e) {} 
      const $ = (s) => d.querySelector(s);
      const sayer = () => { const err = $("#ac-err"); return (t, ok) => { err.textContent = t; err.className = "err" + (ok ? " ok" : ""); }; };
      const finish = (u) => { try { localStorage.setItem("td.deja", "1"); } catch (e) {} d.remove(); res(u); };
      let lastMail = "";
      /* Premier écran (reel « onboarding premium ») : un nouveau venu voit « Créer mon compte » en gros bouton et
         « J'ai déjà un compte » en simple lien ; quelqu'un qui s'est déjà connecté sur cet appareil voit « Se connecter ». */
      let mode = (() => { try { return localStorage.getItem("td.deja") || localStorage.getItem("td.auth") ? "in" : "up"; } catch (e) { return "in"; } })();
      // changement de langue (la page se recharge en français) : l'e-mail tapé et l'écran affiché sont repris, jamais le mot de passe
      try { const g = JSON.parse(sessionStorage.getItem("mj.ac") || "null"); sessionStorage.removeItem("mj.ac"); if (g) { lastMail = g.mail || ""; mode = g.mode === "up" ? "up" : "in"; } } catch (e) {}
      function main(msg) {
        const up = mode === "up";
        d.innerHTML = `<div class="ac-card"><div class="ac-lang" role="group" aria-label="Langue / Language">${["fr", "en"].map((l) => `<button type="button" data-aclang="${l}" lang="${l}" aria-pressed="${(EN() ? "en" : "fr") === l}">${l.toUpperCase()}</button>`).join("")}</div>${C.logo ? `<img src="${esc(C.logo)}" alt="">` : ""}<h1>${esc(C.name)}</h1>
        <p>${up ? T("Crée ton compte", "Create your account") : T("Connecte-toi", "Sign in")} ${T("pour retrouver tes données sur tous tes appareils.", "to find your data on all your devices.")}${native() ? "" : T(" Le même compte marche pour toutes les applis.", " The same account works for all the apps.")}</p>
        <div id="ac-soc" style="display:grid;gap:8px"></div>
        <label>${T("E-mail", "Email")}<input id="ac-mail" type="email" autocomplete="username" inputmode="email" autocapitalize="off" value="${esc(lastMail)}"></label>
        <label>${T("Mot de passe", "Password")}<span class="ac-pw"><input id="ac-pass" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="${up ? "new-password" : "current-password"}"><button type="button" class="ac-eye" id="ac-eye" aria-pressed="false" aria-controls="ac-pass">${T("Afficher", "Show")}</button></span></label>${up ? `<p style="font-size:.8125rem;margin:0">${T("10 caractères minimum.", "At least 10 characters.")}</p>` : ""}
        <div class="err" id="ac-err" role="alert"></div>
        ${up ? `<button id="ac-up">${T("Créer mon compte", "Create my account")}</button><button class="link" id="ac-sw">${T("J'ai déjà un compte", "I already have an account")}</button>` : `<button id="ac-in">${T("Se connecter", "Sign in")}</button><button class="link" id="ac-otp">${T("Me connecter sans mot de passe", "Sign in without a password")}</button><button class="link" id="ac-fg">${T("Mot de passe oublié", "Forgot password")}</button><button class="link" id="ac-sw">${T("Créer un compte", "Create an account")}</button>`}${C.privacy ? `<p style="font-size:.8125rem">${T("En créant un compte, tu acceptes", "By creating an account, you accept")} ${C.terms ? `${T("les", "the")} <a href="${esc(EN() && C.termsEn || C.terms)}" target="_blank" rel="noopener" style="color:inherit">${T("conditions d'utilisation", "terms of use")}</a> ${T("et", "and")} ` : ""}${T("la", "the")} <a href="${esc(EN() && C.privacyEn || C.privacy)}" target="_blank" rel="noopener" style="color:inherit">${T("politique de confidentialité", "privacy policy")}</a>. ${T("Il faut avoir 15 ans ou l'accord d'un parent.", "You must be 15 or have a parent's consent.")}</p>` : ""}</div>`;
        const say = sayer();
        if (msg) say(msg, true);
        // un Français dont le téléphone est en anglais (ou l'inverse) change de langue ici ; le choix est gardé comme dans l'appli
        d.querySelectorAll("[data-aclang]").forEach((b) => (b.onclick = () => {
          const l = b.dataset.aclang; if (l === (EN() ? "en" : "fr")) return;
          lastMail = $("#ac-mail").value;
          const pass = $("#ac-pass").value;
          if (l === "fr") try { sessionStorage.setItem("mj.ac", JSON.stringify({ mail: lastMail, mode })); } catch (e) {}
          if (window.setLang) window.setLang(l); else try { localStorage.setItem("lang", JSON.stringify(l)); } catch (e) {}
          main(); $("#ac-pass").value = pass;
        }));
        socialProviders(C.url, C.key).then((ps) => {
          if (!ps.length || !d.isConnected || !$("#ac-soc")) return;
          const box = $("#ac-soc");
          box.innerHTML = ps.map((p) => `<button class="soc" data-p="${p}">${SOC_ICON[p]}${T("Continuer avec", "Continue with")} ${SOC_NAME[p]}</button>`).join("") + `<div class="ac-or">${T("ou avec ton e-mail", "or with your email")}</div>`;
          box.querySelectorAll("[data-p]").forEach((b) => (b.onclick = async () => {
            say(T("Un instant…", "One moment…"), true);
            if (b.dataset.p === "apple" && appleNatif()) {
              try { const r = await appleNatifConnexion(sb); if (r.error) throw r.error; try { window.mesure && mesure("connexion"); } catch (e) {} finish(r.data.user); }
              catch (e) { const m = String((e && (e.code || e.message)) || ""); say(/ANNULE/.test(m) ? "" : offline(m) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Connexion avec Apple impossible pour l'instant.", "Apple sign-in isn't possible right now.")); }
              return;
            }
            if (b.dataset.p === "google" && native()) {
              try { const r = await googleNatif(); if (r.error) throw r.error; try { window.mesure && mesure("connexion"); } catch (e) {} finish(r.data.user); }
              catch (e) { const m = String((e && (e.code || e.message)) || ""); say(/ANNULE/.test(m) ? "" : offline(m) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Connexion avec Google impossible pour l'instant.", "Google sign-in isn't possible right now.")); }
              return;
            }
            const r = await sb.auth.signInWithOAuth({ provider: b.dataset.p, options: { redirectTo: C.link } });
            if (r.error) say(offline(r.error.message) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Connexion avec " + SOC_NAME[b.dataset.p] + " impossible pour l'instant.", SOC_NAME[b.dataset.p] + " sign-in isn't possible right now."));
          }));
        });
        const creds = () => ({ email: $("#ac-mail").value.trim(), password: $("#ac-pass").value });
        const go = async (up) => {
          const { email, password } = creds(); lastMail = email;
          if (!isMail(email)) return say(email ? MAIL_INCOMPLET() : T("Entre ton adresse e-mail.", "Enter your email address."));
          if (password.length < 6 || (up && password.length < 10)) return say(up ? T("Mot de passe : 10 caractères minimum.", "Password: at least 10 characters.") : T("Mot de passe : 6 caractères minimum.", "Password: at least 6 characters."));
          say(T("Un instant…", "One moment…"), true);
          const r = up ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: C.link } }) : await sb.auth.signInWithPassword({ email, password });
          if (r.error) {
            const m = r.error.message || "";
            if (!up && /not confirmed/i.test(m)) { // compte jamais confirmé : on renvoie un code
              const s = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: C.link } });
              if (!s.error || tooSoon(s.error.message)) return codeStep("inscription", email);
            }
            return say(/invalid login/i.test(m) ? T("E-mail ou mot de passe incorrect. Pas sûr de ton mot de passe ? Touche « Me connecter sans mot de passe » : tu recevras un code par e-mail.", "Wrong email or password. Not sure of your password? Tap “Sign in without a password”: you'll get a code by email.") : /already registered|already exists/i.test(m) ? T("Ce compte existe déjà : connecte-toi.", "This account already exists: sign in.") : /confirm/i.test(m) ? T("Confirme d'abord ton e-mail avec le code reçu.", "First confirm your email with the code you received.") : offline(m) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : tooSoon(m) ? T("Trop d'essais à la suite. Attends une minute, puis réessaie.", "Too many tries in a row. Wait a minute, then try again.") : /password/i.test(m) ? T("Ce mot de passe est trop facile à deviner. Choisis-en un autre, plus long ou plus varié.", "This password is too easy to guess. Choose another one, longer or more varied.") : /email/i.test(m) ? T("Cette adresse e-mail n'est pas acceptée. Vérifie-la.", "This email address isn't accepted. Please check it.") : T("Ça n'a pas marché. Réessaie dans un instant.", "It didn't work. Try again in a moment."));
          }
          // adresse déjà inscrite : Supabase ne le dit pas et n'envoie rien
          if (up && r.data.user && Array.isArray(r.data.user.identities) && !r.data.user.identities.length) { mode = "in"; main(); return sayer()(T("Ce compte existe déjà : connecte-toi, ou reçois un code de connexion.", "This account already exists: sign in, or get a sign-in code.")); }
          try { window.mesure && mesure(up ? "compte_cree" : "connexion"); } catch (e) {} 
          if (!r.data.session) return codeStep("inscription", email);
          finish(r.data.user);
        };
        // Envoie un code (connexion sans mot de passe, ou mot de passe oublié) puis passe à l'écran du code
        const sendCode = async (kind) => {
          const { email } = creds(); lastMail = email;
          if (!isMail(email)) { say(email ? MAIL_INCOMPLET() : T("Entre d'abord ton adresse e-mail.", "Enter your email address first.")); $("#ac-mail").focus(); return; }
          say(T("Envoi du code…", "Sending the code…"), true);
          const r = kind === "oubli" ? await sb.auth.resetPasswordForEmail(email, { redirectTo: C.link }) : await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: C.link } });
          if (r.error && !tooSoon(r.error.message)) return say(offline(r.error.message) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Envoi impossible, réessaie dans un moment.", "Couldn't send it, try again in a moment."));
          codeStep(kind, email);
        };
        if (up) $("#ac-up").onclick = () => go(true);
        else { $("#ac-in").onclick = () => go(false); $("#ac-otp").onclick = () => sendCode("connexion"); $("#ac-fg").onclick = () => sendCode("oubli"); }
        $("#ac-sw").onclick = () => { lastMail = $("#ac-mail").value.trim(); mode = up ? "in" : "up"; main(); };
        $("#ac-pass").onkeydown = (e) => { if (e.key === "Enter") go(up); };
        $("#ac-eye").onclick = () => { const p = $("#ac-pass"), show = p.type === "password"; p.type = show ? "text" : "password"; $("#ac-eye").textContent = show ? T("Masquer", "Hide") : T("Afficher", "Show"); $("#ac-eye").setAttribute("aria-pressed", String(show)); p.focus(); };
      }
      // kind : "inscription" (confirmer l'adresse), "connexion" (sans mot de passe) ou "oubli" (nouveau mot de passe)
      function codeStep(kind, email) {
        const oubli = kind === "oubli";
        d.innerHTML = `<div class="ac-card"><h1>${T("Code reçu par e-mail", "Code sent by email")}</h1>
        <p>${T("On vient d'envoyer un code à 6 chiffres à", "We just sent a 6-digit code to")} <b>${esc(email)}</b>. ${oubli ? T("Tape-le, puis choisis ton nouveau mot de passe.", "Enter it, then choose your new password.") : T("Tape-le ici pour continuer.", "Enter it here to continue.")} ${T("Regarde aussi dans les indésirables.", "Check your spam folder too.")}</p>
        <label>Code<input id="ac-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" autocapitalize="off"></label>
        ${oubli ? `<label>${T("Nouveau mot de passe (10 caractères minimum)", "New password (at least 10 characters)")}<span class="ac-pw"><input id="ac-np" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="new-password"><button type="button" class="ac-eye" id="ac-eye" aria-pressed="false" aria-controls="ac-np">${T("Afficher", "Show")}</button></span></label>` : ""}
        <div class="err" id="ac-err" role="alert"></div>
        <button id="ac-ok">${T("Valider", "Confirm")}</button><button class="link" id="ac-again">${T("Renvoyer le code", "Resend the code")}</button><button class="link" id="ac-back">${T("Retour", "Back")}</button></div>`;
        const say = sayer(), code = $("#ac-code"), np = $("#ac-np"); setTimeout(() => code.focus(), 100);
        const ok = async () => {
          const token = code.value.replace(/\D/g, "");
          if (token.length < 6) return say(T("Entre le code à 6 chiffres reçu par e-mail.", "Enter the 6-digit code you got by email."));
          if (oubli && np.value.length < 10) return say(T("Nouveau mot de passe : 10 caractères minimum.", "New password: at least 10 characters."));
          say(T("Un instant…", "One moment…"), true);
          if (oubli) codeRecovery = true;
          let r = await sb.auth.verifyOtp({ email, token, type: oubli ? "recovery" : "email" });
          if (r.error && kind === "inscription") r = await sb.auth.verifyOtp({ email, token, type: "signup" });
          if (r.error) { codeRecovery = false; return say(offline(r.error.message) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Code incorrect ou expiré. Vérifie-le, ou demande un nouveau code.", "Wrong or expired code. Check it, or ask for a new one.")); }
          try { window.mesure && mesure(kind === "inscription" ? "compte_confirme" : "connexion"); } catch (e) {} 
          if (oubli) {
            const u = await sb.auth.updateUser({ password: np.value }); codeRecovery = false;
            if (u.error) { say(T("Tu es connecté. Ce mot de passe n'a pas été accepté : tu pourras le changer dans Mon compte.", "You're signed in. That password wasn't accepted: you can change it in My account.")); setTimeout(() => finish(r.data.user), 2500); return; }
          }
          finish(r.data.user);
        };
        $("#ac-ok").onclick = ok;
        code.onkeydown = (e) => { if (e.key === "Enter") (np ? np.focus() : ok()); };
        code.oninput = () => { const t = code.value.replace(/\D/g, ""); if (t.length === 6 && !np) ok(); };
        if (np) {
          np.onkeydown = (e) => { if (e.key === "Enter") ok(); };
          $("#ac-eye").onclick = () => { const show = np.type === "password"; np.type = show ? "text" : "password"; $("#ac-eye").textContent = show ? T("Masquer", "Hide") : T("Afficher", "Show"); $("#ac-eye").setAttribute("aria-pressed", String(show)); np.focus(); };
        }
        $("#ac-again").onclick = async () => {
          say(T("Envoi d'un nouveau code…", "Sending a new code…"), true);
          const r = kind === "oubli" ? await sb.auth.resetPasswordForEmail(email, { redirectTo: C.link })
            : kind === "inscription" ? await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: C.link } })
            : await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: C.link } });
          say(!r.error ? T("Nouveau code envoyé.", "New code sent.") : tooSoon(r.error.message) ? T("Attends une minute avant de redemander un code.", "Wait a minute before asking for another code.") : T("Envoi impossible, réessaie dans un moment.", "Couldn't send it, try again in a moment."), !r.error);
        };
        $("#ac-back").onclick = () => main();
      }
      let supprime = false; try { supprime = !!sessionStorage.getItem("td.supprime"); sessionStorage.removeItem("td.supprime"); } catch (e) {}
      main(supprime ? T("Ton compte est supprimé.", "Your account has been deleted.") : "");
    });
  }
  // lien « nouveau mot de passe » reçu par e-mail
  // (avant : une petite fenêtre système « prompt », peu claire et absente de certaines applis emballées)
  function newPassword() {
    const d = document.createElement("div"); d.className = "ac-ov"; colors(d);
    d.innerHTML = `<div class="ac-card"><h1>${T("Nouveau mot de passe", "New password")}</h1><p>${T("Choisis un mot de passe d'au moins 10 caractères.", "Choose a password of at least 10 characters.")}</p>
      <label>${T("Nouveau mot de passe", "New password")}<input id="ac-np" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="new-password"></label>
      <div class="err" id="ac-err" role="alert"></div><button id="ac-ok">${T("Enregistrer", "Save")}</button><button class="link" id="ac-x">${T("Plus tard", "Later")}</button></div>`;
    document.body.appendChild(d);
    const err = d.querySelector("#ac-err"), inp = d.querySelector("#ac-np"); setTimeout(() => inp.focus(), 100);
    d.querySelector("#ac-x").onclick = () => d.remove();
    const go = async () => {
      if (inp.value.length < 10) { err.className = "err"; err.textContent = T("10 caractères minimum.", "At least 10 characters."); return; }
      err.className = "err ok"; err.textContent = T("Un instant…", "One moment…");
      const r = await sb.auth.updateUser({ password: inp.value });
      if (r.error) { err.className = "err"; err.textContent = T("Impossible de changer le mot de passe. Réessaie.", "Couldn't change the password. Try again."); return; }
      err.textContent = T("Mot de passe changé ✓", "Password changed ✓"); setTimeout(() => d.remove(), 1200);
    };
    d.querySelector("#ac-ok").onclick = go; inp.onkeydown = (e) => { if (e.key === "Enter") go(); };
  }
  sb.auth.onAuthStateChange((ev) => {
    if (ev !== "PASSWORD_RECOVERY" || codeRecovery) return;
    const show = () => setTimeout(newPassword, 300);
    if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
  });

  async function start() {
    await retourAuLancement();
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
    if (!user) user = await login();
    // Un AUTRE compte se connecte alors que le précédent n'a pas fait « Se déconnecter » (session refusée, compte supprimé
    // ailleurs) : les données du précédent ne doivent ni s'afficher ni partir dans ce compte (3e jugement du 24/12/2026).
    const prev = LS.get(lastKey, "");
    if (user && prev && prev !== user.id && typeof window.AcctAutreCompte === "function") {
      // le dernier compte n'est changé qu'une fois le téléphone vidé ; si le vidage échoue, on se déconnecte ici
      // et l'écran de connexion revient (le vidage sera retenté), plutôt que de mélanger les deux comptes
      // les modifications de l'ancien compte pas encore parties sont recopiées dans SA file avant le vidage (elles partiront
      // quand il se reconnectera) ; si c'est trop gros pour le stockage, elles sont abandonnées plutôt que mal envoyées
      try {
        const pk = "acct." + C.app + "." + prev + ".outbox", pob = LS.get(pk, {});
        for (const [k, op] of Object.entries(pob)) if (op && op.s) { let v; try { v = reader ? await reader(k) : undefined; } catch (e) {} if (v === undefined) delete pob[k]; else pob[k] = { v, n: op.n, ...(Array.isArray(op.f) ? { f: op.f } : {}) }; }
        try { localStorage.setItem(pk, JSON.stringify(pob)); } catch (e) { for (const k of Object.keys(pob)) if (pob[k].v !== undefined) delete pob[k]; LS.set(pk, pob); }
      } catch (e) {}
      let ok = false; try { await window.AcctAutreCompte(); ok = true; } catch (e) {}
      if (ok) LS.set(lastKey, user.id); else { try { await sb.auth.signOut({ scope: "local" }); } catch (e) {} }
      location.reload(); return;
    }
    if (user) { LS.set(lastKey, user.id); }
    readyRes(user);
  }
  async function signOut(clearLocal) { LS.set(lastKey, undefined); try { await sb.auth.signOut(); } catch (e) {} if (clearLocal) await clearLocal(); location.reload(); }

  /* ---------- suppression du compte (RGPD) ----------
     Le compte est commun à toutes les applis : on efface d'abord tous les fichiers de la personne
     (sauvegardes de toutes les applis, partages Mijonote, envois des proches, photos du carnet de famille),
     puis la fonction delete_my_account supprime le compte et, en cascade, toutes ses lignes en base. */
  async function wipeDir(bucket, prefix) {
    const st = sb.storage.from(bucket);
    for (let guard = 0; guard < 50; guard++) {
      const { data, error } = await st.list(prefix, { limit: 1000 });
      if (error && /not.?found/i.test(error.message || "")) return; // dossier qui n'existe pas (ou plus) : rien à effacer
      if (error) throw new Error(error.message || "fichiers"); // sinon le compte partait en laissant des fichiers en ligne (30/12/2026)
      if (!data || !data.length) return;
      const files = data.filter((f) => f.id).map((f) => prefix + "/" + f.name);
      for (const d of data.filter((f) => !f.id)) await wipeDir(bucket, prefix + "/" + d.name);
      if (!files.length) return;
      const { error: rmErr } = await st.remove(files);
      if (rmErr) throw new Error(rmErr.message || "fichiers");
    }
  }
  /* Compte créé avec « Continuer avec Apple » : avant de le supprimer, Apple demande de couper le lien (règle 5.1.1(v)).
     L'iPhone redemande un code à Apple (une touche) et la fonction « apple-revoque » le fait révoquer. Si ça échoue, la suppression continue. */
  async function appleRevoque() {
    try {
      const prov = (user && user.app_metadata && user.app_metadata.providers) || [];
      if (prov.indexOf("apple") < 0 || !(appleNatif())) return;
      const a = await window.Capacitor.Plugins.AppleConnexion.connecter({});
      if (a && a.authorizationCode) await sb.functions.invoke("apple-revoque", { body: { code: a.authorizationCode } });
    } catch (e) {}
  }
  async function deleteAccount(clearLocal) {
    if (!user) throw new Error("Pas connecté");
    await appleRevoque();
    // un 2e essai en cas d'erreur passagère ; si ça échoue encore, rien n'est supprimé et la personne peut réessayer
    const vider = async (b, p) => { try { await wipeDir(b, p); } catch (e) { await new Promise((ok) => setTimeout(ok, 1500)); await wipeDir(b, p); } };
    await vider("fichiers", user.id);
    await vider("mj-public", user.id);
    await vider("mj-envois", user.id);
    await vider("gf-photos", user.id); // photos Cozy Spots, même compte
    const { data: fams, error: famErr } = await sb.from("mj_membres").select("famille").eq("membre", user.id);
    if (famErr) throw new Error(famErr.message || "famille");
    for (const f of fams || []) await vider("mj-famille", f.famille + "/" + user.id);
    const { error } = await sb.rpc("delete_my_account");
    if (error) throw new Error(error.message);
    LS.set(lastKey, undefined);
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    try { localStorage.removeItem("td.auth"); } catch (e) {}
    if (clearLocal) await clearLocal();
    try { sessionStorage.setItem("td.supprime", "1"); } catch (e) {} // dit sur l'écran de connexion, après le rechargement
    location.reload();
  }

  // « Mon compte » (compte.js, le même écran dans Jobello, Cozy Spots et Repz) : mot de passe, adresse e-mail, changer de compte.
  function manage(o) {
    if (!user || !window.Compte) return false;
    window.Compte.open(Object.assign({ sb, minLen: 10, email: user.email, app: C.name, shared: !native() && C.shared !== false, link: C.link, accent: C.accent, onAccent: C.onAccent }, o || {}));
    return true;
  }

  window.Account = {
    ready, push, flush, pullAll, pending, putBlob, getBlob, delBlob, listBlobs, signOut, deleteAccount, manage, sb,
    setReader: (fn) => { reader = fn; },
    get user() { return user; },
    isFirstSync: () => !LS.get(syncedKey(), false), markSynced: () => LS.set(syncedKey(), true),
  };
  const go = () => { if (window.Gate && !window.Gate.allowed()) document.addEventListener("gate-open", start, { once: true }); else start(); };
  if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
  addEventListener("online", () => flush());
})();
