# Mijonote sur l'App Store et Google Play

L'appli des stores est la même appli que le site, emballée avec **Capacitor** (dossiers `ios/` et `android/`).
Elle se fabrique sur les serveurs de GitHub : pas besoin de Mac.

## Différences avec le site
- **Pas de code d'invitation** : l'appli des stores est ouverte à tous, avec un compte (e-mail + mot de passe).
- **Photos** : sur le site, le service worker les sert ; une appli iPhone n'en a pas, c'est `web/native.js` qui les sert.
- **Partage et enregistrement** (livre PDF, sauvegarde) : feuille de partage du téléphone.
- **Pages légales et liens externes** : ouverts dans le navigateur, sur le site.
- Pas de boutons Google / Apple dans l'appli (Google refuse les connexions dans une appli emballée).
- Bouton retour d'Android : ferme la fenêtre ou la fiche ouverte, puis revient à l'accueil.

## Fabriquer les versions de test
GitHub › Actions › « Appli mobile (versions de test) » › Run workflow. À la fin, en bas de la page :
- `mijonote-android-test` : l'APK à installer sur un téléphone Android ;
- `mijonote-ios-simulateur` : l'appli pour le simulateur iPhone (Xcode).

Sur un ordinateur : `npm ci`, puis `npm run sync` (construit le site, prépare `www/`, copie dans `ios/` et `android/`).
Icônes et écran de lancement : `npm run icones` (à partir du logo de `src/mijonote.html`).

## Mise à jour express (nouveau code sans repasser par les stores)
À chaque mise en ligne, le site publie aussi le code web de l'appli : `appli/maj.json` et `appli/web-<numéro>.zip`
(fabriqués par `scripts/paquet_appli.mjs`, appelé dans `deploy.yml` après `scripts/build.py`). L'appli installée (`native.js`) lit `maj.json`
au démarrage et à chaque retour dans l'appli, télécharge le paquet en silence et le prend au démarrage suivant.
Module : `@capgo/capacitor-updater` (libre et gratuit), réglé pour ne parler à aucun serveur de Capgo
(`capacitor.config.json` : `autoUpdate` à false, adresses vides) ; rien n'est envoyé à personne.

- **Qui le reçoit** : seulement les numéros d'appli listés dans `appli-natifs.json` (ex. `"1.0"`). La liste est vide au
  départ. Ajouter un numéro seulement quand Apple **et** Google ont validé cette version : pendant leur vérification,
  l'appli garde ainsi son code d'origine, comme l'exigent les règles des stores.
- **Ce qui passe** : textes, écrans, couleurs, corrections (HTML, CSS, JavaScript). **Ce qui ne passe pas** : un nouveau
  module natif (notifications, appareil photo…), l'icône, les permissions. Pour ça, nouvelle version sur les stores, et
  retirer de la liste les anciens numéros qui n'ont pas ce module.
- **Sécurité** : le paquet est vérifié par son empreinte SHA-256. Si le nouveau code ne démarre pas en 15 secondes,
  l'appli revient seule au précédent et ne réessaie pas cette version.
- **Discrétion** : rien ne s'affiche à l'écran (Apple refuse les messages du type « mise à jour en cours »).
- Le numéro du code (`window.APPLI_VERSION`, mis par `scripts/build_www.mjs`) est l'empreinte des fichiers de `www/` :
  même code, même numéro, donc rien à télécharger.

## Envoi aux stores (TestFlight et Google Play)
Workflow `.github/workflows/stores.yml` : GitHub › Actions › « Envoi aux stores (TestFlight et Google Play) » ›
Run workflow, puis choisir iPhone, Android ou les deux, et le numéro de version (`1.0` pour la première). Le numéro de
fabrication se met tout seul (numéro du passage × 10 + essai) : il grandit toujours, même si on relance. Sur une PR qui
touche la fabrication, le même workflow fait un **essai à blanc** : tout est fabriqué (avec une clé Android jetable),
rien n'est signé par Apple ni envoyé.

**iPhone (TestFlight)** : aucun certificat à fabriquer ni à renouveler. L'archive est fabriquée sans signature, puis
Apple la signe au moment de l'envoi (« signature dans le nuage ») grâce à une clé d'API App Store Connect.
À faire une fois, quand le compte Apple Developer est validé :
1. App Store Connect › Apps › « + » › Nouvelle app : iOS, nom « Mijonote », langue Français, identifiant `fr.officinadisegni.mijonote`
   (s'il n'est pas proposé, le créer avant dans Certificates, Identifiers & Profiles › Identifiers), SKU au choix.
2. App Store Connect › Utilisateurs et accès › Intégrations › Clés d'API de l'équipe : générer une clé avec l'accès
   **Admin** (exigé pour la signature dans le nuage) et télécharger le fichier `.p8` (une seule fois possible).
   La même clé sert pour Mijonote, Cozy Spots et Jobolino.
3. Secret du dépôt (Settings › Secrets and variables › Actions › New repository secret) : `ASC_KEY_P8` (tout le
   contenu du `.p8`). Les identifiants, qui ne sont pas secrets, sont déjà écrits dans le workflow : `APPLE_TEAM_ID`
   `P5NW5SQ9Q9`, `ASC_KEY_ID` `KU6A4954ND` (clé « GitHub envoi », Admin, créée le 18/12/2026), `ASC_ISSUER_ID`
   `e61306bc-0c51-486f-8c45-6239326e8e3e`. Un secret du même nom les remplace (par exemple avec une nouvelle clé).
4. Lancer le workflow : la version arrive dans TestFlight après 10 à 30 minutes de traitement par Apple. S'ajouter
   comme testeur interne, puis l'installer avec l'appli TestFlight sur l'iPhone.

**Android (Google Play)** :
1. Clé d'envoi : un fichier `.jks` créé une fois (`keytool -genkeypair -keystore envoi.jks -alias envoi -keyalg RSA
   -keysize 2048 -validity 10000`) et gardé précieusement ; si elle est perdue, Google peut la remplacer (la clé qui
   signe vraiment l'appli reste chez Google : « signature des applis par Google Play »). Secrets :
   `ANDROID_KEYSTORE_BASE64` (le fichier en base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
2. La toute première version se dépose à la main (Google l'exige pour une nouvelle appli) : télécharger le paquet
   `.aab` du passage (rubrique « Artifacts ») et le déposer dans Play Console › Tester › Tests internes.
3. Ensuite, envoi direct en test interne (en brouillon) si le secret `PLAY_SERVICE_ACCOUNT_JSON` existe : clé JSON
   d'un compte de service Google Cloud, invité dans Play Console › Utilisateurs et autorisations avec le droit de publier.

Images des fiches (icône 512 × 512 en PNG 32 bits, captures aux tailles Apple et Google, image de présentation
1024 × 500) : dans les fichiers du projet (Bibliothèque), dossier `stores/mijonote`, faites le 17/12/2026.

## Reste à faire pour publier
1. **Compte Apple Developer** : payé le 17/12/2026, en attente de validation par Apple. Ensuite : « Envoi aux stores »
   ci-dessus (appli dans App Store Connect, clé d'API, secrets).
2. **Compte Google Play** (organisation, D-U-N-S d'OFFICINA DISEGNI) : en cours. Ensuite : créer l'appli, la clé
   d'envoi, première version à la main.
3. ~~Gemini payant~~ : fait le 16/12/2026.
4. ~~E-mails~~ : fait le 16/12/2026 (Brevo branché dans Supabase, expéditeur no-reply@officinadisegni.fr).
5. **Compte de revue** pour les vérificateurs d'Apple et de Google : le même que Jobolino (`revue@officinadisegni.fr`,
   créé par Tullio dans Supabase › projet Jobello › Authentication › Users › Add user, « Auto Confirm User » coché).
   Claude y range ensuite quelques recettes fictives (`docs`, chemins `mijonote/…`) ; leurs photos se créent toutes
   seules à l'ouverture, comme pour toute recette sans photo.
6. Fiche du store : textes et réponses « confidentialité » prêts (document « Fiches des stores ») ; images dans les
   fichiers du projet, dossier `stores/mijonote`.
