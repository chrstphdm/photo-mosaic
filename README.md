# Photo Mosaic

Atelier local de composition photographique : réunir plusieurs images, préserver les originaux et créer des exports adaptés à l’impression, à l’écran et au partage.

**Statut : V1 en développement.** Ce premier incrément contient le moteur géométrique TypeScript ; il ne constitue pas encore une application utilisable.

## Principes

- Traitement local, aucun envoi de photographies à un service tiers sans demande explicite.
- Composition automatique et édition manuelle dans un atelier unique.
- TypeScript, Node.js, React, Canvas 2D et Sharp.
- Développement progressif : issues, branches dédiées, Conventional Commits et pull requests.

## Développement

Node.js 24 et npm :

```bash
npm ci
npm run check
```

Ce premier incrément vérifie huit dispositions et les priorités individuelles, ainsi que les transformations et la protection géométrique des zones. La détection réelle, l'éditeur et les exports seront intégrés dans les issues suivantes.

Voir [la roadmap](docs/ROADMAP.md) et [les règles de contribution](CONTRIBUTING.md).

Les photos privées, identifiants OAuth et résultats individuels ne font pas partie de ce dépôt.
