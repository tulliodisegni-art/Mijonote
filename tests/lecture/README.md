# Banc d'essai de la lecture des recettes

Il rejoue 20 réponses d'IA enregistrées dans le vrai code de lecture (`lire.ts`, chargé sans le modifier).
**Coût : zéro**, aucun appel à une IA ni à Supabase (réseau, base et clés sont faux). Il faut Node 22.13 ou plus récent, rien à installer.

```
node tests/lecture/test.mjs              # code de sortie 1 si une note baisse ou si un cas coûte plus d'appels IA
node tests/lecture/test.mjs --maj-seuil  # enregistre les notes actuelles (après un progrès voulu)
```

- `cas/` : un fichier par cas (entrée, réponses de l'IA, résultat attendu).
- `seuil.json` : les notes et le nombre d'appels à ne pas dépasser.
- Note sur 100 : ingrédients trouvés 35, quantités et unités 30, étapes 15, titre/type/portions 20 ; « [object Object] » ou plantage = 0.

## Ce que ça mesure, et pas
Les réponses d'IA du corpus ont été **écrites à la main** avec des pièges réalistes. La note dit donc si le code
digère bien les réponses, pas si l'IA lit bien. Les consignes (`consignes.ts`) ne sont pas évaluées ici.

## Essai réel (payant)
`ESSAI=la_cle node tests/lecture/essai-reel.mjs` : environ 40 appels à Claude Haiku pour tout le corpus
(ou `... essai-reel.mjs 01 14` pour quelques cas). Il affiche les temps et la note, sans toucher au seuil.
Les liens du corpus sont inventés : si le serveur en tire quand même du texte, le script le signale.
