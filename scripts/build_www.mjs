// Prépare le dossier www/ que Capacitor met dans l'appli iPhone / Android, à partir du site construit dans _site/
// (lancer d'abord « python3 scripts/build.py »). Différences avec le site :
// - pas d'écran d'invitation (gate.js) : l'appli des stores est ouverte à tous, avec un compte ;
// - pas de service worker (native.js sert les photos) ni des pages faites pour les proches (elles restent sur le site).
// Usage : python3 scripts/build.py && node scripts/build_www.mjs   (puis « npx cap sync »)
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const site = join(root, "_site"), out = join(root, "www");
if (!existsSync(join(site, "index.html"))) throw new Error("_site/ manquant : lancer d'abord python3 scripts/build.py");
rmSync(out, { recursive: true, force: true });
const skip = new Set(["sw.js", "gate.js", "manifest.webmanifest", "proche.html", "ecoute.html", "recette.html"]);
// appli/ : paquet de la mise à jour express, publié avec le site (scripts/paquet_appli.mjs) ; pas de fichier caché
const garder = (rel) => !skip.has(rel) && rel !== "appli" && !rel.startsWith("appli/") && !rel.split(/[\\/]/).some((p) => p.startsWith("."));
cpSync(site, out, { recursive: true, filter: (src) => src === site || garder(src.slice(site.length + 1)) });

const page = join(out, "index.html");
let html = readFileSync(page, "utf8");
const gate = /<script>window\.GATE_CFG=[\s\S]*?<\/script><script src="gate\.js"><\/script>/;
if (!gate.test(html)) throw new Error("index.html : réglages de l'écran d'invitation introuvables");
html = html.replace(gate, "").replace('<link rel="manifest" href="manifest.webmanifest">', "");
if (!html.includes('<script src="native.js"></script>')) throw new Error("index.html doit charger native.js");
writeFileSync(page, html);

// Numéro du code de l'appli : empreinte de tous les fichiers de www/. Le même code donne le même numéro,
// dans l'appli envoyée aux stores comme dans le paquet de la mise à jour express (scripts/paquet_appli.mjs).
function empreinte(dir) {
  const h = createHash("sha256");
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      h.update(relative(dir, p).split(sep).join("/") + "\0");
      h.update(readFileSync(p));
      h.update("\0");
    }
  };
  walk(dir);
  return h.digest("hex").slice(0, 12);
}
const version = empreinte(out);
writeFileSync(page, html.replace('<script src="native.js"></script>', `<script>window.APPLI_VERSION="${version}";</script><script src="native.js"></script>`));
console.log(`www/ prêt (code ${version})`);
