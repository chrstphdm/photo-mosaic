# Photo Mosaic

Atelier local de composition photographique : réunir plusieurs images, préserver les originaux et créer des exports adaptés à l’impression, à l’écran et au partage.

**Statut : V1 en qualification.** Le moteur, l’atelier, les exports statiques, les projets autonomes et les connecteurs Google sont implémentés sur la branche de qualification. La publication stable dépend de la CI multiplateforme et de la recette réelle (Chromebook et Google).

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
npm run build
npm start
```

Sur Chromebook/Linux : après compilation, `npm run desktop:install` prépare un lanceur utilisateur ; voir [installation Chromebook](docs/INSTALL-CHROMEBOOK.md). La recette réelle reste à faire.

Ouvrir **http://127.0.0.1:8765** dans son navigateur. L'application fonctionne sur la boucle locale, sans compte utilisateur. Les photos importées restent dans une session temporaire.

Sous Windows, définir `ONNXRUNTIME_NODE_INSTALL=skip` dans le terminal PowerShell via `$env:ONNXRUNTIME_NODE_INSTALL = 'skip'` avant `npm ci`.

Pour les tests navigateur : `npx playwright install chromium`, puis `npm run test:browser`. Pour la qualification intégrée 12/30 sources : `npm run qualify` (après compilation et installation du modèle), voir [la procédure de recette V1](docs/QUALIFICATION.md).

Les tests vérifient huit dispositions, les priorités individuelles, la protection géométrique des zones, ainsi que l’import, les huit orientations EXIF et le serveur local. Le test YuNet réel est exécuté quand le modèle vérifié est installé. Le test navigateur couvre l'import, les priorités, le changement de composition, l'inspection, le cadrage et la disposition responsive. Voir [l'atelier](docs/ATELIER.md) et [les exports statiques](docs/EXPORTS.md).

Voir [la protection des visages](docs/FACE-PROTECTION.md) et les [avis de licence](THIRD-PARTY-NOTICES.md).

Pour tester l’import d’un fichier ou d’un dossier sans interface graphique, suivre [la procédure de recette locale](docs/LOCAL-IMPORT.md).

Import ZIP et sauvegarde : [projets autonomes](docs/PROJECTS.md). Connexion optionnelle à Google : [configuration Photos et Drive](docs/GOOGLE.md).

Voir [la roadmap](docs/ROADMAP.md) et [les règles de contribution](CONTRIBUTING.md).

Les photos privées, identifiants OAuth et résultats individuels ne font pas partie de ce dépôt.

Licence : [MIT](LICENSE).
