// Prépare le dossier www/ que Capacitor met dans l'appli iPhone / Android, à partir du site construit dans _site/
// (lancer d'abord « python3 scripts/build.py »). Différences avec le site :
// - pas d'écran d'invitation (gate.js) : l'appli des stores est ouverte à tous, avec un compte ;
// - pas de service worker (native.js sert les photos) ni des pages faites pour les proches (elles restent sur le site).
// Usage : python3 scripts/build.py && node scripts/build_www.mjs   (puis « npx cap sync »)
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const site = join(root, "_site"), out = join(root, "www");
if (!existsSync(join(site, "index.html"))) throw new Error("_site/ manquant : lancer d'abord python3 scripts/build.py");
rmSync(out, { recursive: true, force: true });
const skip = new Set(["sw.js", "gate.js", "manifest.webmanifest", "proche.html", "ecoute.html", "recette.html"]);
// pas de fichier caché
const garder = (rel) => !skip.has(rel) && !rel.split(/[\\/]/).some((p) => p.startsWith("."));
cpSync(site, out, { recursive: true, filter: (src) => src === site || garder(src.slice(site.length + 1)) });

const page = join(out, "index.html");
let html = readFileSync(page, "utf8");
const gate = /<script>window\.GATE_CFG=[\s\S]*?<\/script><script src="gate\.js"><\/script>/;
if (!gate.test(html)) throw new Error("index.html : réglages de l'écran d'invitation introuvables");
html = html.replace(gate, "").replace('<link rel="manifest" href="manifest.webmanifest">', "");
if (!html.includes('<script src="native.js"></script>')) throw new Error("index.html doit charger native.js");
// iPhone : pas de zoom automatique quand on touche un champ (texte < 16 px). Sinon l'appli restait zoomée,
// car Capacitor bloque le pincement : on ne pouvait plus dézoomer (signalé le 18/12/2026).
const VIEWPORT = '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">';
const sansZoom = (h) => { const re = /<meta name="?viewport"? content="[^"]*">/; if (!re.test(h)) throw new Error("index.html : balise viewport introuvable"); return h.replace(re, VIEWPORT); };
html = sansZoom(html);
writeFileSync(page, html);
console.log("www/ prêt");
