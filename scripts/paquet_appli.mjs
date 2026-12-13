// Mise à jour express des applis installées depuis l'App Store et Google Play.
// Lancé à chaque mise en ligne du site : fabrique le code web de l'appli (www/, comme pour les stores),
// le met en ligne avec le site dans appli/web-<numéro>.zip et écrit appli/maj.json, que l'appli lit au démarrage
// (native.js). Seules les applis dont le numéro est dans appli-natifs.json le téléchargent : une version en cours
// de vérification chez Apple ou Google garde son code d'origine (voir APPLI-MOBILE.md).
// Usage : node scripts/paquet_appli.mjs <dossier du site>
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.argv[2]) throw new Error("Usage : node scripts/paquet_appli.mjs <dossier du site>");
const site = resolve(process.argv[2]);
const root = fileURLToPath(new URL("..", import.meta.url));
const www = join(root, "www");

execFileSync(process.execPath, [join(root, "scripts", "build_www.mjs")], { stdio: "inherit", env: { ...process.env, APPLI_EXPRESS: "1" } });

const version = (/window\.APPLI_VERSION="([0-9a-f]{12})"/.exec(readFileSync(join(www, "index.html"), "utf8")) || [])[1];
if (!version) throw new Error("www/index.html : numéro du code introuvable");
const SITE = (/const SITE = "(https:\/\/[^"]+\/)"/.exec(readFileSync(join(www, "native.js"), "utf8")) || [])[1];
if (!SITE) throw new Error("www/native.js : adresse du site introuvable");

// Le paquet : fichiers et dossiers dans un ordre fixe, avec une date fixe (même code = même fichier), sans fichier caché.
const entries = [];
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = join(d, e.name), rel = relative(www, p).split(sep).join("/");
    entries.push(e.isDirectory() ? rel + "/" : rel);
    if (e.isDirectory()) walk(p);
  }
};
walk(www);
entries.sort();
if (!entries.includes("index.html")) throw new Error("www/index.html manquant");
const fixe = new Date("2026-01-01T00:00:00Z");
for (const f of entries) utimesSync(join(www, f), fixe, fixe);

const dir = join(site, "appli");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const nom = `web-${version}.zip`;
execFileSync("zip", ["-q", "-X", join(dir, nom), "-@"], { cwd: www, input: entries.join("\n") + "\n" });
const checksum = createHash("sha256").update(readFileSync(join(dir, nom))).digest("hex");

const liste = join(root, "appli-natifs.json");
const natifs = existsSync(liste) ? JSON.parse(readFileSync(liste, "utf8")).natifs || [] : [];
if (!Array.isArray(natifs) || natifs.some((n) => typeof n !== "string")) throw new Error("appli-natifs.json : « natifs » doit être une liste de numéros entre guillemets");
writeFileSync(join(dir, "maj.json"), JSON.stringify({ version, url: SITE + "appli/" + nom, checksum, natifs }, null, 1) + "\n");
console.log(`Code de l'appli ${version} : ${entries.length} éléments, ${(statSync(join(dir, nom)).size / 1048576).toFixed(1)} Mo. Applis qui le reçoivent : ${natifs.length ? natifs.join(", ") : "aucune pour l'instant"}.`);
