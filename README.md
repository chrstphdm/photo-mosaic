# Photo Mosaic

Atelier local de composition photographique : réunir plusieurs images, préserver les originaux et créer des exports adaptés à l’impression, à l’écran et au partage.

**Statut : V1 en développement.** Le moteur géométrique TypeScript, l’import local et le détecteur facial YuNet CPU sont disponibles ; l’atelier graphique n’est pas encore utilisable.

## Principes

- Traitement local, aucun envoi de photographies à un service tiers sans demande explicite.
- Composition automatique et édition manuelle dans un atelier unique.
- TypeScript, Node.js, React, Canvas 2D et Sharp.
- Développement progressif : issues, branches dédiées, Conventional Commits et pull requests.

## Développement

Node.js 24 et npm :

```bash
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:model
npm run check
```

Les tests vérifient huit dispositions, les priorités individuelles, la protection géométrique des zones, ainsi que l’import, les huit orientations EXIF et le serveur local. Le test YuNet réel est exécuté quand le modèle vérifié est installé. L’éditeur et les exports seront intégrés dans les issues suivantes.

Voir [la protection des visages](docs/FACE-PROTECTION.md) et les [avis de licence](THIRD-PARTY-NOTICES.md).

Pour tester l’import d’un fichier ou d’un dossier sans interface graphique, suivre [la procédure de recette locale](docs/LOCAL-IMPORT.md).

Voir [la roadmap](docs/ROADMAP.md) et [les règles de contribution](CONTRIBUTING.md).

Les photos privées, identifiants OAuth et résultats individuels ne font pas partie de ce dépôt.

Licence : [MIT](LICENSE).
