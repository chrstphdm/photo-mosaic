# Protection des visages

YuNet 2023mar (ONNX Runtime CPU 1.31.1), cinématique de détection locale uniquement, aucune reconnaissance d’identité. Le modèle est téléchargé explicitement avec `npm run setup:model`. Aucun transfert de photo ni téléchargement silencieux au démarrage. Empreinte SHA-256 vérifiée à chaque chargement : `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`. Source : [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), [licence MIT du modèle](https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE), reproduction de l'avis dans THIRD-PARTY-NOTICES.md.

Pour installer exclusivement le moteur CPU sur Linux/macOS :

```bash
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run setup:model
npm run check
```

Sous PowerShell, définir `$env:ONNXRUNTIME_NODE_INSTALL="skip"` avant `npm ci`.

Une analyse par original unique, cinq fenêtres (image entière + quatre fenêtres de 65 %), taille 640, seuil 0,65, NMS 0,3 ; les boîtes normalisées sont calculées dans les dimensions orientées. Les doubles importations exactes réutilisent l’analyse. Le statut de l'analyse est distinct de son résultat : `ready` peut contenir zéro visage détecté, `unavailable` signifie modèle absent/invalide, `error` signifie échec sur l'image. Le mode protecteur conserve l'intégralité si les marges ne tiennent pas ou si l'analyse est indisponible. Le cadrage manuel reste possible et les boxes coupées sont comptabilisées. Aucun détecteur ne garantit de trouver tous les visages.

`GET /api/analysis` indique si le détecteur est disponible. Les métadonnées des photos incluent les boîtes et le statut. Le test d’inférence réelle est exécuté quand le modèle est présent ; la CI le télécharge systématiquement et vérifie son empreinte.

Fixture de test `tests/fixtures/synthetic-group.jpg` : extrait de la planche photographique synthétique générée pour la maquette approuvée ; aucune photo réelle/personnelle. Les 4 visages de synthèse constituent un contrôle de fonctionnement et non une mesure de rappel sur toutes les photos.
