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

  const pw = (id, label, ac) => `<label>${label}<span class="cpt-pw"><input id="${id}" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="${ac}"><button type="button" class="eye" data-eye="${id}">Afficher</button></span></label>`;
  function sheet(html, onClose) {
    const d = document.createElement("div"); d.className = "cpt-ov"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true");
    d.innerHTML = `<div class="cpt-card">${html}</div>`;
    document.body.appendChild(d);
    const close = () => { d.remove(); document.removeEventListener("keydown", key); onClose && onClose(); };
    const key = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", key);
    d.addEventListener("click", (e) => { if (e.target === d) close(); const b = e.target.closest("[data-eye]"); if (b) { const i = d.querySelector("#" + b.dataset.eye), show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? "Masquer" : "Afficher"; } });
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
    const { $, close } = sheet(`<h1>Mon compte</h1>
      <div class="cpt-who"><p>Connecté avec</p><b>${esc(email)}</b>${o.shared ? `<p style="margin-top:6px">Le même compte sert aussi pour ${esc(others)}.</p>` : ""}</div>

      <h2>Changer mon mot de passe</h2>
      ${pw("cpt-cur", "Mot de passe actuel", "current-password")}
      ${pw("cpt-new", "Nouveau mot de passe (" + min + " caractères minimum)", "new-password")}
      <div class="cpt-msg" id="cpt-pwmsg" role="alert"></div>
      <button id="cpt-pwok">Changer le mot de passe</button>
      <button class="link" id="cpt-forgot">Je ne connais plus mon mot de passe actuel</button>

      <div class="cpt-sep"></div>
      <h2>Changer d'adresse e-mail</h2>
      <label>Nouvelle adresse<input id="cpt-mail" type="email" inputmode="email" autocapitalize="off" autocomplete="email"></label>
      <div class="cpt-msg" id="cpt-mailmsg" role="alert"></div>
      <button class="ghost" id="cpt-mailok">Changer l'adresse</button>

      <div class="cpt-sep"></div>
      <div class="cpt-row">
        <button class="ghost" id="cpt-switch">Changer de compte</button>
        <button class="ghost" id="cpt-out">Se déconnecter</button>
        ${o.deleteAccount ? `<button class="danger" id="cpt-del">Supprimer mon compte</button>` : ""}
        <button class="link" id="cpt-close">Fermer</button>
      </div>`);

    const pmsg = $("#cpt-pwmsg");
    $("#cpt-pwok").onclick = async () => {
      const cur = $("#cpt-cur").value, nw = $("#cpt-new").value;
      if (!cur) return say(pmsg, "Entre ton mot de passe actuel.");
      if (nw.length < min) return say(pmsg, "Nouveau mot de passe : " + min + " caractères minimum.");
      if (nw === cur) return say(pmsg, "Le nouveau mot de passe est le même que l'actuel.");
      const b = $("#cpt-pwok"); b.disabled = true; say(pmsg, "Un instant…", true);
      try {
        const chk = await sb.auth.signInWithPassword({ email, password: cur });
        if (chk.error) return say(pmsg, net(chk.error.message) ? "Pas de connexion. Réessaie avec du réseau." : "Mot de passe actuel incorrect.");
        const r = await sb.auth.updateUser({ password: nw });
        if (r.error) return say(pmsg, /weak|short|least/i.test(r.error.message) ? "Mot de passe trop simple, choisis-en un plus long." : /same|different/i.test(r.error.message) ? "Le nouveau mot de passe doit être différent." : "Impossible de changer le mot de passe : " + r.error.message);
        $("#cpt-cur").value = ""; $("#cpt-new").value = "";
        say(pmsg, "C'est fait : utilise ce nouveau mot de passe" + (o.shared ? " dans toutes les applis." : "."), true);
      } finally { b.disabled = false; }
    };
    $("#cpt-forgot").onclick = async () => {
      say(pmsg, "Envoi…", true);
      const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: o.link || location.origin + location.pathname });
      say(pmsg, r.error ? "Envoi impossible, réessaie dans un moment." : "E-mail envoyé à " + email + " : ouvre le lien pour choisir un nouveau mot de passe.", !r.error);
    };

    const mmsg = $("#cpt-mailmsg");
    $("#cpt-mailok").onclick = async () => {
      const m = $("#cpt-mail").value.trim();
      if (!/.+@.+\..+/.test(m)) return say(mmsg, "Entre la nouvelle adresse.");
      if (m.toLowerCase() === email.toLowerCase()) return say(mmsg, "C'est déjà ton adresse.");
      const b = $("#cpt-mailok"); b.disabled = true; say(mmsg, "Un instant…", true);
      try {
        const r = await sb.auth.updateUser({ email: m }, { emailRedirectTo: o.link || location.origin + location.pathname });
        if (r.error) return say(mmsg, /already|registered|exists/i.test(r.error.message) ? "Cette adresse a déjà un compte." : net(r.error.message) ? "Pas de connexion. Réessaie avec du réseau." : "Impossible : " + r.error.message);
        say(mmsg, "Presque fini : ouvre le lien de confirmation reçu par e-mail (regarde sur " + m + " et sur " + email + "). L'adresse change une fois confirmée.", true);
      } finally { b.disabled = false; }
    };

    const out = async (why) => {
      if (!confirm(why)) return;
      close();
      try { await o.signOut(); } catch (e) { try { await sb.auth.signOut(); } catch (x) {} location.reload(); }
    };
    $("#cpt-switch").onclick = () => out("Changer de compte ? Tu vas être déconnecté, puis tu pourras te connecter avec un autre compte ou en créer un. Tes données restent sauvegardées sur ce compte-ci.");
    $("#cpt-out").onclick = () => out("Te déconnecter ? Tes données restent sauvegardées sur ton compte.");
    if ($("#cpt-del")) $("#cpt-del").onclick = () => { close(); o.deleteAccount(); };
    $("#cpt-close").onclick = close;
  }

  function recovery(sb, opt) {
    if (!sb || document.getElementById("cpt-rec")) return;
    const min = (opt && opt.minLen) || 6;
    const { $, close } = sheet(`<h1 id="cpt-rec">Nouveau mot de passe</h1><p style="text-align:center">Choisis ton nouveau mot de passe (${min} caractères minimum).</p>
      ${pw("cpt-r1", "Nouveau mot de passe", "new-password")}
      ${pw("cpt-r2", "Encore une fois", "new-password")}
      <div class="cpt-msg" id="cpt-rmsg" role="alert"></div>
      <button id="cpt-rok">Enregistrer</button><button class="link" id="cpt-rx">Plus tard</button>`);
    const msg = $("#cpt-rmsg"); setTimeout(() => $("#cpt-r1").focus(), 100);
    const ok = async () => {
      const a = $("#cpt-r1").value, b = $("#cpt-r2").value;
      if (a.length < min) return say(msg, min + " caractères minimum.");
      if (a !== b) return say(msg, "Les deux mots de passe ne sont pas pareils.");
      say(msg, "Un instant…", true);
      const r = await sb.auth.updateUser({ password: a });
      if (r.error) return say(msg, "Impossible de changer le mot de passe : " + r.error.message);
      say(msg, "Mot de passe changé ✓", true); setTimeout(close, 1400);
    };
    $("#cpt-rok").onclick = ok; $("#cpt-r2").onkeydown = (e) => { if (e.key === "Enter") ok(); };
    $("#cpt-rx").onclick = close;
  }

  window.Compte = { open, recovery };
})();
