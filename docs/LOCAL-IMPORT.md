# Import local — incrément V1 (#2)

Cet incrément est un backend testable en ligne de commande. Il ne contient pas encore d’interface graphique, de sauvegarde autonome ; la détection de visages est disponible avec le modèle vérifié.

## Recette sur Chromebook / Linux

Avec Node.js 24, depuis le dépôt :

```bash
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:model
npm run check
npm run dev:server
```

Le serveur démarre sur `http://127.0.0.1:8765` et affiche son jeton de session. Ne pas publier ce jeton, qui change à chaque démarrage.

Dans un deuxième terminal, placé dans le même dépôt :

```bash
read -rsp 'Jeton affiché par le serveur : ' PHOTO_MOSAIC_TOKEN
echo
export PHOTO_MOSAIC_TOKEN
npm run import:local -- ~/photo-mosaic-reference
unset PHOTO_MOSAIC_TOKEN
```

La commande accepte aussi plusieurs fichiers et dossiers. Elle descend dans les dossiers sélectionnés, ignore les liens symboliques et signale les fichiers non pris en charge. L’ordre de parcours des fichiers est déterministe. Aucun chemin arbitraire du disque n'est transmis au serveur.

Attendu pour le jeu de recette de 12 JPEG : 12 importations OK, puis 12 doublons lors d'un second passage avec le même jeton, sans nouvelle copie persistante. Le décompte et les dimensions sont affichés. Pour consulter la liste ou récupérer un aperçu, utiliser l'API ci-dessous. Arrêter normalement le serveur avec Ctrl+C pour effacer sa session temporaire. Aucune photo source n'est effacée ou réécrite.

Sous Windows ou macOS, les mêmes commandes npm sont utilisables ; définir `PHOTO_MOSAIC_TOKEN` dans le terminal avec la syntaxe de son shell.

## API (future interface dans le navigateur)

Toutes les opérations sauf `GET /health` exigent l’en-tête `X-Photo-Mosaic-Token`. L’origine, lorsqu’elle existe, doit être identique à l’hôte local ; aucun CORS ouvert. Le serveur écoute exclusivement sur IPv4 loopback.

| Méthode | Route                       | Résultat                                                      |
| ------- | --------------------------- | ------------------------------------------------------------- |
| GET     | `/health`                   | Disponibilité du processus                                    |
| POST    | `/api/photos`               | Un fichier par requête ; 201 nouvel import, 200 doublon exact |
| GET     | `/api/photos`               | Métadonnées publiques de la session                           |
| GET     | `/api/photos/:id/thumbnail` | Miniature JPEG sRGB jusqu'à 480 px ; pas d'EXIF               |
| DELETE  | `/api/photos/:id`           | Retrait de la copie temporaire (204)                          |

Pour POST : contenu binaire `application/octet-stream`, longueur connue (automatique pour un Blob/File), nom encodé par `encodeURIComponent` dans `X-Photo-Mosaic-Filename`. L’interface enverra les fichiers sélectionnés un par un, jamais des chemins arbitraires. Les erreurs sont structurées par code et message français ; une seule opération de modification à la fois.

## Politique de qualité et de ressources

- Les octets de chaque original importé sont conservés sans recompression et hachés en SHA-256 durant la copie. Le nom original est une métadonnée, et non un chemin. Les identifiants internes sont aléatoires.
- L’orientation EXIF est appliquée à l’aperçu et aux dimensions logiques, sans modifier l’original. Les métadonnées et le profil ICC éventuels restent dans les octets originaux.
- Le doublon binaire exact est signalé, sans nouvelle photo ; les doublons visuellement proches sont réservés à #11.
- JPEG, PNG, WebP et TIFF statiques testés. HEIC/HEIF/AVIF : décodeur natif conditionnel ; un message explicite est renvoyé en cas d’échec. La diversité des HEIC et le décodeur de secours restent à qualifier. Les images animées et multipages sont refusées.
- Valeurs conservatrices : 50 Mpx maximum par image, 200 Mio par fichier, 512 Mio par session (originaux + aperçus), 500 fichiers, réserve disque de 512 Mio + marge de travail pour l’aperçu. Ces seuils ne sont pas un objectif de capacité ni une limite définitive ; ils sont configurables dans le backend et devront être validés en recette.
- Sharp : deux threads, cache limité à 64 Mio, aucune entrée fichier. Le total RSS peut dépasser le cache Sharp.
- Un répertoire temporaire privé propre à la session est créé dans le dossier temporaire du système. La fermeture normale efface uniquement ce répertoire ; un arrêt brutal (coupure, SIGKILL) peut laisser des fichiers temporaires. Pas de balayage destructif de répertoires d'autres sessions.

Les commandes et l’API permettent la qualification de l’import, mais les performances sur les photos réelles et la sélection de dossier dans le navigateur restent à valider avec les incréments suivants.
