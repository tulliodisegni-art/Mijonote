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
  let user = null, readyRes;
  const ready = new Promise((r) => (readyRes = r));
  const LS = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const okey = () => "acct." + C.app + "." + (user ? user.id : "x") + ".outbox";
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  /* ---------- envoi des modifications (avec file d'attente hors ligne) ---------- */
  let flushing = null;
  // L'appli peut donner une fonction qui relit la valeur au moment de l'envoi : la file d'attente ne garde alors que le nom
  // de ce qui a changé (avant, chaque recette modifiée hors ligne était recopiée dans le petit stockage du navigateur, ~5 Mo,
  // et tout ce qui dépassait était perdu sans prévenir).
  let reader = null;
  function push(key, val) {
    if (!user) { ready.then((u) => u && push(key, val)); return; }
    const ob = LS.get(okey(), {}); ob[key] = val === undefined ? { del: 1 } : reader ? { s: 1 } : { v: val }; LS.set(okey(), ob);
    clearTimeout(push.t); push.t = setTimeout(flush, 400);
  }
  function flush() {
    if (!user || flushing) return flushing || Promise.resolve();
    flushing = (async () => {
      const ob = LS.get(okey(), {});
      for (const [key, op] of Object.entries(ob)) {
        const path = A + key, col = A + key.slice(0, Math.max(0, key.lastIndexOf("/")));
        let val = op.v;
        if (op.s) { try { val = reader ? await reader(key) : undefined; } catch (e) { break; } }
        const del = op.del || val === undefined;
        const r = del ? await sb.from("docs").delete().eq("path", path) : await sb.from("docs").upsert({ owner: user.id, path, col, data: val, updated_at: new Date().toISOString() });
        if (r.error) break;
        const cur = LS.get(okey(), {}); if (JSON.stringify(cur[key]) === JSON.stringify(op)) { delete cur[key]; LS.set(okey(), cur); }
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }
  async function pullAll() {
    // sans session valide, la base renverrait une liste vide : on s'arrête plutôt que de faire croire que tout a été effacé
    const { data: s } = await sb.auth.getSession(); if (!s || !s.session) throw new Error("not_signed_in");
    const out = []; let from = 0;
    for (;;) {
      const { data, error } = await sb.from("docs").select("path,data,updated_at").like("path", A + "%").range(from, from + 999);
      if (error) throw error; out.push(...data.map((r) => ({ key: r.path.slice(A.length), data: r.data, at: r.updated_at }))); if (data.length < 1000) break; from += 1000;
    }
    return out;
  }
  const pending = () => Object.keys(LS.get(okey(), {}));
  const syncedKey = () => "acct." + C.app + "." + (user ? user.id : "x") + ".synced";

  /* ---------- fichiers (photos) ---------- */
  const fpath = (id) => user.id + "/" + C.app + "/" + id;
  async function putBlob(id, blob) { if (!user) return; await sb.storage.from("fichiers").upload(fpath(id), blob, { upsert: true, contentType: blob.type || "application/octet-stream" }); }
  async function getBlob(id) { if (!user) return null; const { data, error } = await sb.storage.from("fichiers").download(fpath(id)); return error ? null : data; }
  async function delBlob(id) { if (!user) return; await sb.storage.from("fichiers").remove([fpath(id)]); }
  async function listBlobs() {
    if (!user) return []; const out = []; let offset = 0;
    for (;;) { const { data, error } = await sb.storage.from("fichiers").list(user.id + "/" + C.app, { limit: 1000, offset }); if (error || !data) break; out.push(...data.map((f) => f.name)); if (data.length < 1000) break; offset += 1000; }
    return out;
  }

  /* ---------- écran de connexion ---------- */
  const css = `.ac-ov{position:fixed;inset:0;z-index:2147482000;background:var(--ac-bg,#0E1838);display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;overflow:auto}
.ac-card{background:#fff;color:#0A1330;border-radius:20px;padding:24px 20px;width:100%;max-width:380px;display:flex;flex-direction:column;gap:12px;box-shadow:0 8px 24px rgba(0,0,0,.25)}
.ac-card img{width:72px;height:72px;border-radius:18px;align-self:center}
.ac-card h1{margin:0;text-align:center;font-size:1.5rem;font-weight:600} .ac-card p{margin:0;color:#4A5270;font-size:.9375rem;text-align:center;line-height:1.4}
.ac-card label{font-size:.8125rem;font-weight:500;color:#626A87;display:grid;gap:4px}
.ac-card input{font:inherit;font-size:1rem;padding:12px 14px;min-height:48px;border-radius:10px;border:1px solid rgba(10,19,48,.16);background:#F4F5F8;color:#0A1330;width:100%;box-sizing:border-box}
.ac-card button{font:inherit;font-weight:600;min-height:48px;padding:12px 20px;border-radius:12px;border:0;background:var(--ac-acc,#E9B949);box-shadow:inset 0 1px 0 rgba(255,255,255,.3);color:var(--ac-on,#0A1330);cursor:pointer}
.ac-card button.ghost{background:none;box-shadow:none;border:1px solid rgba(10,19,48,.16);font-weight:500}
.ac-card button.link{background:none;box-shadow:none;border:0;min-height:0;padding:8px;font-weight:500;font-size:.875rem;color:#4A5270;text-decoration:underline;text-underline-offset:3px}
.ac-card .err{min-height:1.2em;font-size:.88rem;text-align:center;color:#C8352B} .ac-card .err.ok{color:#15803D}`;
  const st = document.createElement("style"); st.textContent = css; (document.head || document.documentElement).appendChild(st);

  // couleurs de l'appli (sinon : bleu nuit et jaune)
  const colors = (el) => { if (C.bg) el.style.setProperty("--ac-bg", C.bg); if (C.accent) el.style.setProperty("--ac-acc", C.accent); if (C.onAccent) el.style.setProperty("--ac-on", C.onAccent); };
  function login() {
    return new Promise((res) => {
      const d = document.createElement("div"); d.className = "ac-ov"; colors(d);
      d.innerHTML = `<div class="ac-card">${C.logo ? `<img src="${esc(C.logo)}" alt="">` : ""}<h1>${esc(C.name)}</h1>
        <p>Connecte-toi pour retrouver tes données sur tous tes appareils. Le même compte marche pour toutes les applis.</p>
        <label>E-mail<input id="ac-mail" type="email" autocomplete="username" inputmode="email" autocapitalize="off"></label>
        <label>Mot de passe<input id="ac-pass" type="password" autocomplete="current-password"></label>
        <div class="err" id="ac-err" role="alert"></div>
        <button id="ac-in">Se connecter</button><button class="ghost" id="ac-up">Créer mon compte</button><button class="link" id="ac-fg">Mot de passe oublié</button>${C.privacy ? `<p style="font-size:.8rem">En créant un compte, tu acceptes ${C.terms ? `les <a href="${esc(C.terms)}" target="_blank" rel="noopener" style="color:inherit">conditions d'utilisation</a> et ` : ""}la <a href="${esc(C.privacy)}" target="_blank" rel="noopener" style="color:inherit">politique de confidentialité</a>. Il faut avoir 15 ans ou l'accord d'un parent.</p>` : ""}</div>`;
      document.body.appendChild(d); try { window.mesure && mesure("ecran_connexion"); } catch (e) {} 
      const $ = (s) => d.querySelector(s), err = $("#ac-err");
      const say = (t, ok) => { err.textContent = t; err.className = "err" + (ok ? " ok" : ""); };
      const creds = () => ({ email: $("#ac-mail").value.trim(), password: $("#ac-pass").value });
      const go = async (up) => {
        const { email, password } = creds();
        if (!/.+@.+\..+/.test(email)) return say("Entre ton adresse e-mail.");
        if (password.length < 6 || (up && password.length < 10)) return say(up ? "Mot de passe : 10 caractères minimum." : "Mot de passe : 6 caractères minimum.");
        say("Un instant…", true);
        const r = up ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: C.link } }) : await sb.auth.signInWithPassword({ email, password });
        if (r.error) {
          const m = r.error.message || "";
          return say(/invalid login/i.test(m) ? "E-mail ou mot de passe incorrect." : /already registered|already exists/i.test(m) ? "Ce compte existe déjà : connecte-toi." : /confirm/i.test(m) ? "Confirme d'abord ton e-mail avec le lien reçu." : /network|fetch/i.test(m) ? "Pas de connexion. Réessaie avec du réseau." : m);
        }
        try { window.mesure && mesure(up ? "compte_cree" : "connexion"); } catch (e) {} 
        if (!r.data.session) return say("Compte créé : ouvre le lien reçu par e-mail, puis connecte-toi ici.", true);
        d.remove(); res(r.data.user);
      };
      $("#ac-in").onclick = () => go(false); $("#ac-up").onclick = () => go(true);
      $("#ac-pass").onkeydown = (e) => { if (e.key === "Enter") go(false); };
      $("#ac-fg").onclick = async () => {
        const { email } = creds(); if (!/.+@.+\..+/.test(email)) return say("Entre d'abord ton adresse e-mail.");
        const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: C.link });
        say(r.error ? "Envoi impossible, réessaie." : "E-mail envoyé : suis le lien pour choisir un nouveau mot de passe.", !r.error);
      };
    });
  }
  // lien « nouveau mot de passe » reçu par e-mail
  // (avant : une petite fenêtre système « prompt », peu claire et absente de certaines applis emballées)
  function newPassword() {
    const d = document.createElement("div"); d.className = "ac-ov"; colors(d);
    d.innerHTML = `<div class="ac-card"><h1>Nouveau mot de passe</h1><p>Choisis un mot de passe d'au moins 10 caractères.</p>
      <label>Nouveau mot de passe<input id="ac-np" type="password" autocomplete="new-password"></label>
      <div class="err" id="ac-err" role="alert"></div><button id="ac-ok">Enregistrer</button><button class="link" id="ac-x">Plus tard</button></div>`;
    document.body.appendChild(d);
    const err = d.querySelector("#ac-err"), inp = d.querySelector("#ac-np"); setTimeout(() => inp.focus(), 100);
    d.querySelector("#ac-x").onclick = () => d.remove();
    const go = async () => {
      if (inp.value.length < 10) { err.className = "err"; err.textContent = "10 caractères minimum."; return; }
      err.className = "err ok"; err.textContent = "Un instant…";
      const r = await sb.auth.updateUser({ password: inp.value });
      if (r.error) { err.className = "err"; err.textContent = "Impossible de changer le mot de passe. Réessaie."; return; }
      err.textContent = "Mot de passe changé ✓"; setTimeout(() => d.remove(), 1200);
    };
    d.querySelector("#ac-ok").onclick = go; inp.onkeydown = (e) => { if (e.key === "Enter") go(); };
  }
  sb.auth.onAuthStateChange((ev) => {
    if (ev !== "PASSWORD_RECOVERY") return;
    const show = () => setTimeout(newPassword, 300);
    if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
  });

  async function start() {
    const { data } = await sb.auth.getSession();
    user = data.session?.user || null;
    if (!user) user = await login();
    readyRes(user);
  }
  async function signOut(clearLocal) { try { await sb.auth.signOut(); } catch (e) {} if (clearLocal) await clearLocal(); location.reload(); }

  /* ---------- suppression du compte (RGPD) ----------
     Le compte est commun à toutes les applis : on efface d'abord tous les fichiers de la personne
     (sauvegardes de toutes les applis, partages Mijonote, envois des proches, photos du carnet de famille),
     puis la fonction delete_my_account supprime le compte et, en cascade, toutes ses lignes en base. */
  async function wipeDir(bucket, prefix) {
    const st = sb.storage.from(bucket);
    for (let guard = 0; guard < 50; guard++) {
      const { data, error } = await st.list(prefix, { limit: 1000 });
      if (error || !data || !data.length) return;
      const files = data.filter((f) => f.id).map((f) => prefix + "/" + f.name);
      for (const d of data.filter((f) => !f.id)) await wipeDir(bucket, prefix + "/" + d.name);
      if (!files.length) return;
      const { error: rmErr } = await st.remove(files);
      if (rmErr) return;
    }
  }
  async function deleteAccount(clearLocal) {
    if (!user) throw new Error("Pas connecté");
    await wipeDir("fichiers", user.id);
    await wipeDir("mj-public", user.id);
    await wipeDir("mj-envois", user.id);
    try {
      const { data: fams } = await sb.from("mj_membres").select("famille").eq("membre", user.id);
      for (const f of fams || []) await wipeDir("mj-famille", f.famille + "/" + user.id);
    } catch (e) {}
    const { error } = await sb.rpc("delete_my_account");
    if (error) throw new Error(error.message);
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    try { localStorage.removeItem("td.auth"); } catch (e) {}
    if (clearLocal) await clearLocal();
    location.reload();
  }

  window.Account = {
    ready, push, flush, pullAll, pending, putBlob, getBlob, delBlob, listBlobs, signOut, deleteAccount, sb,
    setReader: (fn) => { reader = fn; },
    get user() { return user; },
    isFirstSync: () => !LS.get(syncedKey(), false), markSynced: () => LS.set(syncedKey(), true),
  };
  const go = () => { if (window.Gate && !window.Gate.allowed()) document.addEventListener("gate-open", start, { once: true }); else start(); };
  if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
  addEventListener("online", () => flush());
})();
