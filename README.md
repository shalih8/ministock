# ministock

Application web de gestion des **produits**, des **stocks** et des **commandes**, développée dans le cadre de mon apprentissage Full-Stack.

## Fonctionnalités

- **Produits** : ajouter, consulter et supprimer des produits (nom, prix, stock, seuil d'alerte).
- **Stocks** : entrées et sorties de stock avec historique, et alerte « Stock bas » quand le seuil est atteint.
- **Commandes** : création d'une commande avec plusieurs produits, calcul automatique du total, et suivi du statut (en attente, payée, livrée, annulée).
- Le stock diminue automatiquement à chaque commande et il est remis en cas d'annulation.
- Refus des opérations impossibles (sortie supérieure au stock, passage de statut invalide).

## Technologies

| Partie | Outils |
| --- | --- |
| Interface | React, Vite |
| Serveur (API) | Node.js, Express |
| Base de données | SQLite (module intégré à Node) |

## Lancer le projet

Prérequis : Node.js (version LTS récente) et Git.

```bash
git clone https://github.com/28dckvgp5k-jpg/ministock.git
cd ministock
```

**1. Démarrer l'API** (dans un premier terminal) :

```bash
cd backend
npm install
node server.js
```

L'API est disponible sur `http://localhost:3000`.

**2. Démarrer l'interface** (dans un second terminal) :

```bash
cd frontend
npm install
npm run dev
```

L'interface est disponible sur `http://localhost:5173`.

## Principales routes de l'API

| Méthode | Route | Description |
| --- | --- | --- |
| GET | `/api/products` | Liste des produits |
| POST | `/api/products` | Ajouter un produit |
| DELETE | `/api/products/:id` | Supprimer un produit |
| POST | `/api/products/:id/movements` | Entrée ou sortie de stock |
| GET | `/api/orders` | Liste des commandes |
| POST | `/api/orders` | Créer une commande |
| PATCH | `/api/orders/:id/status` | Changer le statut d'une commande |

## Pistes d'amélioration

- Authentification des utilisateurs
- Recherche et filtres sur les produits
- Tableau de bord des ventes
- Mise en ligne de l'application

## Auteur

Projet réalisé par Shaliha.