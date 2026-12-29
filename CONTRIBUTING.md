# Contribuer à Photo Mosaic

## Organisation

- Une issue décrit le résultat attendu, les critères d’acceptation et les limites.
- Une branche par issue : `feat/1-core-scene`, `fix/42-export-density`, `docs/15-install`.
- Commits courts et cohérents, au format Conventional Commits : `feat(core): add weighted layout`, `test(core): cover portrait geometry`.
- Ouvrir une pull request vers `main`, avec `Closes #1` si elle termine réellement l’issue, ou `Refs #1` si elle est partielle.
- CI verte, revue et validation utilisateur avant fusion ; privilégier squash merge avec titre conventionnel. Ne jamais pousser de développement directement sur `main`.
- Le développement suit les jalons V1, V1.1, V1.2 et V2. Pas de release stable avant les critères de recette correspondants.

## Vérification locale

Node.js 24 et npm sont nécessaires.

```bash
npm ci
npm run check
```

`npm run format` applique le formatage. Les tests de géométrie sont déterministes ; les fixtures sont synthétiques et ne contiennent aucune photo personnelle.

## Confidentialité

Ne jamais publier de photos privées, références nominatives, jetons, secrets OAuth, archives de projets, chemins de machines individuelles ou données de diagnostic personnelles. Toute nouvelle dépendance et tout modèle redistribué doivent être justifiés et licenciés. Ne pas utiliser de données sensibles dans les issues, PR, captures ou logs CI. En cas de fuite de secret, le révoquer immédiatement ; ne pas se contenter de le supprimer du dernier commit.
