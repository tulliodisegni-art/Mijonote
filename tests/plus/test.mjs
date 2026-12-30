// Mijonote+ (web/formule.js) : essai des cas d'achat avec téléphone, serveur et boutique factices. Aucun réseau.
//   node tests/plus/test.mjs      (code 1 si un cas échoue)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { chromium } = createRequire(import.meta.url)("playwright");
const formule = readFileSync(new URL("../../web/formule.js", import.meta.url), "utf8");
const ORIGINE = "https://appli.local";
const CLES = { ios: "appl_factice", android: "goog_factice" };

// Exécuté dans la page avant formule.js. s = l'état du faux serveur et de la fausse boutique (modifiable en cours d'essai).
function faux({ plateforme, s }) {
  window.__s = s;
  const t = (window.__t = { rc: [], invoke: 0, rpc: 0 });
  const muet = () => new Promise(() => {});
  // copie du comportement de mj_lecture (supabase/mijonote-plus.sql)
  const mjLecture = (compter) => {
    if (s.formule === "illimite") return { ok: true, formule: "illimite" };
    const max = s.formule === "gratuit" ? 5 : 300;
    const ok = s.lues < max;
    if (compter && ok) s.lues++;
    return { ok, formule: s.formule, cles: s.cles, par_mois: 5, restant: Math.max(0, max - s.lues), fin_essai: s.fin_essai };
  };
  window.Account = { user: { id: "u1", email: "essai@exemple.invalid" }, sb: {
    rpc: async (nom, a) => { t.rpc++; if (s.muet) return muet(); return { data: nom === "mj_lecture" ? mjLecture(a.p_compter) : null, error: null }; },
    functions: { invoke: async () => {
      t.invoke++;
      if (s.fonction === "muette") return muet();
      if (s.fonction === "panne") return { data: null, error: { message: "502" } };
      if (s.fonction === "ignore") return { data: { ok: true, plus: false }, error: null };
      if (s.achete) s.formule = "plus";
      return { data: { ok: true, plus: !!s.achete }, error: null };
    } },
  } };
  if (!plateforme) return; // site web
  const info = () => ({ entitlements: { active: s.achete ? { mijonoteplus: {} } : {} } });
  const note = (n, v) => async (...a) => { t.rc.push(n); return v(...a); };
  const offre = (identifier, priceString) => ({ product: { identifier, priceString } });
  const Purchases = {
    configure: note("configure", () => {}), logIn: note("logIn", () => ({})), addCustomerInfoUpdateListener: note("ecoute", () => {}),
    getCustomerInfo: note("info", () => ({ customerInfo: info() })),
    getOfferings: note("offres", () => ({ current: { availablePackages: [offre("mijonoteplus_mensuel", "2,99 €"), offre("mijonoteplus_annuel", "24,99 €")] } })),
    purchasePackage: note("achat", () => { if (s.annule) throw { code: "1", userCancelled: true }; s.achete = true; return { customerInfo: info() }; }),
    restorePurchases: note("restaurer", () => ({ customerInfo: info() })),
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => plateforme, Plugins: { Purchases } };
}

const navigateur = await chromium.launch();
async function ouvrir(plateforme, s = {}) {
  const contexte = await navigateur.newContext({ locale: "fr-FR" });
  const page = await contexte.newPage();
  await page.route("**/*", (r) => {
    const u = r.request().url();
    if (u === ORIGINE + "/") return r.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><meta charset="utf-8"><body><script src="formule.js"></script>' });
    if (u === ORIGINE + "/formule.js") return r.fulfill({ contentType: "text/javascript; charset=utf-8", body: formule });
    return r.abort();
  });
  await page.addInitScript(faux, { plateforme, s: { formule: "gratuit", lues: 0, cles: CLES, ...s } });
  await page.goto(ORIGINE + "/");
  await page.waitForTimeout(150); // laisse passer la vérification faite à l'ouverture
  return page;
}
// Appel avec délai : « bloqué » si la promesse ne répond jamais.
const appel = (p, code, ms = 15000) => p.evaluate(([c, ms]) => Promise.race([eval(c), new Promise((ok) => setTimeout(() => ok("sans réponse"), ms))]), [code, ms]);
const lecture = (p, ms) => appel(p, "MJ.formule.lecture()", ms);
const ecran = (p) => p.locator("#mjplus").count();
const ligne = (p) => p.evaluate(() => MJ.formule.ligne());
const trace = (p) => p.evaluate(() => window.__t);
const regler = (p, v) => p.evaluate((v) => Object.assign(window.__s, v), v);

let echecs = 0;
const verifie = (nom, vrai, detail = "") => { if (!vrai) echecs++; console.log(`${vrai ? "ok    " : "ÉCHEC "} ${nom}${!vrai && detail !== "" ? " → " + JSON.stringify(detail) : ""}`); };
async function cas(nom, fn) { try { await fn(nom); } catch (e) { verifie(nom + " (plantage)", false, e.message.split("\n")[0]); } }

for (const [pf, nom] of [["ios", "iPhone"], ["android", "Android"], ["", "site"]]) await cas(`(a) éteint, ${nom}`, async (n) => {
  const p = await ouvrir(pf, { formule: "illimite", lues: 50 });
  verifie(`${n} : lecture() et plus() permis`, (await lecture(p)) === true && (await appel(p, 'MJ.formule.plus("livre")')) === true && (await appel(p, 'MJ.formule.plus("idees")')) === true);
  verifie(`${n} : aucun écran, ligne() vide`, (await ecran(p)) === 0 && (await ligne(p)) === "");
  verifie(`${n} : RevenueCat jamais appelé`, (await trace(p)).rc.length === 0, (await trace(p)).rc);
});

await cas("(b) ouvert, 5 lectures utilisées, iPhone", async (n) => {
  const p = await ouvrir("ios", { lues: 5 });
  verifie(`${n} : lecture() → false`, (await lecture(p)) === false);
  await p.waitForFunction(() => document.querySelector('#mjplus [data-f="an"]')?.textContent.includes("24,99"), null, { timeout: 5000 });
  const texte = await p.locator("#mjplus").innerText();
  verifie(`${n} : écran d'achat (2,99 / 24,99, restaurer)`, texte.includes("2,99") && texte.includes("24,99") && texte.includes("Restaurer mes achats"), texte);
});

await cas("(c) achat réussi", async (n) => {
  const p = await ouvrir("ios", { lues: 5 });
  await lecture(p);
  await p.click('#mjplus [data-f="mois"]');
  await p.waitForSelector("#mjplus", { state: "detached", timeout: 5000 });
  verifie(`${n} : mijonote-plus appelé, écran fermé`, (await trace(p)).invoke >= 1);
  verifie(`${n} : lecture suivante permise`, (await lecture(p)) === true && (await ecran(p)) === 0);
});

await cas("(c) achat annulé", async (n) => {
  const p = await ouvrir("ios", { lues: 5, annule: true });
  await lecture(p);
  await p.click('#mjplus [data-f="an"]');
  await p.waitForFunction(() => !document.querySelector('#mjplus [data-f="an"]').disabled);
  const msg = await p.locator("#mjplus .msg").innerText();
  verifie(`${n} : écran reste, aucun message d'erreur`, (await ecran(p)) === 1 && msg.trim() === "", msg);
});

for (const [etat, nom] of [["ignore", "serveur pas au courant"], ["panne", "fonction en panne"], ["muette", "fonction qui ne répond jamais"]]) await cas(`(d) abonné, ${nom}`, async (n) => {
  const p = await ouvrir("ios", { lues: 5, achete: true, fonction: etat });
  const r = await lecture(p);
  verifie(`${n} : lecture() permise (en moins de 15 s)`, r === true && (await ecran(p)) === 0, r);
});

for (const pf of ["ios", "android"]) await cas(`(e) ouvert, clé ${pf} absente`, async (n) => {
  const p = await ouvrir(pf, { lues: 5, cles: { ...CLES, [pf]: "" } });
  verifie(`${n} : jamais bloqué`, (await lecture(p)) === true && (await appel(p, 'MJ.formule.plus("livre")')) === true && (await ecran(p)) === 0 && (await ligne(p)) === "");
  verifie(`${n} : RevenueCat jamais appelé`, (await trace(p)).rc.length === 0, (await trace(p)).rc);
});

await cas("(f) serveur muet", async (n) => {
  const p = await ouvrir("ios", { lues: 5, muet: true });
  const debut = Date.now(), r = await lecture(p), s = (Date.now() - debut) / 1000;
  verifie(`${n} : lecture permise après environ 6 s`, r === true && s > 5 && s < 8 && (await ecran(p)) === 0, { r, s });
});

await cas("(g) site ouvert, 5 lectures utilisées", async (n) => {
  const p = await ouvrir("", { lues: 5 });
  verifie(`${n} : lecture() → false, écran`, (await lecture(p)) === false && (await ecran(p)) === 1);
  verifie(`${n} : aucun bouton d'achat actif`, (await p.locator("#mjplus .go:not([disabled]), #mjplus [data-f]").count()) === 0);
});

for (const [pf, nom] of [["ios", "iPhone"], ["", "site"]]) await cas(`(h) refermé après ouverture, ${nom}`, async (n) => {
  const p = await ouvrir(pf, { lues: 5 });
  await lecture(p);
  await p.click("#mjplus .no");
  await regler(p, { formule: "illimite" });
  verifie(`${n} : lecture() et plus() libres sans recharger`, (await lecture(p)) === true && (await appel(p, 'MJ.formule.plus("livre")')) === true && (await ecran(p)) === 0);
  verifie(`${n} : ligne « Mijonote+ » disparue de Mon compte`, (await ligne(p)) === "", await ligne(p));
});

await cas("Mon compte, compteur", async (n) => {
  const p = await ouvrir("ios");
  for (let i = 0; i < 3; i++) await lecture(p);
  const l = await ligne(p);
  verifie(`${n} : après 3 lectures, il en reste 2`, l.includes("Il te reste 2 lectures"), l.replace(/<[^>]+>/g, " ").trim());
});

for (const [pf, nom] of [["ios", "iPhone"], ["", "site"]]) await cas(`(i) garde-fou 300, ${nom}`, async (n) => {
  const p = await ouvrir(pf, { formule: "plus", lues: 300 });
  verifie(`${n} : lecture() → false`, (await lecture(p)) === false);
  const msg = await p.locator("[role=status]").allInnerTexts();
  verifie(`${n} : message, pas d'écran de vente`, (await ecran(p)) === 0 && msg.some((m) => m.includes("maximum de lectures")), msg);
});

await cas("(j) semaine d'essai", async (n) => {
  const p = await ouvrir("ios", { formule: "essai", fin_essai: new Date(Date.now() + 3 * 864e5 - 6e4).toISOString() });
  await p.waitForSelector("#mjessai", { timeout: 3000 });
  const b = await p.locator("#mjessai").innerText(), l = await ligne(p);
  verifie(`${n} : bandeau « sans compter pendant 3 jours »`, b.includes("sans compter pendant 3 jours") && b.includes("5 par mois"), b);
  verifie(`${n} : ligne de Mon compte (3 jours, Découvrir)`, l.includes("encore 3 jours") && l.includes("Découvrir Mijonote+"), l);
  verifie(`${n} : lecture et livre permis`, (await lecture(p)) === true && (await appel(p, 'MJ.formule.plus("livre")')) === true && (await ecran(p)) === 0);
});

await navigateur.close();
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : "\nTout est ok");
process.exit(echecs ? 1 : 0);
