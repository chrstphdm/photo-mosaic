# Installation sur Chromebook (Linux/Crostini)

L'atelier fonctionne dans Chrome ; aucun compte Photo Mosaic, abonnement, serveur externe ni terminal au quotidien. L'installation initiale reste technique : elle est destinée à la personne qui prépare le Chromebook. La procédure nécessite Linux activé dans ChromeOS, Node.js 24 et npm, Git, ainsi que l'accès Internet initial aux dépendances et au modèle. Prévoir quelques Gio de stockage libre et vérifier ces prérequis avant de commencer.

## Une seule fois

Dans le terminal Linux, depuis un répertoire permanent :

```bash
git clone https://github.com/chrstphdm/photo-mosaic.git
cd photo-mosaic
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:model
npm run build
npm run desktop:install
```

Utiliser le code de la version qualifiée. Tant que la recette V1 n'est pas achevée, utiliser la branche de test indiquée par le mainteneur et ne pas présenter cette installation comme stable.

L'installateur crée une entrée utilisateur dans le menu des applications Linux (sans sudo), à partir des chemins absolus du répertoire et du Node actuellement installés. L'inscription effective dans le lanceur ChromeOS doit encore être vérifiée sur le Chromebook de référence. Si aucun lanceur n'apparaît, ouvrir une fois le terminal et essayer `npm run desktop:launch` ; l'atelier est aussi accessible via http://127.0.0.1:8765 après `npm start`.

## Tous les jours

- Ouvrir Photo Mosaic dans le lanceur Linux.
- Patienter au démarrage ; le navigateur s'ouvre automatiquement après contrôle de disponibilité du service local.
- Importer ses photos, composer et exporter. Pour conserver un projet, l'enregistrer avant de fermer.
- Le serveur reste actif tant que Linux fonctionne ; un second clic réutilise la session existante. Fermer l'onglet ne supprime pas les données de la session. Pour arrêter le processus local, enregistrer le projet puis arrêter Linux depuis ChromeOS. L'arrêt brutal de Linux ne garantit pas le nettoyage immédiat des données temporaires.
- Le lanceur ne modifie pas la configuration du navigateur. Il utilise `xdg-open` ; sous Crostini, l'ouverture dans Chrome doit être confirmée pendant la recette.

## Google (facultatif)

Les fichiers locaux et ZIP sont disponibles sans connexion Google. Pour Photos et Drive, configurer le projet OAuth et l'utilisateur de test selon [GOOGLE.md](GOOGLE.md). Chaque personne autorise son propre compte. Le client OAuth se trouve dans `~/.config/photo-mosaic/oauth-client.json`, hors dépôt.

Pour Drive en lancement graphique, les variables saisies dans un terminal ne sont pas forcément héritées. Créer un fichier local privé `~/.config/photo-mosaic/launcher.json` :

```json
{
  "pickerApiKey": "REMPLACER_PAR_LA_CLE_RESTREINTE",
  "cloudProjectNumber": "123456789",
  "oauthConfig": "/chemin/absolu/vers/oauth-client.json"
}
```

Le champ oauthConfig est optionnel si le JSON OAuth est à l'emplacement par défaut. Appliquer `chmod 600 ~/.config/photo-mosaic/launcher.json`. Les valeurs ci-dessus sont des exemples, pas des identifiants utilisables. Ne jamais copier le fichier dans le dépôt. Le lanceur refuse une configuration lisible par d'autres utilisateurs et les clés inattendues. Redémarrer Linux (après sauvegarde) si la configuration change.

## Mise à jour et dépannage

Après validation de chaque version, enregistrer les projets, arrêter Linux, puis mettre à jour le dépôt et refaire npm ci, setup:model, build et desktop:install. Le code ne télécharge ni mise à jour ni paquet système au lancement.

Si le port 8765 est occupé par une autre application, Photo Mosaic ne la ferme pas et ne l'ouvre pas. Si le navigateur n'apparaît pas, le lanceur tente d'afficher une notification Linux si notify-send existe. La commande `npm run desktop:launch` affiche le diagnostic dans le terminal ; `npm start` permet le diagnostic du serveur. Aucun jeton ni secret n'est inscrit dans un journal par le lanceur. Ne pas publier les sorties du terminal.

Pour désinstaller le lanceur utilisateur, supprimer `~/.local/share/applications/photo-mosaic.desktop` (ou l'entrée correspondante dans XDG_DATA_HOME). Le dossier source et la configuration Google restent sous votre contrôle.
