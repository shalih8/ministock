# MiniStock

MiniStock est une application full-stack de gestion commerciale destinée aux petites entreprises.

## Présentation

L'application permet de gérer un catalogue de produits, les stocks, les mouvements, les ventes, les paiements et les inscriptions commerciales. Chaque boutique dispose de son propre périmètre de données.

## Stack

- React et Vite
- Node.js et Express
- MySQL
- Express Session
- Vitest et Supertest
- Docker Compose
- Brevo pour les e-mails

## Démonstration

La démonstration doit montrer :

1. La connexion administrateur ou commerçant.
2. La création et la modification d'un produit.
3. Une entrée et une sortie de stock.
4. La création d'une vente avec plusieurs produits.
5. Un paiement partiel suivi du passage automatique au statut payé.
6. Les alertes de stock et les statistiques du tableau de bord.
7. L'approbation d'une inscription commerçant.
8. Une utilisation sur ordinateur puis sur smartphone.

## Installation locale

```bash
cd backend
npm install
cp .env.example .env
node server.js
```

Dans un second terminal :

```bash
cd frontend
npm install
npm run dev
```

## Livrables restants

- Héberger l'application sur un service accessible publiquement.
- Configurer une base MySQL de production.
- Renseigner les identifiants Brevo réels.
- Prendre les captures d'écran finales.
- Enregistrer une démonstration courte.
- Publier le dépôt GitHub en tant que projet professionnel.
