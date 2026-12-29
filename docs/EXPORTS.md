# Exports statiques — #5

Depuis l'atelier, utiliser **Exporter**. Choisir impression, écran, e-mail, archivage ou personnalisé, puis un ou plusieurs formats. Les paramètres du profil sont ajustables dans « Dimensions et compression ». Ils restent temporaires à ce stade ; les profils sauvegardés et les projets autonomes seront intégrés ultérieurement.

Le serveur régénère chaque fichier depuis les copies binaires des sources, pas depuis la toile ou les miniatures. Il utilise la géométrie canonique de l'aperçu, redimensionnée à la taille de sortie ; il applique l'orientation EXIF, la rotation individuelle, le cadrage et un redimensionnement Lanczos. Les coordonnées sont arrondies au pixel lors du rendu. La compression réduit éventuellement la qualité uniquement après composition. Les fichiers sources restent inchangés.

| Profil initial | Définition                                                           | Format                    |
| -------------- | -------------------------------------------------------------------- | ------------------------- |
| Impression     | dimensions physiques du support à 300 ppp (A4 paysage : 3508 × 2480) | JPEG 95, 4:4:4            |
| Écran          | grand côté 1920 px                                                   | WebP 90                   |
| E-mail         | grand côté 1600 px, 1 000 000 octets maximum                         | JPEG, qualité initiale 95 |
| Archivage      | grand côté 3508 px                                                   | PNG                       |
| Personnalisé   | grand côté réglable                                                  | JPEG par défaut           |

JPEG, PNG, WebP avec/sans perte, TIFF LZW et PDF sont pris en charge. Formats raster sRGB avec ICC ; densité inscrite dans JPEG, PNG, TIFF, pas dans WebP. PDF : taille physique correcte, image JPEG intégrée (ce n'est pas PDF/X ni un profil CMJN ou un document ICC certifié). Le PNG et TIFF n'ajoutent pas de quantification destructive ; le WebP sans perte conserve les pixels du master RGB. La qualité acceptable de l'impression sur des équipements réels devra être vérifiée.

Si une zone protégée est rognée, si l'analyse est indisponible ou si un agrandissement est requis, le serveur exige une confirmation explicite, même si le navigateur n'a pas remarqué de problème. Pour une limite de poids, la qualité des formats avec perte diminue par pas de cinq jusqu'au minimum de 45 ou la qualité initiale si elle est moindre ; échec explicite si le budget reste impossible. Aucune réduction silencieuse des dimensions.

Les exports sont séquentiels, les téléchargements individuels sont proposés après génération de chaque fichier. 36 Mpx / 8 000 px maximum ; 1 à 100 photos par export dans cet incrément. La limite mémoire réelle (en particulier à 36 Mpx) n'est pas encore qualifiée sur la machine de référence. Les tests comparent les pixels sans perte au master, contrôlent les dimensions, le profil ICC, le PDF A4 et les originaux intacts. Pas de garantie universelle de fidélité chromatique ou de résultat imprimé.
