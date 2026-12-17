/* Appli iPhone / Android (Capacitor) : ce fichier ne fait rien dans Safari ou Chrome.
   Dans l'appli installée depuis l'App Store ou Google Play, il :
   - sert les photos du carnet (« _blob/… ») depuis le téléphone : sur le web c'est le service worker qui le fait,
     mais une appli iPhone n'a pas de service worker ;
   - partage et enregistre les fichiers (PDF du livre, sauvegarde) avec la feuille de partage du téléphone ;
   - ouvre les pages légales et les liens externes dans le navigateur ;
   - gère le bouton retour d'Android et la barre d'état ;
   - prend en silence le nouveau code publié avec le site (mise à jour express, voir APPLI-MOBILE.md).
   Chargé en premier, avant tous les autres scripts. */
(function () {
  const Cap = window.Capacitor;
  const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  window.MJ_NATIVE = native;
  if (!native) return;
  const platform = Cap.getPlatform(); // "ios" ou "android"
  const SITE = "https://tulliodisegni-art.github.io/Mijonote/";
  const plugin = (n) => (Cap.Plugins && Cap.Plugins[n]) || (Cap.registerPlugin ? Cap.registerPlugin(n) : null);
  document.documentElement.classList.add("native", "native-" + platform);

  /* ---------- photos et sons du carnet, gardés dans la base du téléphone (IndexedDB « mijonote », rayon « blobs ») ---------- */
  let dbp = null;
  const openDb = () => dbp || (dbp = new Promise((ok, ko) => {
    const r = indexedDB.open("mijonote", 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains("docs")) d.createObjectStore("docs"); if (!d.objectStoreNames.contains("blobs")) d.createObjectStore("blobs"); };
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; ko(r.error); };
  }));
  const getBlob = (id) => openDb().then((d) => new Promise((ok, ko) => { const g = d.transaction("blobs").objectStore("blobs").get(id); g.onsuccess = () => ok(g.result || null); g.onerror = () => ko(g.error); }));
  const same = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; } };
  const blobId = (u) => { if (!u || !same(u)) return null; const m = /(?:^|\/)_blob\/([^?#]+)/.exec(String(u)); return m ? decodeURIComponent(m[1]) : null; };
  const urls = new Map();
  async function objUrl(id) {
    if (urls.has(id)) return urls.get(id);
    const b = await getBlob(id); if (!b) return null;
    const u = URL.createObjectURL(b); urls.set(id, u); return u;
  }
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
    const u = urls.get(id); if (u) { el.setAttribute("src", u); return; }
    objUrl(id).then((v) => { if (v && el.getAttribute("src") === s) el.setAttribute("src", v); }).catch(() => {});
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

  /* ---------- bouton retour d'Android : ferme d'abord ce qui est ouvert ---------- */
  const App = plugin("App");
  if (App && platform === "android") {
    const esc = () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    App.addListener("backButton", () => {
      const cook = document.getElementById("cook");
      if (cook && !cook.hidden && typeof window.stopCook === "function") { window.stopCook(); return; }
      if (document.querySelector('#tour,[aria-modal="true"]')) { esc(); return; }
      const sheet = document.getElementById("sheet");
      if (sheet && !sheet.hidden && typeof window.closeSheet === "function") { window.closeSheet(); return; }
      const back = document.querySelector(".backlink");
      if (back) { back.click(); return; }
      App.exitApp();
    });
  }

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
      window.posthog.register({ appli: "store", plateforme: platform });
      // 1er lancement après installation : compté une seule fois par appareil (suivi « installations » dans QG Business).
      // Seul un repère « déjà compté » est gardé, aucun identifiant.
      if (!localStorage.getItem("appli.installee")) {
        localStorage.setItem("appli.installee", "1");
        window.mesure && window.mesure("appli_installee", { plateforme: platform });
      }
    } catch (e) {}
  });

  /* ---------- nouveau code de l'appli sans repasser par les stores (« mise à jour express ») ----------
     À chaque mise en ligne, le site publie le code web de l'appli (appli/maj.json, fait par scripts/paquet_appli.mjs).
     L'appli le télécharge en silence et le prend au démarrage suivant. Seuls les numéros d'appli listés dans
     appli-natifs.json le reçoivent : une version en cours de vérification chez Apple ou Google garde son code d'origine.
     Rien ne s'affiche à l'écran. Si un nouveau code ne démarre pas, le module revient seul au précédent. */
  const Maj = plugin("CapacitorUpdater");
  if (Maj) {
    Maj.notifyAppReady().catch(() => {}); // ce code-ci a bien démarré
    const MOI = window.APPLI_VERSION || "";
    const lire = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
    const garder = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
    const PRET = "appli.maj.pret", ESSAI = "appli.maj.essai";
    const pret = lire(PRET);
    if (pret && pret.version === MOI) garder(PRET, null); // le nouveau code tourne
    else if (pret && lire(ESSAI) !== pret.version) {
      garder(ESSAI, pret.version); // un seul essai par version : si elle ne démarre pas, on attend la suivante
      Maj.set({ id: pret.id }).catch(() => { garder(PRET, null); garder(ESSAI, null); }); // relance l'appli sur le nouveau code
    } else if (pret) garder(PRET, null);
    let occupe = false;
    const verifier = async () => {
      if (occupe || !MOI) return;
      occupe = true;
      try {
        const r = await fetch(SITE + "appli/maj.json?t=" + Date.now(), { cache: "no-store" });
        const m = r.ok ? await r.json() : null;
        if (!m || !m.version || m.version === MOI || m.version === lire(ESSAI) || !/^https:\/\//.test(m.url || "")) return;
        if ((lire(PRET) || {}).version === m.version) return; // déjà téléchargé, pris au prochain démarrage
        const nat = await Maj.getBuiltinVersion();
        if (!Array.isArray(m.natifs) || !m.natifs.includes(nat && nat.version)) return;
        const b = await Maj.download({ url: m.url, version: m.version, checksum: m.checksum });
        if (b && b.id) garder(PRET, { id: b.id, version: m.version });
      } catch (e) {} finally { occupe = false; }
    };
    setTimeout(verifier, 4000);
    const AppMaj = plugin("App");
    if (AppMaj) AppMaj.addListener("appStateChange", (s) => { if (s && s.isActive) verifier(); });
  }
})();
