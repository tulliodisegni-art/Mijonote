// Capture de l'écran d'achat Mijonote+ pour la relecture d'Apple (« App Review screenshot » de chaque abonnement).
// Depuis la racine du dépôt : node stores/app-store/capture_abonnement.mjs   (Playwright + Chromium déjà installés)
// L'iPhone et la boutique sont simulés ; aucun réseau, aucun fichier de web/ modifié.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright"); // require : trouve aussi l'installation globale
const ici = path.dirname(fileURLToPath(import.meta.url)), racine = path.resolve(ici, "../..");
const site = path.join(racine, "_site"), sortie = path.join(ici, "captures", "relecture-abonnement.png");
const ORIGINE = "https://appli.local";
execFileSync("python3", ["scripts/build.py"], { cwd: racine, stdio: "inherit" });

const navigateur = await chromium.launch();
const page = await navigateur.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "fr-FR", serviceWorkers: "block" });
// account.js est remplacé par un faux compte : le serveur (rpc mj_lecture) « ouvre » Mijonote+ avec une clé factice.
const COMPTE = `window.Account = { user: { id: "relecture", email: "relecture@exemple.invalid" }, ready: Promise.resolve(null), push() {}, flush() {}, pending: () => 0,
  isFirstSync: () => false, horsLigne: () => false, pullAll: async () => [], listBlobs: async () => [],
  sb: { rpc: async (nom) => ({ data: nom === "mj_lecture" ? { ok: true, formule: "gratuit", restant: 0, par_mois: 5, cles: { ios: "appl_factice", android: "" } } : null, error: null }),
    functions: { invoke: async () => ({ data: null, error: null }) } } };`;
await page.route("**/*", (route) => {
  const u = new URL(route.request().url());
  const f = path.join(site, u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname));
  if (u.origin !== ORIGINE || !existsSync(f) || !statSync(f).isFile()) return route.abort();
  const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" }[path.extname(f)];
  const corps = u.pathname === "/account.js" ? COMPTE : u.pathname === "/compte.js" ? "" : readFileSync(f);
  return route.fulfill({ body: corps, contentType: type ? `${type}; charset=utf-8` : "application/octet-stream" });
});
await page.addInitScript(() => {
  localStorage.setItem("gate.mijonote.ok", "1"); // pas d'écran d'invitation
  const offre = (identifier, priceString) => ({ product: { identifier, priceString } });
  const Purchases = {
    configure: async () => {}, logIn: async () => ({}), addCustomerInfoUpdateListener: async () => {},
    getCustomerInfo: async () => ({ customerInfo: { entitlements: { active: {} } } }),
    getOfferings: async () => ({ current: { availablePackages: [offre("mijonoteplus_mensuel", "2,99 €"), offre("mijonoteplus_annuel", "24,99 €")] } }),
  };
  const muet = new Proxy({}, { get: (_, n) => (n === "then" ? undefined : async () => ({})) });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: { Purchases }, registerPlugin: () => muet };
});
await page.goto(ORIGINE + "/", { waitUntil: "load" });
await page.waitForFunction(() => window.MJ && window.MJ.formule);
await page.waitForTimeout(1500);
// comme dans l'appli : on demande la formule au serveur (ce qui donne la clé), puis on montre l'écran
await page.evaluate(async () => window.MJ.formule.ecran(await window.MJ.formule.etat()));
await page.waitForFunction(() => document.querySelector('#mjplus [data-f="an"]')?.textContent.includes("24,99"));
// Rien d'autre que l'écran d'achat par-dessus : on retire les fenêtres de connexion, d'accueil ou d'information.
await page.addStyleTag({ content: "body>:not(#mjplus):not(script):not(style){visibility:hidden!important} body{background:#fff8ef!important}" });
await page.evaluate(() => document.activeElement.blur());
await page.waitForTimeout(500);
await page.screenshot({ path: sortie });
await navigateur.close();
console.log("ok", sortie);
