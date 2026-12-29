---
name: Photo Mosaic
description: Atelier de composition photographique, direction de maquette V3 validée.
colors:
  primary: "#19475e"
  primary-hover: "#285d75"
  ink: "#203b49"
  muted: "#526773"
  paper: "#f3f6f7"
  surface: "#ffffff"
  rail: "#eaf1f3"
  stage: "#dce7eb"
  line: "#cbd9df"
  warning: "#8d4a08"
  warning-bg: "#fff4db"
  good: "#22664e"
  good-bg: "#e5f3ed"
  error: "#a52232"
typography:
  product:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  brand:
    fontSize: "18px"
    fontWeight: 800
    letterSpacing: "-0.03em"
  panel:
    fontSize: "16px"
    fontWeight: 730
  label:
    fontSize: "12px"
    fontWeight: 650
rounded:
  small: "5px"
  control: "8px"
  dialog: "12px"
spacing:
  gap: "8px"
  panel-gutter: "13px"
  section: "12px"
components:
  primary-button:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "7px 11px"
    height: "35px"
  primary-button-hover:
    backgroundColor: "{colors.primary-hover}"
  secondary-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "7px 11px"
  warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning}"
    rounded: "{rounded.small}"
    padding: "4px 8px"
---

# Design System: Photo Mosaic

## Overview

**Direction validée : « Carnet pratique ».** La composition photographique est l'objet principal ; l'enveloppe de travail évoque une fiche claire et familière, sans habillage de carnet décoratif. Le résultat et les commandes utiles sont visibles ensemble. Les détails techniques apparaissent à la demande.

Cette direction est matérialisée par la maquette V3 et a été validée lors de la revue ergonomique de la maquette. Elle est la référence de production ; les contrôles d’accessibilité et de réactivité intégrés restent nécessaires.

- Fond d'atelier bleu ardoise pâle, séparé du fond personnalisable de la mosaïque.
- Commandes françaises explicites ; panneaux repliables ; états, diagnostics et confirmation compréhensibles.
- La fiche de composition (format, nombre de photos, dimensions, avertissement cliquable) est le point de contrôle sous la toile.
- Les photographies synthétiques de la maquette ne sont pas des assets de production.

## Colors

Le bleu ardoise porte les actions principales et sélections. Blanc et bleus pâles séparent les plans sans concurrencer les images. Les couleurs sémantiques servent uniquement aux états.

**Règle de fond distinct.** Le fond de l'espace de travail n'est jamais celui de l'export ; la couleur choisie pour la composition est indépendante. Diagnostic facial : vert pour boîte préservée, rouge pour boîte coupée, jaune/orange pointillé pour marge. Le texte et un indicateur sur la cellule expliquent aussi l'état.

## Typography

Une famille sans empattement système, disponible hors ligne. Corps 13 px/1,45 ; libellés 12 px et 650 ; titres de panneau 16 px/730, marque 18 px/800. Chiffres tabulaires pour dimensions, qualité, zoom et tailles. Taille compacte de maquette à revalider avec les proches et sur Chromebook ; pas de texte crucial réservé aux infobulles.

## Layout

- Bureau : en-tête de 61 px, galerie de 214 px, toile flexible et inspecteur de 292 px. Au plus à 1150 px : 190 et 273 px.
- La toile est ajustée au format choisi, zoomable. La rangée de propositions est sous la fiche de composition. Galerie de 2 colonnes ; variantes défilantes si nécessaire.
- À 960 px et moins : travail au-dessus, panneaux en dessous, commandes de navigation vers eux ; masquer les panneaux à volonté. Vérifier lisibilité, cible tactile, défilement et absence de chevauchement en navigateur.
- Détails avancés en accordéons ; dialogues réservés à l'ajout, l'inspection et la préparation des exports.

## Elevation & Depth

Plans définis par couleur et filet de 1 px pour les surfaces fixes. Toile et dialogues visuellement élevés ; aucune ombre sur les photos individuelles par défaut. Conserver l'espace autour de la toile afin qu'une composition blanche reste perceptible.

## Shapes

Contrôles de 8 px, aperçus et vignettes compacts de 4–6 px, dialogues de 12 px. Les coins des photos sont un réglage de composition ; ne pas leur appliquer l'arrondi de la GUI dans le rendu.

## Components

- **Boutons** : action principale bleu ardoise, autres fond blanc ou transparents ; focus visible et nom accessible même en mode compact. Raccourcis annuler/rétablir.
- **Galerie** : image et nom, action de sélection et action distincte d'inclusion ; ne pas supprimer un fichier original. Étoile = niveau 5, plusieurs étoiles possibles ; niveau 1, 2 ou 4 indiqué discrètement sur la vignette. Le niveau 3 est implicite.
- **Variantes** : miniatures de la même sélection, variante active identifiable par contour et texte/coche. Huit propositions défilantes : Rangées, Grille, Colonnes, Dominante, Dominante haute, Bandeaux, Alternée, Pondérée. Composition libre à intégrer.
- **Fiche de composition** : état synthétique sous l'aperçu ; avertissement activable, ouvrant les diagnostics. Ne pas afficher un succès lorsque les imports ne sont pas analysés.
- **Inspecteur** : commandes essentielles et accordéons, états globaux et photo individuelle clairement séparés. Diagnostic visuel et inspection de la source entière. Le cadrage manuel reste modifiable. Sélecteur de priorité à cinq niveaux dans « Photo sélectionnée », bascule vers Pondérée et mise à jour immédiate ; indication des dispositions concernées et réinitialisation des priorités.
- **Export** : sélection de profils, avertissement sur les zones rognées, confirmation requise ; dans la maquette, téléchargement d'un PNG d'aperçu seulement.

## Do's and Don'ts

### Do:

- **Do** privilégier la taille de l'aperçu, les actions explicites, la lisibilité et la réactivité.
- **Do** conserver les originaux et signaler les erreurs ou capacités non disponibles.
- **Do** employer des indices textuels, icônes et contours en complément des couleurs.
- **Do** préserver l'accès clavier et vérifier la maquette sur la taille effective du Chromebook.

### Don't:

- **Don't** imposer un assistant multi-écrans ou un mode technique distinct.
- **Don't** couvrir la mosaïque de contrôles décoratifs ou imposer le blanc en sortie.
- **Don't** présenter les boxes simulées comme des résultats de détection réels.
- **Don't** utiliser les miniatures comme source d'un export de production.

## État de vérification de la maquette

Maquette V3 validée par l’utilisateur. Syntaxe vérifiée ; 720 cas de géométrie/rendu, 375 scénarios de dominantes et 600 de pondération réussis hors navigateur. En mode protecteur, les zones simulées restent visibles ; le retour au cadrage protecteur est testé. La pondération limite localement l'espacement des petits cadres si nécessaire. Détecteur réel, interactions React, exports à partir des originaux et recette Chromebook de production restent à vérifier. La mise en œuvre de V1 est en cours.

Images de démonstration : contact sheet de 12 scènes synthétiques généré avec ImageGen pour cette maquette, embarqué dans le HTML ; aucune photographie personnelle. Les coordonnées des visages sont repérées manuellement sur la planche de démonstration, à des fins d'illustration uniquement.

## Revue de l'atelier intégré (#4)

L'implémentation React/Canvas reprend Carnet pratique, sans image de démonstration intégrée. Une revue Impeccable indépendante a examiné les captures du navigateur (bureau, état vide, mobile et inspection) : identité et hiérarchie conformes à V3 ; des défauts de galeries, navigation sur petit écran, zoom et diagnostics ont été relevés puis corrigés. Les niveaux de priorité intermédiaires sont visibles sur les vignettes ; le focus, les raccourcis et les états de panneaux sont explicites. Les contrôles compacts et les teintes de contours/diagnostics sont des extensions intentionnelles de la palette (rayons 4–7 px, tailles auxiliaires 10–14 px, tons sémantiques). La recette sur Chromebook avec les proches reste nécessaire ; aucune image privée ni capture d'essai n'est incluse dans le dépôt. Seule la fixture de test synthétique est distribuée ; sa provenance est documentée.

Le dialogue d'export (#5) a été revu sur des captures d'un navigateur réel à 1366 et 390 px : rendu cohérent, galerie corrigée. La revue a demandé une prévalidation visible, avec dimensions, poids cible et liste des avertissements précis (y compris facteur maximal d'agrandissement), suivie d'une confirmation renouvelée à chaque changement de réglage. Ces contrôles sont intégrés. Les profils persistants et la recette physique restent hors de cette étape.

### Composition libre (#6)

La direction V3 est maintenue : panneaux dépliables pour le réglage de cadres, dimensions personnalisées, texte et transparence. Le mode cadre déplace le rectangle plutôt que la photo ; les champs de position/taille et le déplacement clavier offrent une alternative au glisser. La transparence se matérialise par un damier de toile qui n'est jamais exporté. Les zones manuelles sont tracées dans la source entière. Le texte réserve une bande, jamais une superposition opaque sur les visages. Vérification navigateur de la disposition personnalisée, du classement et de la transparence ; les détails graphiques (notamment la police système de texte) restent à comparer sur les différents OS.

### Imports, projets et qualification (#7–#10)

La galerie réunit les entrées Fichiers, Dossier, ZIP, Google Photos et Google Drive ; le projet autonome est dans un accordéon distinct. Pour Google, le panneau compact expose une instruction contextuelle, l’ouverture explicite du sélecteur, l’état d’import et l’annulation ; aucun faux état de connexion. Les réglages de profils enregistrés sont dépliables dans le dialogue d’export. La revue sur navigateur réel confirme la lisibilité des panneaux et le parcours de sauvegarde/réouverture ; les boutons Google ont été regroupés après la revue. Les trois parcours Chromium incluent le responsive et les erreurs de configuration Google. L’accessibilité d’usage auprès des proches et les sélecteurs Google réels restent à valider.
