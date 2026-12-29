# Recette V1 — critères et protocole

La V1 ne doit pas être publiée comme stable avant validation mainteneur. Les tests de faisabilité sur Chromebook ne remplacent pas la recette de l'application intégrée.

## Installation et contrôles automatiques

Node.js 24 et npm. Sur Linux/macOS :

```bash
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:model
npm run check
npm run build
npx playwright install chromium
npm run test:browser
npm run qualify
npm audit
```

Sous Windows PowerShell, exécuter `$env:ONNXRUNTIME_NODE_INSTALL = 'skip'` avant `npm ci`, puis les mêmes commandes npm. L'application démarre avec `npm start`, navigateur à `http://127.0.0.1:8765`.

`npm run qualify` lance les API locales avec le modèle réel, importe 12 puis 30 sources synthétiques distinctes en plusieurs proportions (une fixture visage synthétique par scénario), contrôle miniatures, empreintes, alertes, exports A4 JPEG/PNG/TIFF/PDF, WebP écran, JPEG e-mail ≤1 Mo, projet autonome et relecture dans une deuxième session. Aucun accès Google ni image familiale. Les données temporaires sont supprimées à la fin. Les tests de qualification sur le Chromebook peuvent utiliser un dossier de 12 ou 30 **photos distinctes** :

```bash
npm run qualify -- ~/photo-mosaic-reference 12
npm run qualify -- ~/photo-mosaic-load-reference 30
```

Ne pas publier les images ni les sorties détaillées contenant des données privées. Le rapport du script ne contient ni noms ni empreintes source, seulement métriques agrégées. Le RSS maximum est celui du processus Node, inclut deux détecteurs, ne mesure pas Chrome ni ChromeOS. Les durées incluent génération des fixtures pour le cas synthétique ; ne pas comparer directement aux anciens benchmarks isolés.

## Recette réelle — à réaliser avant publication

- [ ] Installer le lanceur Chromebook via la procédure dédiée ; vérifier apparition dans le menu Linux, ouverture de Chrome, relance sans terminal et accès Google avec le compte de l'utilisateur.
- [ ] Confirmer interface à 12 et 30 photos ; sélection unique, disposition justifiée/pondérée/collections de dominantes, cadrage manuel, visualisation de zones rognées, couleur de fond, réorganisation et annulation.
- [ ] Vérifier visuellement toutes les photos de groupe (faux négatifs possibles), inspecter les alertes, tester détection désactivée et retour intégral.
- [ ] Exports A4 à 300 ppp, résolution/ICC, qualité visuelle JPEG, PNG/TIFF, PDF imprimable, WebP écran, JPEG e-mail et avertissement de budget impossible.
- [ ] ZIP valide/invalide, autonomie du projet en redémarrant l'application ; dimensions, priorité, recadrage et texte restaurés. Vérifier les profils enregistrés.
- [ ] Google Photos : consentement réel, accès explicite, source recompressée éventuelle, sélection annulée/expirée ; vérifier l'état des albums partagés.
- [ ] Google Drive : consentement réel, sélection multiple des fichiers depuis le dossier, 12/12 fichiers identiques SHA-256 lorsque références disponibles, erreur de sélection du dossier seul, annulation.
- [ ] Mesurer CPU/RSS sur Chromebook i3-1215U / 8 Go (Debian 12, ~6,3 Gio VM, disque libre suffisant). En cas de dépassement mémoire ou durée inconfortable, profiler avant publication. Recette des parcours sous charge avec Chrome ouvert.
- [ ] Tests macOS/Windows/Linux et CI entièrement verte ; pas de contournement de la protection de main.
- [ ] Absence de secrets ou photos privées dans les commits, audit npm, licences, limitations documentées et accord du mainteneur.

## Licences

Le lockfile permet d'inventorier les licences déclarées, notamment MIT, Apache-2.0, BSD, ISC, 0BSD, MPL-2.0, LGPL-3.0-or-later et expressions combinées. Le projet est MIT ; ses dépendances et binaires suivent leurs propres licences. Les avis du modèle YuNet sont documentés dans THIRD-PARTY-NOTICES.md. La distribution d'un futur installeur avec binaires natifs (notamment libvips/LGPL) exige de vérifier les notices, sources disponibles et obligations de redistribution ; cette recette ne prétend pas faire cette validation juridique. La V1 s'installe via npm.

## Résultat de qualification synthétique du 29 décembre 2026

Linux x64, Node 24.24.0, 9 CPU logiques disponibles, 9 967 Mio de RAM vus par Node (environnement de développement distant, **pas** le Chromebook). Un processus Node pour les deux scénarios, modèle YuNet réel, API HTTP locale.

| Mesure                                    | 12 sources | 30 sources |
| ----------------------------------------- | ---------: | ---------: |
| Mpx sources                               |     106,19 |     280,24 |
| Durée cumulée des phases                  |    18,34 s |    35,94 s |
| Visages détectés                          |          4 |          4 |
| Visages / marges rognés                   |      0 / 0 |      0 / 0 |
| Sources agrandies (petite fixture visage) |          1 |          1 |
| JPEG e-mail (octets)                      |    371 919 |    502 376 |
| Exports valides                           |        6/6 |        6/6 |
| Projet autonome et SHA-256 restaurés      |        Oui |        Oui |

Durée totale 54,62 s ; CPU processus 113,45 s ; pic RSS Node 740 Mio. Les motifs synthétiques sont plus faciles à compresser que des photographies réelles et ne permettent pas d'évaluer la couverture faciale générale. Les tests Google couvrent le protocole et le parcours HTTP intégré avec réponses simulées ; aucun compte privé n'a été utilisé. Audit npm production et complet : zéro vulnérabilité connue au moment du test (ce n'est pas une garantie d'absence de vulnérabilité).

## CI multiplateforme et contrôle du dépôt public

La qualification synthétique complète a réussi dans [GitHub Actions, run 52495195934](https://github.com/chrstphdm/photo-mosaic/actions/runs/52495195934). Les deux jeux 12/30 sources, les exports, les projets et l'intégrité SHA-256 sont validés sur Linux x64 (27,93 s, 746 Mio RSS), Windows x64 (34,67 s, 413 Mio) et macOS ARM64 (38,04 s, 585 Mio). Le matériel et les systèmes diffèrent : ce ne sont ni des mesures comparables à matériel identique, ni les mesures du Chromebook.

`npm run check:public` examine les fichiers suivis par Git, refuse les formats susceptibles de contenir des photos privées/projets, les configurations OAuth et les motifs usuels de secrets. L'unique fixture binaire autorisée est la photo de groupe synthétique dont le SHA-256 est épinglé dans le script. Ajouter une autre fixture binaire nécessite une revue et une autorisation explicite dans le script. Les résultats d'un scan par motifs ne garantissent pas l'absence de toute information privée.
