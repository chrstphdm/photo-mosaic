# Composition libre — #6

Sélectionner **Disposition libre > Personnaliser les cadres** pour figer une proposition. Déplacer les cadres sur la toile ou fournir leurs coordonnées/tailles en pourcentage. Les chevauchements sont refusés ; réduire un cadre d'abord si aucun espace libre n'est disponible. Échanger deux cadres conserve toutes les sources. Revenir aux propositions automatiques conserve les réglages de photo, mais abandonne les positions libres. Un changement de sélection ou de format réinitialise également ces positions. Annuler permet de restaurer la scène précédente.

Le format personnalisé accepte des proportions ou des millimètres (ratio entre 1:4 et 4:1). La proposition automatique calcule une moyenne géométrique des ratios des sources : c'est une heuristique, pas un optimum esthétique. Le classement facultatif des huit variantes privilégie protection des zones, puis recadrage et couverture. Il n'impose pas de choix.

Les bordures sont incluses dans les cadres, et la zone de recadrage réelle est réduite en conséquence. Un texte court dispose d'une bande inférieure hors des photos. Les polices sans serif système peuvent différer légèrement entre aperçu et export. Le fond transparent est conservé dans PNG, WebP et TIFF ; JPEG et PDF sont aplatis sur la couleur sélectionnée. Les sources alpha sont traitées comme précédemment (miniatures aplaties).

Dans l'inspection, tracer une zone manuelle en rectangle sur la photo entière. Elle est protégée par le même algorithme que les marges faciales et signalée dans le total des zones/marges rognées. Les zones ne constituent pas une reconnaissance automatique. Les réglages de cadrage manuel verrouillés restent prioritaires.
