// Recopie dans la fonction serveur « mijonote » les consignes de lecture de l'appli (catégories, schéma d'une recette, règles),
// pour que la recette lue depuis la fenêtre « Partager › Mijonote » soit rangée exactement comme dans l'appli.
// À relancer après un changement de CATS, ENVIES, SCHEMA ou RULES dans src/mijonote.html : node scripts/consignes_serveur.mjs
import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync(new URL("../src/mijonote.html", import.meta.url), "utf8");
const bout = (debut, fin) => { const i = html.indexOf(debut); if (i < 0) throw new Error("introuvable : " + debut); const j = html.indexOf(fin, i); return html.slice(i, j + fin.length); };
const code = [bout("const CATS={", "};"), bout("const ENVIES=", "];"), bout("const PESEE_REGLE=`", "`;"), bout("const PESEE_FMT=`", "`;"), bout("const SCHEMA=`", "}`;"), bout("const RULES=`", "`;")].join("\n");
const v = new Function(code + "\nreturn {CATS,ENVIES,SCHEMA,RULES};")();
const GOALS = [...html.matchAll(/\{k:"([^"]+)",label:/g)].map((m) => m[1]).slice(0, 6);
writeFileSync(new URL("../supabase/functions/mijonote/consignes.ts", import.meta.url),
  "// Fichier fabriqué par scripts/consignes_serveur.mjs à partir de src/mijonote.html : ne pas le modifier à la main.\n" +
  `export const CATS: Record<string, string[]> = ${JSON.stringify(v.CATS)};\n` +
  `export const GOALS: string[] = ${JSON.stringify(GOALS)};\n` +
  `export const SCHEMA = ${JSON.stringify(v.SCHEMA)};\n` +
  `export const RULES = ${JSON.stringify(v.RULES)};\n`);
console.log("consignes.ts écrit", GOALS);
