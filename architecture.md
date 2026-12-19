# Architecture MiniStock

MiniStock conserve sa structure React/Vite + Node.js/Express et SQLite, sans dépendance à un service externe. Le serveur Express honore `PORT`, sert le build frontend, expose `/api/*` et une route de santé `/healthz`; Vite produit `frontend/dist` pour le déploiement. Les fichiers de données SQLite restent locaux au conteneur dans cette version.

## Design

L'interface existante est conservée : tableau de bord opérationnel, contraste clair, couleurs fonctionnelles pour les alertes et les statuts, et responsive mobile. La priorité visuelle est la lisibilité des stocks et des actions de gestion plutôt qu'une décoration supplémentaire.
