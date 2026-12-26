/* Appli iPhone / Android (Capacitor) : ce fichier ne fait rien dans Safari ou Chrome.
   Dans l'appli installée depuis l'App Store ou Google Play, il :
   - sert les photos du carnet (« _blob/… ») depuis le téléphone : sur le web c'est le service worker qui le fait,
     mais une appli iPhone n'a pas de service worker ;
   - partage et enregistre les fichiers (PDF du livre, sauvegarde) avec la feuille de partage du téléphone ;
   - ouvre les pages légales et les liens externes dans le navigateur ;
   - gère le bouton retour d'Android et la barre d'état.
   Chargé en premier, avant tous les autres scripts. */
(function () {
  const Cap = window.Capacitor;
  const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  // Fenêtre « Partager › Mijonote » de l'iPhone (ios/App/Partage, 24/12/2026) : la même page, sans Capacitor, dans l'extension.
  // L'extension pose window.MJ_FENETRE avant tout script ; seules les photos et la session la concernent ici.
  const fen = !native && window.MJ_FENETRE && typeof window.MJ_FENETRE === "object" ? window.MJ_FENETRE : null;
  window.MJ_NATIVE = native || !!fen;
  if (!native && !fen) return;
  const platform = native ? Cap.getPlatform() : "ios"; // "ios" ou "android"
  const SITE = "https://tulliodisegni-art.github.io/Mijonote/";
  const plugin = (n) => !native ? null : (Cap.Plugins && Cap.Plugins[n]) || (Cap.registerPlugin ? Cap.registerPlugin(n) : null);
  document.documentElement.classList.add("native", "native-" + platform);
  if (fen) document.documentElement.classList.add("fenetre");
  // la fenêtre n'a pas le stockage de l'appli : son accord à l'IA y est recopié (l'appli ne donne la clé de la fenêtre
  // qu'une fois l'accord donné, Mon compte › Intelligence artificielle), sinon l'accord serait redemandé dans la fenêtre
  if (fen && fen.token) { try { if (!localStorage.getItem("mj_ia_ok2")) localStorage.setItem("mj_ia_ok2", JSON.stringify(new Date().toISOString())); } catch (e) {} }

  /* ---------- photos et sons du carnet, gardés dans la base du téléphone (IndexedDB « mijonote », rayon « blobs ») ---------- */
  let dbp = null;
  const openDb = () => dbp || (dbp = new Promise((ok, ko) => {
    const r = indexedDB.open("mijonote", 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains("docs")) d.createObjectStore("docs"); if (!d.objectStoreNames.contains("blobs")) d.createObjectStore("blobs"); };
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; ko(r.error); };
  }));
  const getLocal = (id) => openDb().then((d) => new Promise((ok, ko) => { const g = d.transaction("blobs").objectStore("blobs").get(id); g.onsuccess = () => ok(g.result || null); g.onerror = () => ko(g.error); }));
  // la fenêtre ne télécharge pas toutes les photos du carnet (mémoire de l'extension) : une photo absente est prise en ligne, puis gardée
  const getBlob = !fen ? getLocal : async (id) => {
    const b = await getLocal(id); if (b) return b;
    const A = window.Account; if (!A || !A.user || !A.getBlob) return null;
    let r = null; try { r = await A.getBlob(id); } catch (e) { return null; }
    if (r) try { const d = await openDb(); d.transaction("blobs", "readwrite").objectStore("blobs").put(r, id); } catch (e) {}
    return r;
  };
  const same = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; } };
  const blobId = (u) => { if (!u || !same(u)) return null; const m = /(?:^|\/)_blob\/([^?#]+)/.exec(String(u)); return m ? decodeURIComponent(m[1]) : null; };
  // Adresses locales des photos. Les photos entières (fiche, livre) : 24 au plus en mémoire, les plus anciennes sont libérées.
  // Les vignettes (« ?th=1 », listes du carnet) : une petite copie de 480 px, faite une fois par photo, sinon chaque carte
  // décodait la photo entière (1600 x 1200) et la mémoire montait à plus de 600 Mo pour 62 photos.
  // (seules les photos entières sont libérées : jamais une voix ou une vidéo, qui peut être en train de jouer)
  const urls = new Map(), photos = [], MAX_URLS = 24;
  const keep = (k, u, photo) => {
    urls.set(k, u);
    if (photo) {
      photos.push(k);
      while (photos.length > MAX_URLS) { const old = photos.shift(), v = urls.get(old); urls.delete(old); setTimeout(() => { try { URL.revokeObjectURL(v); } catch (e) {} }, 4000); }
    }
    return u;
  };
  async function makeThumb(b) {
    if (!/^image\//.test(b.type || "")) return b;
    const bm = await createImageBitmap(b), k = Math.min(1, 480 / Math.max(bm.width, bm.height));
    const w = Math.max(1, Math.round(bm.width * k)), h = Math.max(1, Math.round(bm.height * k));
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.getContext("2d").drawImage(bm, 0, 0, w, h); if (bm.close) bm.close();
    const out = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.82)); cv.width = cv.height = 0;
    return out || b;
  }
  // Vignettes gardées d'un lancement à l'autre, dans une base à part (jamais envoyée en ligne), et faites 2 par 2 :
  // avant, les 62 vignettes du carnet étaient refaites à chaque lancement, toutes à la fois (2e jugement du 23/12/2026).
  let thDb = null;
  const thOpen = () => thDb || (thDb = new Promise((ok) => { try { const r = indexedDB.open("mijonote-vignettes", 1); r.onupgradeneeded = () => r.result.createObjectStore("v"); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch (e) { ok(null); } }));
  const thGet = async (id) => { const d = await thOpen(); if (!d) return null; return new Promise((ok) => { try { const q = d.transaction("v").objectStore("v").get(id); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); } catch (e) { ok(null); } }); };
  const thPut = async (id, b) => { const d = await thOpen(); if (!d) return; try { d.transaction("v", "readwrite").objectStore("v").put(b, id); } catch (e) {} };
  let thBusy = 0; const thWait = [];
  const thSlot = () => thBusy < 2 ? (thBusy++, Promise.resolve()) : new Promise((ok) => thWait.push(ok));
  const thFree = () => { const n = thWait.shift(); if (n) n(); else thBusy--; };
  window.mjVignettesEffacer = () => { thDb = null; try { indexedDB.deleteDatabase("mijonote-vignettes"); } catch (e) {} };
  async function objUrl(id, th) {
    const k = th ? id + "#th" : id;
    if (urls.has(k)) return urls.get(k);
    if (th) { const c = await thGet(id); if (c) return keep(k, URL.createObjectURL(c), false); }
    let b = await getBlob(id); if (!b) return null;
    const photo = /^image\//.test(b.type || "");
    if (th && photo) { await thSlot(); try { const t = await makeThumb(b); if (t !== b) { b = t; thPut(id, t); } } catch (e) {} finally { thFree(); } }
    return keep(k, URL.createObjectURL(b), photo && !th);
  }
  const isThumb = (u) => /[?&]th=1/.test(String(u || ""));
  // fetch("_blob/…") : lu directement dans la base du téléphone
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const id = blobId(typeof input === "string" ? input : input && input.url);
    if (!id) return realFetch(input, init);
    return getBlob(id).then((b) => b ? new Response(b, { headers: { "content-type": b.type || "application/octet-stream" } }) : new Response("", { status: 404 }));
  };
  // <img src="_blob/…">, <video>, <audio> : remplacés par l'adresse locale de la photo dès qu'ils apparaissent
  const fix = (el) => {
    const s = el.getAttribute && el.getAttribute("src"), id = blobId(s);
    if (!id) return;
    const th = isThumb(s), u = urls.get(th ? id + "#th" : id); if (u) { el.setAttribute("src", u); return; }
    objUrl(id, th).then((v) => { if (v && el.getAttribute("src") === s) el.setAttribute("src", v); }).catch(() => {});
  };
  const SEL = "img[src*='_blob/'],video[src*='_blob/'],audio[src*='_blob/'],source[src*='_blob/']";
  const scan = (n) => { if (n.nodeType !== 1) return; if (n.matches(SEL)) fix(n); n.querySelectorAll(SEL).forEach(fix); };
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === "attributes") fix(m.target); else m.addedNodes.forEach(scan); } })
    .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
  // new Audio("_blob/…") (la voix d'un proche) : jamais dans la page, on le traite ici
  const RealAudio = window.Audio;
  if (RealAudio) {
    const A = function (src) {
      const a = new RealAudio(), id = blobId(src);
      if (!id) { if (src != null) a.src = src; return a; }
      const wait = objUrl(id).then((u) => { if (u) a.src = u; });
      const play = a.play.bind(a);
      a.play = () => wait.then(() => play());
      return a;
    };
    A.prototype = RealAudio.prototype;
    window.Audio = A;
  }

  /* ---------- partage et enregistrement de fichiers : feuille de partage du téléphone ---------- */
  const Share = plugin("Share"), FS = plugin("Filesystem");
  const b64 = (blob) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
  const safeName = (n) => String(n || "fichier").replace(/[^\w.\-]+/g, "_").slice(-80) || "fichier";
  if (Share) {
    navigator.canShare = (d) => !!d && (!d.files || !d.files.length || !!FS);
    navigator.share = async (d = {}) => {
      const files = [];
      try {
        for (const f of d.files || []) {
          const w = await FS.writeFile({ path: "partage/" + Date.now() + "-" + safeName(f.name), data: await b64(f), directory: "CACHE", recursive: true });
          files.push(w.uri);
        }
        await Share.share({ title: d.title, text: d.text, url: d.url, files: files.length ? files : undefined, dialogTitle: "Partager" });
      } catch (e) {
        const err = new Error(String((e && e.message) || e));
        if (/cancel/i.test(err.message)) err.name = "AbortError";
        throw err;
      }
    };
  }

  /* ---------- liens : pages légales et sites externes dans le navigateur ---------- */
  document.addEventListener("click", (ev) => {
    const a = ev.target && ev.target.closest && ev.target.closest("a[href]");
    if (!a) return;
    const href = a.getAttribute("href") || "";
    // lien de téléchargement d'un fichier préparé par l'appli (sauvegarde) : feuille de partage
    if (/^blob:/i.test(href)) {
      if (!a.hasAttribute("download") || !navigator.share) return;
      ev.preventDefault();
      realFetch(href).then((r) => r.blob()).then((b) => navigator.share({ files: [new File([b], a.getAttribute("download") || "fichier", { type: b.type })] })).catch(() => {});
      return;
    }
    if (!href || href.startsWith("#") || /^(mailto|tel|sms|data):/i.test(href)) return;
    let u; try { u = new URL(href, location.href); } catch (e) { return; }
    if (u.origin !== location.origin) return; // les sites externes s'ouvrent déjà dans le navigateur
    if (/(^|\/)(index\.html)?$/.test(u.pathname)) return;
    ev.preventDefault();
    window.open(SITE + u.pathname.replace(/^\//, "") + u.search + u.hash, "_blank");
  }, true);

  /* ---------- retour (bouton d'Android, glissement depuis le bord sur iPhone) : ferme d'abord ce qui est ouvert ---------- */
  const App = plugin("App");
  const esc = () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  const retour = () => { // vrai si quelque chose a été fermé
    const cook = document.getElementById("cook");
    if (cook && !cook.hidden && typeof window.stopCook === "function") { window.stopCook(); return true; }
    // (la fiche et le mode cuisine portent aussi aria-modal depuis le tour 15 : ils sont traités plus bas, pas par Échap)
    // « De quel livre vient cette page ? » : comme toucher à côté (tour 17)
    const ab = document.querySelector(".askbook"); if (ab) { ab.click(); return true; }
    if (document.querySelector('#tour,[aria-modal="true"]:not(#sheet):not(#cook)')) { esc(); return true; }
    // l'aperçu du livre (posé par-dessus le livre) : on le ferme, pas le livre caché derrière
    const apercu = document.querySelector('#albPrev [data-pv="close"]');
    if (apercu) { apercu.click(); return true; }
    // fenêtres posées par-dessus (Partager, Envoyer, Recette reçue, Photos de l'étape) : la dernière ouverte se ferme d'abord
    const ov = [...document.querySelectorAll(".recov,.picov")].pop();
    if (ov) { const x = ov.querySelector('[data-x],[data-r="x"]'); if (x) x.click(); else ov.remove(); return true; }
    const sheet = document.getElementById("sheet");
    if (sheet && !sheet.hidden && typeof window.closeSheet === "function") { window.closeSheet(); return true; }
    const back = document.querySelector('.backlink, .pagehead [data-go="lib"]');
    if (back) { back.click(); return true; }
    return false;
  };
  // Android : hors du Carnet, « retour » ramène au Carnet avant de quitter l'appli
  const carnet = () => typeof window.mjBackHome === "function" && window.mjBackHome();
  if (App && platform === "android") {
    App.addListener("backButton", () => { if (!retour() && !carnet()) App.exitApp(); });
  }

  /* ---------- iPhone : glisser depuis le bord gauche ferme ce qui est ouvert (comme la croix),
     et toucher l'heure en haut de l'écran remonte aussi dans une fiche ouverte (l'iPhone ne le fait que pour la page) ---------- */
  if (platform === "ios") {
    let bord = null;
    document.addEventListener("touchstart", (e) => {
      const t = e.touches.length === 1 && e.touches[0];
      bord = t && t.clientX <= 24 ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
    }, { capture: true, passive: true });
    document.addEventListener("touchend", (e) => {
      const s = bord; bord = null;
      const t = s && e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - s.x, dy = Math.abs(t.clientY - s.y);
      if (dx > 70 && dy < dx * 0.6 && Date.now() - s.t < 800) retour();
    }, { capture: true, passive: true });
    window.addEventListener("statusTap", () => {
      // la première zone qui défile sous le milieu de l'écran (une petite bulle par-dessus ne compte pas)
      for (const haut of document.elementsFromPoint(innerWidth / 2, innerHeight / 2)) {
        for (let el = haut; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
          const o = getComputedStyle(el).overflowY;
          if ((o === "auto" || o === "scroll") && el.scrollTop > 0) { el.scrollTo({ top: 0, behavior: "smooth" }); return; }
        }
      }
    });
  }

  /* ---------- « Partager › Mijonote » depuis Instagram, TikTok, Safari… ----------
     iPhone : extension « Partage » (ios/App/Partage) ; Android : menu Partager (MainActivity.java).
     Android ouvre l'appli avec mijonote://partage?texte=… : on recharge la page avec ?texte=…, lu comme le partage du site.
     iPhone : l'extension n'ouvre plus l'appli, elle range le partage dans le trousseau (lu plus bas, « partages gardés »).
     Le lien mijonote://partage?texte=… reste accepté (anciens builds de l'extension).
     L'adresse déjà lue est notée : après le rechargement, l'adresse de lancement est encore la même, il ne faut pas la relire. */
  if (App) {
    const recevoir = (u, auLancement) => {
      let x; try { x = new URL(u); } catch (e) { return; }
      if (x.protocol !== "mijonote:") return;
      if (x.host === "connexion") return; // retour de « Continuer avec Google » : lu par account.js
      // widget de l'écran d'accueil : mijonote://recette?id=… ouvre la recette, mijonote://ouvrir ouvre juste l'appli
      if (x.host === "recette" || x.host === "ouvrir") { if (x.host === "recette") ouvrirRecette(x.searchParams.get("id")); return; }
      if (!x.search) return;
      try { if (auLancement && sessionStorage.getItem("partage.lu") === u) return; sessionStorage.setItem("partage.lu", u); } catch (e) {}
      location.replace(location.pathname + x.search);
    };
    App.getLaunchUrl().then((r) => r && r.url && recevoir(r.url, true)).catch(() => {});
    App.addListener("appUrlOpen", (e) => e && e.url && recevoir(e.url, false));
  }

  /* iPhone : depuis la fin 2026, l'extension « Partage » n'ouvre plus l'appli (Apple ne le permet pas) : elle range le
     lien dans le trousseau partagé, et on le lit ici à chaque ouverture ou retour dans l'appli. Chaque partage n'est
     effacé qu'une fois ajouté au carnet. Une lecture ratée met le lien dans « en attente » (Ajouter). */
  const Pont = plugin("Widget");
  if (Pont && platform === "ios") {
    // Un partage lu (recette ajoutée, déjà là, ou lien gardé « en attente » dans Ajouter quand la lecture rate) est effacé.
    // Hors ligne, ou une autre recette en cours dans Ajouter : il attend, et on réessaie au prochain retour dans l'appli.
    const enCours = new Set();
    const lireGardes = async () => {
      let liste = [];
      try { liste = ((await Pont.partages()) || {}).liste || []; } catch (e) { return; }
      for (const p of liste) {
        if (!p || !p.id || enCours.has(p.id)) continue;
        // Partage confié au serveur par la fenêtre « Enregistrer » (nom = heure + identifiant) : s'il l'a bien reçu, c'est lui
        // qui lit et range la recette (fonction « mijonote », mj_envois) ; on oublie juste cette copie de secours.
        const job = /^\d{13}-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(p.id);
        if (job) {
          try { if (window.Account && window.Account.ready) await window.Account.ready; } catch (e) {}
          const sb = window.Account && window.Account.user ? window.Account.sb : null;
          if (!sb) continue;
          let data = null, error = true;
          try { ({ data, error } = await sb.from("mj_envois").select("id").eq("id", job[1]).maybeSingle()); } catch (e) { error = true; }
          if (error) continue; // hors ligne : on regardera au prochain retour dans l'appli
          if (data) { await Pont.partageFait({ id: p.id }).catch(() => {}); continue; }
        }
        for (let i = 0; i < 100 && typeof window.importShared !== "function"; i++) await new Promise((ok) => setTimeout(ok, 200));
        if (typeof window.importShared !== "function") return;
        enCours.add(p.id);
        const fini = () => { enCours.delete(p.id); return Pont.partageFait({ id: p.id }).catch(() => {}); };
        const rate = () => { enCours.delete(p.id); const quand = parseInt(p.id, 10); if (quand && Date.now() - quand > 30 * 864e5) fini(); };
        window.importShared(String(p.texte || ""), fini, rate);
      }
    };
    // déconnexion, suppression ou changement de compte : les partages pas encore lus sont oubliés (ils ne passent pas à un autre compte)
    // la clé que la fenêtre « Enregistrer » montre au serveur (voir cleFenetre dans mijonote.html) ; "" = effacée
    window.mjCleFenetre = (cle) => { Pont.partageCle({ cle: cle || "" }).catch(() => {}); if (cle) sessionFenetre().catch(() => {}); };
    // La fenêtre « Partager › Mijonote » affiche la vraie page de l'appli : il lui faut sa PROPRE session du compte (une 2e,
    // fabriquée par le serveur, action « session »). Partager celle de l'appli la déconnecterait dès que l'extension la rafraîchit.
    const sessionFenetre = async () => {
      const A = window.Account; if (!A || !A.user || !A.sb || !window.supabase) return;
      let cur = ""; try { cur = ((await Pont.partageSession({ lire: true })) || {}).valeur || ""; } catch (e) { return; }
      try { const o = cur ? JSON.parse(cur) : null; if (o && o.refresh_token && o.user && o.user.id === A.user.id) return; } catch (e) {}
      const { data: g } = await A.sb.auth.getSession(); const jwt = g && g.session && g.session.access_token; if (!jwt) return;
      const url = A.sb.supabaseUrl, key = A.sb.supabaseKey; if (!url || !key) return;
      const r = await realFetch(url + "/functions/v1/mijonote", { method: "POST", headers: { "content-type": "application/json", apikey: key, authorization: "Bearer " + jwt }, body: JSON.stringify({ action: "session" }) });
      const o = await r.json().catch(() => ({})); if (!o || !o.token_hash) return;
      const c = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "td.fenetre" } });
      const { data, error } = await c.auth.verifyOtp({ token_hash: o.token_hash, type: "magiclink" });
      if (error || !data || !data.session || !data.session.user || data.session.user.id !== A.user.id) return;
      await Pont.partageSession({ valeur: JSON.stringify(data.session) });
    };
    window.mjPartagesEffacer = async () => {
      window.mjCleFenetre("");
      // la session de la fenêtre est fermée côté serveur aussi (sinon son jeton de rafraîchissement resterait valable), puis effacée
      try {
        const cur = ((await Pont.partageSession({ lire: true })) || {}).valeur || "", o = cur ? JSON.parse(cur) : null, C = window.ACCT_CFG || {};
        if (o && o.access_token && o.refresh_token && C.url && C.key && window.supabase) {
          const c = window.supabase.createClient(C.url, C.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "td.fenetre" } });
          await c.auth.setSession({ access_token: o.access_token, refresh_token: o.refresh_token });
          await c.auth.signOut({ scope: "local" });
        }
      } catch (e) {}
      Pont.partageSession({ valeur: "" }).catch(() => {});
      let liste = [];
      try { liste = ((await Pont.partages()) || {}).liste || []; } catch (e) { return; }
      for (const p of liste) if (p && p.id) { try { await Pont.partageFait({ id: p.id }); } catch (e) {} }
    };
    lireGardes();
    if (App) App.addListener("appStateChange", (e) => { if (e && e.isActive) lireGardes(); });
  }

  /* ---------- widgets de l'écran d'accueil (ios/App/WidgetAccueil, android …/WidgetMijonote.java) ----------
     La page prépare ce qu'ils montrent (mjWidget, dans mijonote.html) ; on y joint les photos, réduites, lues dans la
     base du téléphone, et on l'écrit pour le widget quand l'appli s'ouvre puis quand on la quitte. */
  const Widget = plugin("Widget");
  if (Widget) {
    const reduire = async (blob, cote) => {
      const img = await createImageBitmap(blob);
      const k = Math.min(1, cote / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.8).split(",")[1];
    };
    let dernier = "";
    const envoyer = async () => {
      const d = typeof window.mjWidget === "function" ? window.mjWidget() : null;
      if (!d) return;
      const cle = JSON.stringify(d);
      if (cle === dernier) return;
      const images = [], noms = new Map();
      for (const p of [...d.menu, ...d.reserve]) {
        if (p.photo && !noms.has(p.photo)) {
          let nom = null;
          try { const b = await getBlob(p.photo); if (b) { nom = "p" + images.length + ".jpg"; images.push({ nom, b64: await reduire(b, 520) }); } } catch (e) { nom = null; }
          noms.set(p.photo, nom);
        }
        p.photo = p.photo ? noms.get(p.photo) : null;
      }
      await Widget.maj({ donnees: JSON.stringify(d), images });
      dernier = cle;
    };
    const plusTard = () => envoyer().catch(() => {});
    addEventListener("load", () => setTimeout(plusTard, 6000));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") plusTard(); });
    if (App) App.addListener("appStateChange", (e) => { if (e && !e.isActive) plusTard(); });
  }
  function ouvrirRecette(id) {
    if (!id) return;
    let essais = 0;
    const t = setInterval(() => {
      essais++;
      let ok = false;
      try { ok = typeof recettes !== "undefined" && recettes.some((r) => r.id === id); } catch (e) {}
      if (ok && typeof window.openRecipe === "function") { clearInterval(t); window.openRecipe(id); }
      else if (essais > 40) clearInterval(t);
    }, 250);
  }

  /* ---------- minuteur du mode cuisine : il sonne aussi téléphone verrouillé (notification locale programmée à l'heure de fin).
     L'autorisation n'est demandée qu'au premier minuteur lancé, jamais au démarrage. ---------- */
  const Notif = plugin("LocalNotifications"), NID = 7001;
  // jeton : une pause pendant la fenêtre d'autorisation ne doit pas laisser une notification programmée (relecture PR 91)
  let gen = 0;
  window.mjMinuteur = {
    async planifier(fin, texte) {
      if (!Notif) return;
      const moi = ++gen;
      try {
        let p = await Notif.checkPermissions();
        if (p.display === "prompt" || p.display === "prompt-with-rationale") p = await Notif.requestPermissions();
        if (p.display !== "granted") return;
        await Notif.cancel({ notifications: [{ id: NID }] }).catch(() => {});
        if (moi !== gen || fin - Date.now() < 2000) return;
        await Notif.schedule({ notifications: [{ id: NID, title: "Mijonote", body: texte, schedule: { at: new Date(fin), allowWhileIdle: true }, isExactNotification: false, ...(platform === "ios" ? { sound: "default" } : {}) }] });
      } catch (e) {}
    },
    annuler() { gen++; if (Notif) Notif.cancel({ notifications: [{ id: NID }] }).catch(() => {}); },
  };

  /* ---------- barre d'état assortie au thème ---------- */
  const Bar = plugin("StatusBar");
  const syncBar = () => {
    if (!Bar) return;
    const dark = document.documentElement.dataset.theme === "dark";
    Bar.setStyle({ style: dark ? "DARK" : "LIGHT" }).catch(() => {});
    if (platform === "android") Bar.setBackgroundColor({ color: dark ? "#171411" : "#fff8ef" }).catch(() => {});
  };
  syncBar();
  new MutationObserver(syncBar).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  /* ---------- mesure d'audience : distinguer l'appli des stores du site ---------- */
  addEventListener("load", () => {
    try {
      if (!window.posthog) return;
      window.posthog.register({ appli: fen ? "fenetre" : "store", plateforme: platform });
      if (fen) return; // la fenêtre Partager n'est pas une installation
      // 1er lancement après installation : compté une seule fois par appareil (suivi « installations » dans QG Business).
      // Seul un repère « déjà compté » est gardé, aucun identifiant.
      if (!localStorage.getItem("appli.installee")) {
        localStorage.setItem("appli.installee", "1");
        window.mesure && window.mesure("appli_installee", { plateforme: platform });
      }
    } catch (e) {}
  });
  /* ---------- fenêtre « Partager › Mijonote » (extension iPhone) ----------
     La page parle à l'extension (ShareViewController.swift) : « fermer » ferme la fenêtre, « session » lui rend la session
     de la fenêtre chaque fois qu'elle change (rafraîchie, ou effacée si le compte s'est déconnecté), pour le trousseau. */
  if (fen) {
    const poste = (m) => { try { window.webkit.messageHandlers.fenetre.postMessage(m); } catch (e) {} };
    window.mjFenetreFermer = () => poste({ type: "fermer" });
    let derniere = null;
    const rendre = () => { let v = ""; try { v = localStorage.getItem("td.auth") || ""; } catch (e) {} if (v !== derniere) { derniere = v; poste({ type: "session", valeur: v }); } };
    const brancher = () => { const A = window.Account; if (!A || !A.sb) return false; A.sb.auth.onAuthStateChange(() => setTimeout(rendre, 50)); rendre(); return true; };
    if (!brancher()) addEventListener("DOMContentLoaded", () => { if (!brancher()) setTimeout(brancher, 1500); });
  }
})();
