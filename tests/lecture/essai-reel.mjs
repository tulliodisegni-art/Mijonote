// ESSAI RÉEL : COÛTE DES APPELS À L'IA. Jamais lancé automatiquement.
//
// Un passage complet = 20 demandes au serveur = environ 40 appels à Claude Haiku
// (2 par cas : la recette + les pesées ; plus si la recette est relue, comme pour un vrai partage).
// Le serveur limite à 60 demandes par jour et par adresse, soit 3 passages complets.
//
//   ESSAI=la_cle node tests/lecture/essai-reel.mjs                  tout le corpus
//   ESSAI=la_cle node tests/lecture/essai-reel.mjs 01 14            seulement les cas 01 et 14 (4 appels)
//
// Les réponses vont dans tests/lecture/reel/<date>/, puis sont notées (sans toucher au seuil).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const URL_FN = "https://vvxkkqcmjrwytagbxdfg.supabase.co/functions/v1/mijonote";
const APIKEY = "sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo"; // clé publique, la même que dans l'appli
const cle = process.env.ESSAI;
if (!cle) { console.error("Il faut la clé d'essai : ESSAI=... node tests/lecture/essai-reel.mjs"); process.exit(1); }

const ici = fileURLToPath(new URL(".", import.meta.url));
const choix = process.argv.slice(2);
const cas = readdirSync(join(ici, "cas")).filter((f) => f.endsWith(".json") && (!choix.length || choix.some((c) => f.startsWith(c)))).sort();
const sortie = join(ici, "reel", new Date().toISOString().slice(0, 19).replace(/:/g, "-"));
mkdirSync(sortie, { recursive: true });
console.log(`${cas.length} cas, environ ${2 * cas.length} appels à l'IA.`);

let total = 0, faits = 0;
for (const f of cas) {
  const c = JSON.parse(readFileSync(join(ici, "cas", f), "utf8"));
  const { lien, texte, langue } = c.entree;
  const t0 = Date.now();
  const r = await fetch(URL_FN, {
    method: "POST", signal: AbortSignal.timeout(150_000),
    headers: { "content-type": "application/json", apikey: APIKEY },
    body: JSON.stringify({ action: "essai", cle, texte: lien ? `${lien}\n\n${texte}` : texte, lang: langue || "fr", efforts: [], double: true }),
  }).catch((e) => ({ ok: false, status: e.message }));
  const o = r.ok ? await r.json() : null;
  const e = o?.essais?.[0];
  if (!e?.recettes) {
    console.log(`${f} : échec (${r.status})`);
    if (r.status === 404 || r.status === 429) { console.error("Clé refusée ou limite du jour atteinte : on arrête."); break; }
    continue;
  }
  const ms = Date.now() - t0;
  total += ms; faits++;
  console.log(`${f} : ${(ms / 1000).toFixed(1)} s (recette ${(e.recette_ms / 1000).toFixed(1)} s, avec la pesée ${(e.ms / 1000).toFixed(1)} s)` + (o.legende ? ` — attention, le serveur a aussi lu ${o.legende} caractères sur le faux lien` : ""));
  // le serveur rend la réponse déjà lue (pas le texte brut de l'IA) : on l'enregistre sous la même forme que le corpus
  const brut = e.recettes ? JSON.stringify({ recettes: e.recettes }) : "";
  const rep = { claude: [{ texte: brut, stop: "end_turn" }] };
  if (brut && !e.recettes.length) { rep.claude.push(rep.claude[0]); rep.gemini = brut; }
  writeFileSync(join(sortie, f), JSON.stringify({ ...c, reponses: rep, mesure: { ms, ia_ms: e.ms, recette_ms: e.recette_ms, vite: e.vite, legende: o.legende } }, null, 1));
}
if (!faits) process.exit(1);
console.log(`\nTemps moyen : ${(total / faits / 1000).toFixed(1)} s sur ${faits} cas. Réponses : ${sortie}\n`);
process.exit(spawnSync(process.execPath, [join(ici, "test.mjs"), "--dossier", sortie, "--sans-seuil"], { stdio: "inherit" }).status ?? 1);
