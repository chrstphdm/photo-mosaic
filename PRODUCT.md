# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TypeScript strict, npm workspaces, Node.js 24, React/Vite, Fastify sur loopback, Canvas 2D, géométrie partagée, Sharp/libvips, ONNX Runtime CPU et YuNet. Vitest, Playwright et CI multiplateforme. FFmpeg à partir de V1.2.

## Users

Personnes souhaitant composer des cartes de vœux, souvenirs et collages photo, y compris les personnes peu techniques ; réglages avancés pour les utilisateurs exigeants.

## Product Purpose

Assembler 12 images typiques, jusqu’à 30 dans le flux normal V1, pour produire des fichiers adaptés à l’impression, à l’écran et à l'e-mail sans dégradation inutile.

## Operating Context

Atelier unique, interface française, local sur Windows, macOS et Linux ; référence minimale Chromebook i3-1215U/8 Go. Aucun service SaaS imposé. Panneaux repliables, réglages avancés à la demande.

## Capabilities and Constraints

Imports locaux, ZIP, Google Photos Picker, Google Drive Picker ; projets temporaires ou autonomes. Huit dispositions automatiques et composition libre ; priorité 1–5, étoile = 5, plusieurs dominantes. Cadrage protecteur des visages, inspection localisée, corrections manuelles et verrouillage. Chaque source apparaît une fois par défaut. Exports statiques JPEG, PNG, WebP, TIFF, PDF à partir des originaux. Profils impression/écran/e-mail/archivage/personnalisés. Animation et analyses complémentaires dans les versions ultérieures.

## Product Principles

1. Un résultat immédiat et modifiable.
2. Préserver les originaux et expliquer les compromis.
3. Protéger les visages détectés sans masquer les limites.
4. Traiter les photos localement et minimiser les permissions.
5. Conserver une interface accessible sur écran compact.

## Accessibility & Inclusion

Libellés français explicites, navigation clavier, focus visible, contrastes suffisants, informations indépendantes de la seule couleur. Valider les parcours à taille réelle.

## Evidence on Hand

Maquette interactive V3 et benchmarks isolés approuvés. La branche de qualification V1 possède une validation synthétique intégrée sur 12 et 30 sources distinctes (détection réelle, exports, SHA-256 et projet autonome). La CI complète, la recette sur le Chromebook de référence et les imports Google réels restent indispensables avant publication stable. Photos de référence privées exclues du dépôt. Voir docs/ROADMAP.md et docs/QUALIFICATION.md.
