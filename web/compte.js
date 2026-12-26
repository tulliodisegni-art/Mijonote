/* « Mon compte » : le même écran dans Jobello, Cozy Spots, Mijonote et Repz (fichier identique dans les quatre dépôts).
   Changer de mot de passe, changer d'adresse e-mail, changer de compte, se déconnecter, supprimer son compte,
   et choisir un nouveau mot de passe après le lien « Mot de passe oublié ».
   Utilisation : Compte.open({ sb, email, app, shared, link, signOut, deleteAccount, minLen })
     sb            : client Supabase de l'appli (déjà connecté)
     email         : adresse du compte connecté
     app           : nom de l'appli affiché
     shared        : true si le compte sert aussi aux autres applis (Jobello, Cozy Spots, Mijonote, Repz)
     link          : adresse où renvoient les liens reçus par e-mail
     signOut       : fonction de l'appli qui déconnecte, nettoie l'appareil et recharge (l'écran de connexion revient)
     deleteAccount : facultatif, fonction de l'appli qui supprime le compte (elle pose ses propres questions)
   Compte.recovery(sb, { minLen }) : écran « Nouveau mot de passe » (à appeler sur l'événement PASSWORD_RECOVERY). */
(function () {
  if (window.Compte) return;
  // Anglais quand l'appli est en anglais (<html lang="en">), sinon français.
  const T = (fr, en) => (/^en/i.test(document.documentElement.lang || "") ? en : fr);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const css = `.cpt-ov{position:fixed;inset:0;z-index:2147482500;background:rgba(10,14,24,.55);display:flex;align-items:flex-start;justify-content:center;padding:calc(16px + env(safe-area-inset-top)) 12px calc(24px + env(safe-area-inset-bottom));overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;font:1rem/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;box-sizing:border-box}
.cpt-card{margin:auto 0;background:#fff;color:#141824;border-radius:18px;padding:22px 18px;width:100%;max-width:400px;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.cpt-card *{box-sizing:border-box}
.cpt-card h1{margin:0;font-size:1.375rem;font-weight:700;text-align:center}
.cpt-card h2{margin:10px 0 0;font-size:1rem;font-weight:700}
.cpt-card p{margin:0;color:#5a6172;font-size:.875rem;line-height:1.4}
.cpt-who{text-align:center;background:#f3f4f7;border-radius:12px;padding:12px}
.cpt-who b{display:block;color:#141824;font-size:1rem;word-break:break-all}
.cpt-card label{display:grid;gap:4px;font-size:.8125rem;font-weight:600;color:#5a6172}
.cpt-card input{font:inherit;font-size:1rem;padding:12px 14px;min-height:48px;border-radius:12px;border:1px solid rgba(20,24,36,.16);background:#f6f7f9;color:#141824;width:100%}
.cpt-pw{position:relative;display:block}.cpt-pw input{padding-right:92px}
.cpt-card button{font:inherit;font-weight:600;min-height:48px;padding:10px 18px;border-radius:12px;border:0;cursor:pointer;background:var(--cpt-acc,#141824);color:var(--cpt-on,#fff)}
.cpt-card button.ghost{background:none;color:inherit;border:1px solid rgba(20,24,36,.18);font-weight:600}
.cpt-card button.danger{background:none;color:#c0392b;border:1px solid #f0c4bd}
.cpt-card button.link{background:none;color:#5a6172;min-height:36px;padding:4px;font-weight:500;font-size:.875rem;text-decoration:underline;text-underline-offset:3px}
.cpt-card button.eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);min-height:40px;padding:6px 12px;background:none;color:#5a6172;font-weight:500;font-size:.8125rem}
.cpt-card button:disabled{opacity:.6}
.cpt-msg{min-height:1.2em;font-size:.875rem;color:#c0392b}.cpt-msg.ok{color:#1e8c6e}
.cpt-sep{height:1px;background:rgba(20,24,36,.1);margin:6px 0}
.cpt-row{display:grid;gap:8px}
@media (prefers-color-scheme:dark){.cpt-card{background:#181c26;color:#eef0f5}.cpt-who{background:#222735}.cpt-who b{color:#eef0f5}.cpt-card p,.cpt-card label,.cpt-card button.link,.cpt-card button.eye{color:#a8afc0}.cpt-card input{background:#222735;border-color:#323a4d;color:#eef0f5}.cpt-card button.ghost{border-color:#3a4256}.cpt-sep{background:#2c3242}}
/* Mijonote (html[data-theme]) : « Mon compte » reprend les couleurs de l'appli, en clair comme en sombre, au lieu du gris-bleu */
html[data-theme] .cpt-card{background:var(--surface,#fff);color:var(--ink,#141824);font-family:var(--body,inherit)}
html[data-theme] .cpt-card h1{font-family:var(--display,inherit)}
html[data-theme] .cpt-who,html[data-theme] .cpt-card input{background:var(--bg,#f6f7f9);color:var(--ink,#141824);border-color:var(--line,rgba(20,24,36,.16))}
html[data-theme] .cpt-who b{color:var(--ink,#141824)}
html[data-theme] .cpt-card p,html[data-theme] .cpt-card label,html[data-theme] .cpt-card button.link,html[data-theme] .cpt-card button.eye{color:var(--muted,#5a6172)}
html[data-theme] .cpt-card button.ghost{border-color:var(--line,rgba(20,24,36,.18))}
html[data-theme] .cpt-sep{background:var(--line,rgba(20,24,36,.1))}`;
  const st = document.createElement("style"); st.textContent = css; (document.head || document.documentElement).appendChild(st);

  const pw = (id, label, ac) => `<label>${label}<span class="cpt-pw"><input id="${id}" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="${ac}"><button type="button" class="eye" data-eye="${id}">${T("Afficher", "Show")}</button></span></label>`;
  function sheet(html, onClose) {
    const d = document.createElement("div"); d.className = "cpt-ov"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true");
    d.innerHTML = `<div class="cpt-card">${html}</div>`;
    document.body.appendChild(d);
    const close = () => { d.remove(); document.removeEventListener("keydown", key); onClose && onClose(); };
    const key = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", key);
    d.addEventListener("click", (e) => { if (e.target === d) close(); const b = e.target.closest("[data-eye]"); if (b) { const i = d.querySelector("#" + b.dataset.eye), show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? T("Masquer", "Hide") : T("Afficher", "Show"); } });
    return { d, $: (s) => d.querySelector(s), close };
  }
  const say = (el, t, ok) => { el.textContent = t; el.className = "cpt-msg" + (ok ? " ok" : ""); };
  const net = (m) => /network|fetch|load failed/i.test(m || "");

  function open(o) {
    if (!o || !o.sb || document.querySelector(".cpt-ov")) return;
    const min = o.minLen || 6, sb = o.sb, email = o.email || "";
    if (o.accent) document.documentElement.style.setProperty("--cpt-acc", o.accent);
    if (o.onAccent) document.documentElement.style.setProperty("--cpt-on", o.onAccent);
    const others = ["Jobello", "Cozy Spots", "Mijonote", "Repz"].filter((n) => n !== o.app).join(", ");
    const { $, close } = sheet(`<h1>${T("Mon compte", "My account")}</h1>
      <div class="cpt-who"><p>${T("Connecté avec", "Signed in as")}</p><b>${esc(email)}</b>${o.shared ? `<p style="margin-top:6px">${T("Le même compte sert aussi pour", "The same account is also used for")} ${esc(others)}.</p>` : ""}</div>

      <h2>${T("Changer mon mot de passe", "Change my password")}</h2>
      ${pw("cpt-cur", T("Mot de passe actuel", "Current password"), "current-password")}
      ${pw("cpt-new", T("Nouveau mot de passe (" + min + " caractères minimum)", "New password (at least " + min + " characters)"), "new-password")}
      <div class="cpt-msg" id="cpt-pwmsg" role="alert"></div>
      <button id="cpt-pwok">${T("Changer le mot de passe", "Change password")}</button>
      <button class="link" id="cpt-forgot">${T("Je ne connais plus mon mot de passe actuel", "I don't know my current password")}</button>

      <div class="cpt-sep"></div>
      <h2>${T("Changer d'adresse e-mail", "Change email address")}</h2>
      <label>${T("Nouvelle adresse", "New address")}<input id="cpt-mail" type="email" inputmode="email" autocapitalize="off" autocomplete="email"></label>
      <div class="cpt-msg" id="cpt-mailmsg" role="alert"></div>
      <button class="ghost" id="cpt-mailok">${T("Changer l'adresse", "Change address")}</button>

      <div class="cpt-sep"></div>
      <div class="cpt-row">
        <button class="ghost" id="cpt-switch">${T("Changer de compte", "Switch account")}</button>
        <button class="ghost" id="cpt-out">${T("Se déconnecter", "Sign out")}</button>
        ${o.deleteAccount ? `<button class="danger" id="cpt-del">${T("Supprimer mon compte", "Delete my account")}</button>` : ""}
        <button class="link" id="cpt-close">${T("Fermer", "Close")}</button>
      </div>`);

    const pmsg = $("#cpt-pwmsg");
    $("#cpt-pwok").onclick = async () => {
      const cur = $("#cpt-cur").value, nw = $("#cpt-new").value;
      if (!cur) return say(pmsg, T("Entre ton mot de passe actuel.", "Enter your current password."));
      if (nw.length < min) return say(pmsg, T("Nouveau mot de passe : " + min + " caractères minimum.", "New password: at least " + min + " characters."));
      if (nw === cur) return say(pmsg, T("Le nouveau mot de passe est le même que l'actuel.", "The new password is the same as the current one."));
      const b = $("#cpt-pwok"); b.disabled = true; say(pmsg, T("Un instant…", "One moment…"), true);
      try {
        const chk = await sb.auth.signInWithPassword({ email, password: cur });
        if (chk.error) return say(pmsg, net(chk.error.message) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Mot de passe actuel incorrect.", "Current password is wrong."));
        const r = await sb.auth.updateUser({ password: nw });
        if (r.error) return say(pmsg, /weak|short|least/i.test(r.error.message) ? T("Mot de passe trop simple, choisis-en un plus long.", "Password too simple, choose a longer one.") : /same|different/i.test(r.error.message) ? T("Le nouveau mot de passe doit être différent.", "The new password must be different.") : T("Impossible de changer le mot de passe : ", "Couldn't change the password: ") + r.error.message);
        $("#cpt-cur").value = ""; $("#cpt-new").value = "";
        say(pmsg, T("C'est fait : utilise ce nouveau mot de passe", "Done: use this new password") + (o.shared ? T(" dans toutes les applis.", " in all the apps.") : "."), true);
      } finally { b.disabled = false; }
    };
    $("#cpt-forgot").onclick = async () => {
      say(pmsg, T("Envoi…", "Sending…"), true);
      const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: o.link || location.origin + location.pathname });
      say(pmsg, r.error ? T("Envoi impossible, réessaie dans un moment.", "Couldn't send it, try again in a moment.") : T("E-mail envoyé à " + email + " : ouvre le lien pour choisir un nouveau mot de passe.", "Email sent to " + email + ": open the link to choose a new password."), !r.error);
    };

    const mmsg = $("#cpt-mailmsg");
    $("#cpt-mailok").onclick = async () => {
      const m = $("#cpt-mail").value.trim();
      if (!/.+@.+\..+/.test(m)) return say(mmsg, T("Entre la nouvelle adresse.", "Enter the new address."));
      if (m.toLowerCase() === email.toLowerCase()) return say(mmsg, T("C'est déjà ton adresse.", "That's already your address."));
      const b = $("#cpt-mailok"); b.disabled = true; say(mmsg, T("Un instant…", "One moment…"), true);
      try {
        const r = await sb.auth.updateUser({ email: m }, { emailRedirectTo: o.link || location.origin + location.pathname });
        if (r.error) return say(mmsg, /already|registered|exists/i.test(r.error.message) ? T("Cette adresse a déjà un compte.", "This address already has an account.") : net(r.error.message) ? T("Pas de connexion. Réessaie avec du réseau.", "No connection. Try again when you're online.") : T("Impossible : ", "Not possible: ") + r.error.message);
        say(mmsg, T("Presque fini : ouvre le lien de confirmation reçu par e-mail (regarde sur " + m + " et sur " + email + "). L'adresse change une fois confirmée.", "Almost done: open the confirmation link sent by email (check " + m + " and " + email + "). The address changes once confirmed."), true);
      } finally { b.disabled = false; }
    };

    const out = async (why) => {
      if (!confirm(why)) return;
      close();
      try { await o.signOut(); } catch (e) { try { await sb.auth.signOut(); } catch (x) {} location.reload(); }
    };
    $("#cpt-switch").onclick = () => out(T("Changer de compte ? Tu vas être déconnecté, puis tu pourras te connecter avec un autre compte ou en créer un. Tes données restent sauvegardées sur ce compte-ci.", "Switch account? You'll be signed out, then you can sign in with another account or create one. Your data stays saved on this account."));
    $("#cpt-out").onclick = () => out(T("Te déconnecter ? Tes données restent sauvegardées sur ton compte.", "Sign out? Your data stays saved in your account."));
    if ($("#cpt-del")) $("#cpt-del").onclick = () => { close(); o.deleteAccount(); };
    $("#cpt-close").onclick = close;
  }

  function recovery(sb, opt) {
    if (!sb || document.getElementById("cpt-rec")) return;
    const min = (opt && opt.minLen) || 6;
    const { $, close } = sheet(`<h1 id="cpt-rec">${T("Nouveau mot de passe", "New password")}</h1><p style="text-align:center">${T("Choisis ton nouveau mot de passe", "Choose your new password")} (${min} ${T("caractères minimum", "characters minimum")}).</p>
      ${pw("cpt-r1", T("Nouveau mot de passe", "New password"), "new-password")}
      ${pw("cpt-r2", T("Encore une fois", "Once more"), "new-password")}
      <div class="cpt-msg" id="cpt-rmsg" role="alert"></div>
      <button id="cpt-rok">${T("Enregistrer", "Save")}</button><button class="link" id="cpt-rx">${T("Plus tard", "Later")}</button>`);
    const msg = $("#cpt-rmsg"); setTimeout(() => $("#cpt-r1").focus(), 100);
    const ok = async () => {
      const a = $("#cpt-r1").value, b = $("#cpt-r2").value;
      if (a.length < min) return say(msg, min + T(" caractères minimum.", " characters minimum."));
      if (a !== b) return say(msg, T("Les deux mots de passe ne sont pas pareils.", "The two passwords don't match."));
      say(msg, T("Un instant…", "One moment…"), true);
      const r = await sb.auth.updateUser({ password: a });
      if (r.error) return say(msg, T("Impossible de changer le mot de passe : ", "Couldn't change the password: ") + r.error.message);
      say(msg, T("Mot de passe changé ✓", "Password changed ✓"), true); setTimeout(close, 1400);
    };
    $("#cpt-rok").onclick = ok; $("#cpt-r2").onkeydown = (e) => { if (e.key === "Enter") ok(); };
    $("#cpt-rx").onclick = close;
  }

  window.Compte = { open, recovery };
})();
