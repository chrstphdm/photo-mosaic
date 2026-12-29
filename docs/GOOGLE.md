# Google Photos (import local)

Créer ou réutiliser un projet Google Cloud, activer Google Photos Picker API, configurer l'écran de consentement et un client OAuth Web dont le redirect URI est exactement `http://localhost:8765/auth/google/callback` (adapter si le port est changé). Ajouter son compte aux utilisateurs de test si nécessaire.

Télécharger le JSON du client OAuth dans `~/.config/photo-mosaic/oauth-client.json` (ou définir `PHOTO_MOSAIC_OAUTH_CONFIG` vers un fichier externe au dépôt). Ne jamais le commiter. L'atelier local propose Google Photos ; ouvrir les liens de connexion puis de sélection, confirmer et revenir dans l'atelier. Aucun jeton persistant ou serveur distant de l'application. Le token est utilisé en mémoire puis oublié ; la session Picker est supprimée au mieux.

Scope unique `photospicker.mediaitems.readonly`. Maximum 100 éléments par opération, limites locales inchangées. Vidéos ignorées, échecs signalés, import partiel conservé. Google Photos ne garantit pas des octets ou pixels identiques au fichier d'origine ; pour cela préférer fichiers locaux ou Drive. Les albums partagés accessibles dans Google Photos ne sont pas nécessairement disponibles dans Picker. L'autorisation Google réelle reste à vérifier avec un compte test avant recette V1.
