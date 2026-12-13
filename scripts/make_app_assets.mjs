// Fabrique les images sources de l'appli iPhone / Android à partir du logo de Mijonote (celui de l'onglet du navigateur) :
// assets/icon-only.png (1024 × 1024, carré plein sans transparence, exigé par Apple) et assets/splash*.png (écran de lancement).
// Puis « npm run icones » les décline dans toutes les tailles (dossiers ios/ et android/).
import sharp from "sharp";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const html = readFileSync(join(root, "src", "mijonote.html"), "utf8");
const m = /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml;base64,([^"]+)"/.exec(html);
if (!m) throw new Error("logo introuvable dans src/mijonote.html");
// carré plein : l'iPhone et Android arrondissent eux-mêmes les coins
// (les traits de la page de gauche n'avaient pas fill="none" : un fin liseré noir apparaissait en grand)
const src = Buffer.from(m[1], "base64").toString("utf8").replace('<g stroke="#f0b48c"', '<g fill="none" stroke="#f0b48c"');
const svg = Buffer.from(src.replace(/rx="228"/g, 'rx="0"'));
mkdirSync(join(root, "assets"), { recursive: true });
await sharp(svg, { density: 300 }).resize(1024, 1024).flatten({ background: "#c4492f" }).png().toFile(join(root, "assets", "icon-only.png"));

// écran de lancement : le logo arrondi au centre, sur le fond crème (ou brun nuit en mode sombre)
const logo = await sharp(Buffer.from(src), { density: 300 }).resize(640, 640).png().toBuffer();
for (const [name, bg] of [["splash.png", "#fff8ef"], ["splash-dark.png", "#171411"]]) {
  await sharp({ create: { width: 2732, height: 2732, channels: 3, background: bg } })
    .composite([{ input: logo, gravity: "center" }]).png().toFile(join(root, "assets", name));
}
console.log("assets/ prêt");
