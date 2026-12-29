# Google Photos (import local)

Créer ou réutiliser un projet Google Cloud, activer Google Photos Picker API, configurer l'écran de consentement et un client OAuth Web dont le redirect URI est exactement `http://localhost:8765/auth/google/callback` (adapter si le port est changé). Ajouter son compte aux utilisateurs de test si nécessaire.

Télécharger le JSON du client OAuth dans `~/.config/photo-mosaic/oauth-client.json` (ou définir `PHOTO_MOSAIC_OAUTH_CONFIG` vers un fichier externe au dépôt). Ne jamais le commiter. L'atelier local propose Google Photos ; ouvrir les liens de connexion puis de sélection, confirmer et revenir dans l'atelier. Aucun jeton persistant ou serveur distant de l'application. Le token est utilisé en mémoire puis oublié ; la session Picker est supprimée au mieux.

Scope unique `photospicker.mediaitems.readonly`. Maximum 100 éléments par opération, limites locales inchangées. Vidéos ignorées, échecs signalés, import partiel conservé. Google Photos ne garantit pas des octets ou pixels identiques au fichier d'origine ; pour cela préférer fichiers locaux ou Drive. Les albums partagés accessibles dans Google Photos ne sont pas nécessairement disponibles dans Picker. L'autorisation Google réelle reste à vérifier avec un compte test avant recette V1.

## Google Drive

Activer Drive API et Google Picker API sur le même projet Cloud. Configurer le scope `https://www.googleapis.com/auth/drive.file` dans le consentement, le client Web ci-dessus, et l'origine JavaScript autorisée `http://localhost:8765`. Créer une clé API restreinte à cette origine (référents HTTP) et à Google Picker API. Exporter `GOOGLE_PICKER_API_KEY` et `GOOGLE_CLOUD_PROJECT_NUMBER` avant `npm start` ; ne publier aucune valeur de configuration. Le numéro de projet est numérique (pas l'identifiant textuel).

Ouvrir l'atelier via `http://127.0.0.1:8765` ; l'onglet Picker reste isolé sur `localhost` et n'a pas accès au jeton de l'atelier. Ouvrir un dossier dans le sélecteur, sélectionner les fichiers eux-mêmes, confirmer. Aucun listage récursif ni scope Drive global. Le téléchargement alt=media est contrôlé par la taille et SHA-256 et/ou MD5 transmis par Drive, avant import ; les dimensions annoncées par Drive sont comparées au fichier décodé lorsque disponibles (orientation prise en compte). Un fichier sans empreinte est signalé comme non vérifié. Dossiers, fichiers non image, impossibles à télécharger ou tronqués sont refusés. Recette réelle requise.
