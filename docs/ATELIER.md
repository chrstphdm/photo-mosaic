# Atelier local — incrément #4

Voir les commandes de démarrage dans le README. Les fichiers ou dossiers s'ajoutent via le sélecteur du navigateur ; on peut aussi déposer des fichiers sur la galerie. Aucun chemin arbitraire n'est envoyé au serveur.

- Cliquer une vignette pour la sélectionner ; inclusion et priorité sont indépendantes.
- Comparer les huit compositions. Attribuer une importance de 1 à 5 à chaque photo ; plusieurs photos peuvent être prioritaires, notamment en mode Pondérée.
- Ajuster le format proposé, le fond, les espacements et la marge. Le cadrage automatique privilégie les visages détectés ; le mode intégral évite les coupes, au prix d'espaces libres.
- Déplacer une photo dans son cadre, zoomer, tourner ou verrouiller son cadrage. Les flèches permettent un repositionnement au clavier sur la toile. Les actions de composition sont annulables.
- Activer les diagnostics et inspecter la photo entière : cadre de coupe en bleu, visage conservé en vert, visage coupé en rouge, marge de protection en pointillé. Une absence de détection ne prouve pas l'absence de visage.
- La fiche de composition signale les anomalies et les états d'analyse ; le mode aperçu masque les repères sans modifier la scène.

Le mode automatique et les exceptions manuelles utilisent le même moteur de scène. La toile travaille avec les miniatures ; elle n'est pas un moteur d'export. L’export #5 utilise les originaux et la scène canonique ; voir [les exports](EXPORTS.md). La sauvegarde des projets, l'édition libre et les connecteurs Google ne font pas partie de cet incrément.

Les tests intégrés utilisent des fixtures synthétiques. Le test Playwright vérifie les interactions dans Chromium, y compris à une largeur de 390 px, en complément des tests unitaires. La recette utilisateur sur les 12 et 30 photos et les performances réelles sur Chromebook restent à effectuer (#10).
