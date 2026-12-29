# Roadmap

Les benchmarks de faisabilité ont confirmé le potentiel de Sharp, YuNet CPU, de l’import explicite Google Photos/Drive et des formats statiques et animés sur un Chromebook i3-1215U avec 8 Go de RAM. Ils ne constituent pas une recette de l’application intégrée.

## V1 — Statique

État du 29 décembre 2026 : socle et import local fusionnés, autres fonctionnalités implémentées sur des PR empilées, branche intégrée de qualification `test/10-v1-qualification`. Les critères de publication stable sont décrits dans [la recette V1](QUALIFICATION.md), notamment les mesures sur le Chromebook et le test réel des autorisations Google. La validation synthétique ne vaut pas release.

- #1 : socle et huit compositions automatiques.
- #2 : import local, orientation et cache.
- #3 : protection faciale locale, diagnostics.
- #4 : atelier React et Canvas 2D.
- #5 : exports statiques depuis les sources.
- #6 : édition libre, dimensions et réglages complémentaires.
- #7 : ZIP et projets autonomes.
- #8 et #9 : connecteurs Google avec permissions minimales.
- #10 : qualification intégrée 12/30 sources, ressources, sécurité, portabilité.

## V1.1 — Assistance facultative

#11 : doublons, qualité technique, chronologie, zones d’intérêt, harmonisation visuelle.

## V1.2 — Animation

#12 : progression des photos vers la mosaïque, GIF/WebP/APNG/MP4/WebM. Pas d’audio par défaut.

## V2 — Optimisation

#13 : robustesse et portabilité, tests 100 sources distinctes.

## Limites de faisabilité

- Google Photos ne garantit pas l’identité des fichiers récupérés ; accès direct aux albums partagés non confirmé.
- Google Drive avec `drive.file` nécessite de sélectionner explicitement les fichiers ; sélectionner un dossier ne garantit pas l’accès à ses enfants.
- HEIC dépend des décodeurs disponibles.
- Un visage non détecté peut être rogné ; les zones détectées et les alertes restent inspectables. La détection n’est pas une identification.
- Les performances observées en benchmarks isolés ne préjugent pas de celles de l’application complète.

Le cahier des charges détaillé et les jeux de référence privés ne sont pas publiés. Cette roadmap reprend les décisions fonctionnelles sans données personnelles.
