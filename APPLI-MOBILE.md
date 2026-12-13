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

## Reste à faire pour publier
1. **Compte Apple Developer** (99 €/an) : créer l'appli `fr.officinadisegni.mijonote` dans App Store Connect,
   puis ajouter la signature (certificat + profil) aux secrets GitHub pour envoyer sur TestFlight.
2. **Compte Google Play** (25 $) : créer l'appli `fr.officinadisegni.mijonote`, clé de signature, test fermé.
3. **Gemini payant** avant l'ouverture au public (l'offre gratuite est interdite pour des utilisateurs européens).
4. **E-mails** : brancher un SMTP (Brevo) dans Supabase, sinon les e-mails de confirmation ne partent pas.
5. Fiche du store : textes, captures d'écran, réponses « confidentialité » (données : e-mail, recettes, photos, voix ;
   mesure d'audience anonyme ; pas de pistage).
