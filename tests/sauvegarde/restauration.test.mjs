/* Test « sauvegarde puis restauration » du carnet Mijonote, sans aucun appel réseau réel.
   Lancement : node restauration.test.mjs
   L'appli n'est pas modifiée : on prépare le stockage du navigateur (invitation validée, fausse session)
   et on répond nous-mêmes à tout ce qui sort de localhost. La sauvegarde et la restauration passent par
   les vrais boutons de « Mon compte ». */
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TMP = mkdtempSync(join(tmpdir(), "mijonote-sauvegarde-"));

/* ---------- construction et serveur local ---------- */
function construire() {
  execFileSync(process.platform === "win32" ? "python" : "python3", [join(RACINE, "scripts/build.py")], { stdio: "pipe" });
  const site = join(TMP, "site");
  cpSync(join(RACINE, "_site"), site, { recursive: true }); // copie à part : un autre build ne la dérange pas
  return site;
}
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
function servir(site) {
  const s = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = join(site, p);
    try {
      if (!f.startsWith(site + sep)) throw 0;
      const d = readFileSync(f);
      res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" }); res.end(d);
    } catch { res.writeHead(404); res.end(); }
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s)));
}

/* ---------- vérifications ---------- */
class Echec extends Error {}
const verifier = (cond, message) => { if (!cond) throw new Echec(message); };
const court = (v) => { const s = JSON.stringify(v) ?? "absent"; return s.length > 120 ? s.slice(0, 120) + "…" : s; };
function differences(a, b, chemin = "", out = []) {
  if (a === b) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], chemin ? `${chemin}.${k}` : k, out);
  } else out.push(`  ${chemin} : attendu ${court(a)}, obtenu ${court(b)}`);
  return out;
}
function identiques(attendu, obtenu, contexte) {
  const d = differences(attendu, obtenu);
  verifier(!d.length, `${contexte} : ${d.length} différence(s)\n${d.slice(0, 20).join("\n")}`);
}
let etape = 0;
const ok = (texte) => console.log(`  ✓ ${++etape}. ${texte}`);

/* ---------- faux réseau ---------- */
const UID = "00000000-0000-4000-8000-000000000001";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "essai@example.invalid", app_metadata: {}, user_metadata: {} };
const interdits = []; // appels qui n'auraient pas dû exister (IA…)
async function fauxReseau(contexte, origine) {
  await contexte.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url());
    if (u.origin === origine) return route.continue();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const json = (body, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (u.hostname.endsWith(".supabase.co")) {
      const p = u.pathname;
      if (p.includes("/functions/v1/ia") || p.includes("/functions/v1/image")) { interdits.push(p); return json({}, 500); }
      if (p === "/rest/v1/rpc/app_check") return json(true);
      if (p === "/auth/v1/user") return json(USER);
      if (p === "/auth/v1/settings") return json({ external: {} });
      if (p.startsWith("/storage/v1/object/list/")) return json([]);
      if (p.startsWith("/storage/")) return json({});
      if (p.startsWith("/rest/")) return json([], req.method() === "POST" ? 201 : 200);
      return json({});
    }
    if (u.hostname.includes("anthropic") || u.hostname.includes("googleapis.com") && u.hostname.startsWith("generativelanguage")) interdits.push(u.href);
    return route.fulfill({ status: 200, headers: cors, contentType: "text/javascript", body: "" }); // posthog, polices…
  });
}
// invitation déjà validée, compte déjà connecté (fausse session), visites guidées déjà vues
function preparerStockage({ user }) {
  const poser = (k, v) => { if (localStorage.getItem(k) == null) localStorage.setItem(k, v); };
  const dans10ans = Math.floor(Date.now() / 1000) + 3e8;
  poser("gate.mijonote.ok", "1");
  poser("gate.mijonote.device", "appareil-de-test");
  poser("td.auth", JSON.stringify({ access_token: "faux.jeton.test", refresh_token: "faux", token_type: "bearer", expires_in: 3e8, expires_at: dans10ans, user }));
  for (const k of ["tuto_v1", "tuto_recette", "tuto_tab_compte", "tuto_tab_scan", "tuto_tab_album", "tuto_tab_ask", "tuto_tab_fridge", "tuto_tab_shop", "tuto_tab_lib"]) poser(k, "1");
}

/* ---------- carnet d'essai (écrit par les mêmes fonctions que l'appli) ---------- */
async function remplirCarnet() {
  const db = await window.claude.use("db"), assets = await window.claude.use("assets");
  const photo = async (graine) => {
    const c = document.createElement("canvas"); c.width = 320; c.height = 240;
    const x = c.getContext("2d");
    for (let i = 0; i < 600; i++) { x.fillStyle = `hsl(${(i * graine) % 360} 70% ${30 + (i % 40)}%)`; x.fillRect((i * 37 * graine) % 320, (i * 53) % 240, 18, 18); }
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    return (await assets.upload(b, { type: "image/jpeg" })).id;
  };
  const p1 = await photo(7), p2 = await photo(11), p3 = await photo(13), p4 = await photo(17);
  const son = new Uint8Array(4096).map((_, i) => (i * 31 + 7) % 256);
  const voix = (await assets.upload(new Blob([son], { type: "audio/webm" }), { type: "audio/webm" })).id;
  const long = "Faire revenir doucement les échalotes dans le beurre noisette, sans coloration, en remuant sans cesse. ".repeat(40).trim();
  const R = (titre, extra) => ({ lang: "fr", titre, type: "salé", categorie: "Plat", themes: [], envies: [], saison: "toute l'année", portions: 4, prepa_min: 15, cuisson_min: 30, repos_min: null, difficulte: "facile", resume: "", livre: "Mamie Jeanne", page: "", provenance: "manuscrit",
    ingredients: [{ groupe: "", items: [{ q: 250, unite: "g", nom: "farine", note: "" }] }], materiel: [], miseEnPlace: [], etapes: [{ titre: "Préparer", texte: "Tout mélanger.", duree_min: 5, ingredients: ["farine"] }], astuces: [], base: false, nutrition: null, sport: [], origine: null, ajoute: 1760000000000, ...extra });
  const recettes = {
    rec1: R("Bœuf bourguignon de Mémé Hélène", { photo: p1, voix: [{ id: voix, qui: "Mamie Jeanne", dur: 4.2, type: "audio/webm", ajoute: 1760000000001 }], histoire: "Le plat des dimanches d'hiver, à Noël surtout.", maNote: "Encore meilleur réchauffé : « 2 jours après »." }),
    rec2: R("Tarte aux mirabelles 🍑✨ façon grand-père", { type: "sucré", categorie: "Tarte", themes: ["été"], resume: "Çà & là : à l'œuf, crème fraîche (30 %) — 100 % maison 👵🏽" }),
    rec3: R("Crème brûlée à la vanille", { type: "sucré", categorie: "Crème", ingredients: [{ groupe: "Pour la crème", items: [{ q: 0.5, unite: "l", nom: "lait entier", note: "" }, { q: 37.5, unite: "cl", nom: "crème", note: "bien froide" }, { q: 1.25, unite: "c. à café", nom: "fleur de sel", note: "" }, { q: 0.333, unite: "", nom: "gousse de vanille", note: "" }, { q: null, unite: "", nom: "sucre roux", note: "à volonté" }] }], nutrition: { kcal: 320, proteines: 6, glucides: 24, lipides: 22 } }),
    rec4: R("Pot-au-feu très long", { etapes: [{ titre: "La cuisson lente", texte: long, duree_min: 180.5, ingredients: [] }, { titre: "Servir", texte: "Ligne 1\nLigne 2\n\tavec tabulation et \\ barre oblique", duree_min: null, ingredients: [] }] }),
    rec5: R("Gâteau au yaourt à deux photos", { type: "sucré", categorie: "Gâteau", photo: p2, etapes: [{ titre: "Cuire", texte: "Au four à 180 °C.", duree_min: 35, ingredients: [], image: p3 }], portions: 8 }),
    rec6: R("Sauce « chimichurri » <maison> & citron", { categorie: "Sauce", base: true, lien: "https://example.invalid/sauce?a=1&b=2", ingredients: [{ groupe: "", items: [{ q: 2.5, unite: "c. à soupe", nom: "persil haché", note: "plat" }] }] }),
  };
  for (const [id, d] of Object.entries(recettes)) await db.collection("recettes").doc(id).set(d);
  await db.collection("albums").doc("livre1").set({ titre: "Les dimanches chez Mémé 🍲", sous: "Recettes de famille", par: "Jeanne & Éloïse", dedicace: "Elle disait \"pas trop cuit\" <3", theme: "tomate", recettes: ["rec1", "rec2", "rec5"], notes: { rec1: "La préférée de papi." }, maj: 1760000000002 });
  await db.collection("liens").doc("lien1").set({ url: "https://example.invalid/recettes/gratin?utm=x&p=2", ajoute: 1760000000003, statut: "à importer" });
  await db.collection("proches").doc(procheKey("Mamie Jeanne")).set({ nom: "Mamie Jeanne", mot: "Son secret : « une pincée de cannelle » 🤫 et du `vrai` beurre.", photo: p4, maj: 1760000000004 });
  await db.collection("reglages").doc("gouts").set({ regime: "vegetarien", allergies: ["gluten", "arachide"], pasAime: "céleri, andouillette", goal: "" });
  await db.collection("reglages").doc("tuto").set({ tuto_v1: 1, tuto_recette: 1, tuto_tab_compte: 1, tuto_tab_scan: 1, theme: "light" });
}

/* ---------- lecture directe de la base locale ---------- */
async function lireBase() {
  const d = await new Promise((o, k) => { const r = indexedDB.open("mijonote", 1); r.onsuccess = () => o(r.result); r.onerror = () => k(r.error); });
  const tout = (s) => new Promise((o, k) => { const t = d.transaction(s).objectStore(s), a = t.getAllKeys(), b = t.getAll(); t.transaction.oncomplete = () => o(a.result.map((key, i) => [key, b.result[i]])); t.transaction.onerror = () => k(t.transaction.error); });
  const docs = Object.fromEntries(await tout("docs")), blobs = {};
  for (const [id, b] of await tout("blobs")) {
    const u = new Uint8Array(await b.arrayBuffer()); let s = ""; for (const c of u) s += String.fromCharCode(c);
    blobs[id] = { type: b.type, data: btoa(s) };
  }
  d.close();
  return { docs, blobs };
}

/* ---------- pilotage de l'appli ---------- */
const dialogues = []; let reponse = true;
async function ouvrir(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => typeof loaded !== "undefined" && loaded && db && assets && downloads && window.Account && window.Account.user && navigator.serviceWorker.controller, null, { timeout: 30000 });
}
async function monCompte(page) {
  if (!(await page.locator("#importIn").count())) {
    await ouvrir(page, page.url());
    await page.locator('[data-go="compte"]').first().click();
  }
  await page.locator('[data-acc="export"]').waitFor();
}
const viderToast = (page) => page.evaluate(() => { const t = document.getElementById("toast"); if (t) t.textContent = ""; });
async function toast(page, motif) {
  try { await page.waitForFunction((m) => new RegExp(m).test(document.getElementById("toast")?.textContent || ""), motif.source, { timeout: 20000 }); }
  catch { throw new Echec(`message attendu /${motif.source}/ jamais affiché (dernier message : « ${await page.evaluate(() => document.getElementById("toast")?.textContent || "")} »)`); }
  return page.locator("#toast").textContent();
}
async function sauvegarder(page) {
  await monCompte(page); await viderToast(page);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.locator('[data-acc="export"]').click()]);
  const chemin = join(TMP, dl.suggestedFilename());
  await dl.saveAs(chemin);
  await toast(page, /Sauvegarde prête/);
  return chemin;
}
// choisit le fichier avec « Restaurer un carnet » ; accepter = réponse à la question de confirmation, s'il y en a une
async function restaurer(page, fichier, motif, accepter = true) {
  await monCompte(page); await viderToast(page);
  dialogues.length = 0; reponse = accepter;
  await page.locator("#importIn").setInputFiles(fichier);
  return toast(page, motif);
}
const base = (page) => page.evaluate(lireBase);

/* ---------- le test ---------- */
let serveur, navigateur;
try {
  const site = construire();
  serveur = await servir(site);
  const origine = `http://127.0.0.1:${serveur.address().port}`;
  // ceinture et bretelles : aucun nom de domaine n'est résolu, même pour une requête qui échapperait à l'interception
  navigateur = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  const contexte = await navigateur.newContext({ locale: "fr-FR", acceptDownloads: true });
  await fauxReseau(contexte, origine);
  await contexte.addInitScript(preparerStockage, { user: USER });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("dialog", (d) => { dialogues.push(d.message()); return reponse ? d.accept() : d.dismiss(); });

  await ouvrir(page, origine + "/");
  await page.evaluate(remplirCarnet);
  await ouvrir(page, origine + "/");
  const avant = await base(page);
  const nb = (b, col) => Object.keys(b.docs).filter((k) => k.startsWith(col + "/")).length;
  verifier(nb(avant, "recettes") === 6 && Object.keys(avant.blobs).length === 5, "le carnet d'essai n'a pas été rempli comme prévu");
  ok("carnet d'essai rempli : 6 recettes, 4 photos, 1 note vocale, 1 livre, 1 lien, 1 proche, 2 réglages");

  // Voulu par l'appli (fonction hardenAny) : hors recettes, les caractères " < > ` deviennent ” ‹ › ’
  // (dès la lecture pour les livres, à la restauration pour le reste).
  const HTY = { '"': "”", "<": "‹", ">": "›", "`": "’" };
  const attendu = Object.fromEntries(Object.entries(avant.docs).map(([k, v]) => [k, k.startsWith("recettes/") ? v : JSON.parse(JSON.stringify(v), (_, x) => (typeof x === "string" ? x.replace(/["<>`]/g, (c) => HTY[c]) : x))]));
  const fichier = await sauvegarder(page);
  const sauvegarde = JSON.parse(readFileSync(fichier, "utf8"));
  verifier(sauvegarde.app === "mijonote" && sauvegarde.v === 1, "le fichier n'a pas l'en-tête d'une sauvegarde Mijonote");
  const dansFichier = {};
  for (const [col, liste] of Object.entries(sauvegarde.docs)) for (const x of liste) dansFichier[`${col}/${x.id}`] = x.d;
  const livres = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k.startsWith("albums/") ? attendu[k] : v]));
  identiques(livres(avant.docs), dansFichier, "Le fichier de sauvegarde ne contient pas tout le carnet");
  identiques(avant.blobs, sauvegarde.blobs, "Les photos du fichier diffèrent de celles du carnet");
  ok("« Sauvegarder mon carnet » : le fichier contient tout, photos identiques octet par octet");

  await page.evaluate(() => window.AcctAutreCompte()); // la fonction de l'appli qui vide le téléphone (la session reste)
  const vide = await base(page);
  verifier(!Object.keys(vide.docs).length && !Object.keys(vide.blobs).length, "la base n'est pas vide après effacement");
  await ouvrir(page, origine + "/");
  const neuf = await base(page);
  verifier(!nb(neuf, "recettes") && !nb(neuf, "albums") && !nb(neuf, "liens") && !nb(neuf, "proches") && !Object.keys(neuf.blobs).length, "le carnet n'est pas vide avant la restauration");
  ok("carnet entièrement vidé (base et stockage local)");

  await restaurer(page, fichier, /6 recettes importées/);
  verifier(dialogues.every((m) => /réglages/.test(m)), `question inattendue sur un téléphone vide : ${dialogues}`);
  const apres = await base(page);
  for (const col of ["recettes", "albums", "liens", "proches", "reglages"]) {
    const filtre = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(col + "/")));
    identiques(filtre(attendu), filtre(apres.docs), `Après restauration, « ${col} » diffère`);
  }
  ok("restauration : recettes, livre, lien, proche et réglages identiques champ par champ");
  identiques(avant.blobs, apres.blobs, "Après restauration, les photos ou la note vocale diffèrent");
  await ouvrir(page, origine + "/");
  const servies = await page.evaluate(async (ids) => Promise.all(ids.map(async (id) => (await fetch(pic(id))).ok)), Object.keys(avant.blobs));
  verifier(servies.every(Boolean), "une photo restaurée ne s'affiche pas");
  ok("photos et note vocale identiques octet par octet, et bien servies à l'écran");

  const reference = await base(page);
  await restaurer(page, fichier, /6 recettes importées/);
  await restaurer(page, fichier, /6 recettes importées/);
  verifier(!dialogues.length, `restaurer un carnet inchangé ne devrait poser aucune question : ${dialogues}`);
  identiques(reference, await base(page), "Restaurer deux fois a changé le carnet (doublons ?)");
  ok("restaurer deux fois de suite : aucun doublon, rien de changé");

  const abime = join(TMP, "abime.json");
  writeFileSync(abime, readFileSync(fichier).subarray(0, Math.floor(readFileSync(fichier).length / 2)));
  await restaurer(page, abime, /Fichier illisible/);
  identiques(reference, await base(page), "Un fichier abîmé a modifié le carnet");
  ok("fichier abîmé (coupé en deux) : « Fichier illisible », rien d'effacé");

  const autre = join(TMP, "autre-appli.json");
  writeFileSync(autre, JSON.stringify({ app: "cozyspots", v: 1, docs: { recettes: [{ id: "intrus", d: { titre: "Intrus" } }] }, blobs: {} }));
  await restaurer(page, autre, /n'est pas une sauvegarde Mijonote/);
  identiques(reference, await base(page), "Le fichier d'une autre appli a modifié le carnet");
  ok("fichier d'une autre appli : refusé, rien de changé");

  await page.evaluate(async () => { await db.collection("recettes").doc("rec2").update({ titre: "Tarte corrigée après la sauvegarde" }); await db.collection("recettes").doc("rec4").delete(); });
  await restaurer(page, fichier, /recettes? importées?/, false);
  verifier(dialogues.length === 1 && /1 recette de ton carnet a changé/.test(dialogues[0]), `question de confirmation attendue, obtenu : ${JSON.stringify(dialogues)}`);
  let etat = await base(page);
  verifier(etat.docs["recettes/rec2"].titre === "Tarte corrigée après la sauvegarde", "« Annuler » : la version actuelle de la recette a été écrasée");
  identiques(reference.docs["recettes/rec4"], etat.docs["recettes/rec4"], "« Annuler » : la recette supprimée n'a pas été remise");
  verifier(nb(etat, "recettes") === 6, "« Annuler » : le nombre de recettes n'est pas 6");
  ok("recette modifiée puis « Annuler » : version actuelle gardée, recette manquante ajoutée");

  await restaurer(page, fichier, /6 recettes importées/, true);
  verifier(dialogues.length === 1, "« OK » : la question de confirmation n'a pas été posée");
  identiques(reference, await base(page), "« OK » n'a pas remis la version de la sauvegarde");
  ok("même cas avec « OK » : la version de la sauvegarde est remise");

  // allergies : toujours là après une restauration sur carnet vide, puis un toucher sur une autre allergie
  await page.evaluate(() => window.AcctAutreCompte());
  await ouvrir(page, origine + "/");
  await restaurer(page, fichier, /6 recettes importées/);
  await page.locator('[data-gout="allergies"][data-v="sesame"]').click();
  const coche = (v) => page.locator(`[data-gout="allergies"][data-v="${v}"]`).getAttribute("aria-pressed");
  for (const v of ["gluten", "arachide", "sesame"]) verifier((await coche(v)) === "true", `allergie « ${v} » pas cochée après restauration puis un toucher`);
  await page.waitForFunction(async () => ((await db.collection("reglages").doc("gouts").get()).data().allergies || []).includes("sesame"));
  identiques(["gluten", "arachide", "sesame"], (await base(page)).docs["reglages/gouts"].allergies, "Les allergies restaurées ont été effacées au premier toucher");
  ok("allergies restaurées : cochées à l'écran, et gardées après un toucher sur une autre");

  // une photo citée mais illisible : la sauvegarde se fait quand même, et le message le dit
  const idPerdu = (await base(page)).docs["recettes/rec1"].photo;
  await page.evaluate((id) => new Promise((o, k) => { const r = indexedDB.open("mijonote", 1); r.onsuccess = () => { const t = r.result.transaction("blobs", "readwrite"); t.objectStore("blobs").delete(id); t.oncomplete = () => { r.result.close(); o(); }; t.onerror = () => k(t.error); }; }), idPerdu);
  const fichierTroue = await sauvegarder(page);
  const msg = await page.locator("#toast").textContent();
  verifier(/1 photo n'a pas pu être ajoutée/.test(msg), `message de photo manquante attendu, obtenu : « ${msg} »`);
  verifier(!JSON.parse(readFileSync(fichierTroue, "utf8")).blobs[idPerdu], "la photo perdue est quand même dans le fichier");
  ok("photo illisible : sauvegarde faite, et « 1 photo n'a pas pu être ajoutée » est affiché");

  // bilan par catégorie : ce qu'a rendu la restauration sur carnet vide (étape 4), comparé au carnet de départ
  const bilan = (nom, a, b) => { // réglages et fiches comparés à « attendu » (caractères adoucis voulus par l'appli)
    let garde = 0, modifie = 0, perdu = 0;
    for (const [k, v] of Object.entries(a)) if (!(k in b)) perdu++; else if (differences(v, b[k]).length) modifie++; else garde++;
    console.log(`  ${nom.padEnd(12)} conservé ${garde} · modifié ${modifie} · perdu ${perdu}`);
  };
  console.log("\nBilan après restauration :");
  for (const [nom, col] of [["recettes", "recettes"], ["photos+voix", null], ["livres", "albums"], ["liens", "liens"], ["proches", "proches"], ["réglages", "reglages"]]) {
    const filtre = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(col + "/")));
    if (col) bilan(nom, filtre(attendu), filtre(apres.docs)); else bilan(nom, avant.blobs, apres.blobs);
  }

  verifier(!interdits.length, `appels à l'IA pendant le test (bloqués) : ${interdits}`);
  verifier(!erreurs.length, `erreurs JavaScript dans l'appli : ${erreurs.join(" | ")}`);
  console.log("\nRÉUSSI : sauvegarde et restauration conformes.");
} catch (e) {
  console.error("\nÉCHEC : " + (e instanceof Echec ? e.message : e.stack || e));
  process.exitCode = 1;
} finally {
  await navigateur?.close();
  serveur?.closeAllConnections(); serveur?.close();
  rmSync(TMP, { recursive: true, force: true });
}
