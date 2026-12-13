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

## Reste à faire pour publier
1. **Compte Apple Developer** (99 €/an) : créer l'appli `fr.officinadisegni.mijonote` dans App Store Connect,
   puis ajouter la signature (certificat + profil) aux secrets GitHub pour envoyer sur TestFlight.
2. **Compte Google Play** (25 $) : créer l'appli `fr.officinadisegni.mijonote`, clé de signature, test fermé.
3. **Gemini payant** avant l'ouverture au public (l'offre gratuite est interdite pour des utilisateurs européens).
4. **E-mails** : brancher un SMTP (Brevo) dans Supabase, sinon les e-mails de confirmation ne partent pas.
5. Fiche du store : textes, captures d'écran, réponses « confidentialité » (données : e-mail, recettes, photos, voix ;
   mesure d'audience anonyme ; pas de pistage).
