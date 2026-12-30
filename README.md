MiniStock

Application web de gestion commerciale, des produits, des stocks et des commandes.

MiniStock est une application Full-Stack conçue pour simplifier la gestion quotidienne des activités commerciales. Elle permet de suivre les produits, contrôler les stocks, gérer les commandes et consulter les performances de son activité.

Fonctionnalités

Tableau de bord

* Vue globale de l’activité commerciale.
* Statistiques des ventes et du chiffre d’affaires.
* Graphiques de suivi des revenus.
* Indicateurs de stock et alertes.

Gestion des produits

* Ajouter, consulter et modifier des produits.
* Gérer les prix et les quantités disponibles.
* Définir un seuil d’alerte personnalisé.
* Consulter l’état des stocks.

Gestion des stocks

* Enregistrer les entrées et sorties de stock.
* Consulter l’historique des mouvements.
* Détecter automatiquement les stocks faibles et les ruptures.
* Accéder aux produits concernés depuis les alertes.

Gestion des commandes

* Créer des commandes contenant plusieurs produits.
* Calculer automatiquement le montant total.
* Suivre les statuts : en attente, payée, livrée ou annulée.
* Déduire automatiquement les quantités du stock lors d’une commande.
* Restaurer les quantités lors de l’annulation.

Corbeille

* Supprimer temporairement un produit.
* Consulter les produits supprimés.
* Restaurer un produit.
* Effectuer une suppression définitive lorsque l’historique commercial le permet.

Technologies utilisées

Partie	Technologies
Interface	React, Vite
Serveur	Node.js, Express
Base de données	MySQL
Langages	JavaScript, CSS
Gestion du code	Git, GitHub

Installation

Prérequis

* Node.js (version LTS récente).
* MySQL.
* Git.

1. Récupérer le projet

git clone https://github.com/shalih8/ministock.git
cd ministock

2. Configurer le backend

cd backend
npm install

Créer un fichier .env dans le dossier backend :

```env
DATABASE_URL=mysql://root:VOTRE_MOT_DE_PASSE@localhost:3306/ministock
SESSION_SECRET=UNE_VALEUR_ALEATOIRE_LONGUE_ET_UNIQUE
FRONTEND_URL=http://localhost:5173
```

Remplacer VOTRE_MOT_DE_PASSE par le mot de passe MySQL local.

Créer préalablement la base de données MySQL ministock.

Démarrer le serveur :

node server.js

L’API fonctionne sur :

http://localhost:3000

3. Démarrer le frontend

Dans un deuxième terminal :

cd frontend
npm install
npm run dev

L’interface est accessible sur :

http://localhost:5173

Architecture du projet

ministock/
│
├── backend/
│   ├── db.js
│   ├── server.js
│   ├── package.json
│   └── .env
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   └── index.css
│   └── package.json
│
├── .gitignore
└── README.md

Fonctionnalités complémentaires implémentées

* Inscription des commerçants avec approbation administrateur.
* Vérification de l'adresse e-mail avec lien temporaire.
* Préparation de l'envoi Brevo.
* Récupération du mot de passe.
* Paiements partiels et historique des versements.
* Gestion des fournisseurs et des approvisionnements de marchandises.
* Dépenses de fonctionnement avec catégories, dates, descriptions, édition,
  suppression et filtres.
* Analyses financières par période, catégorie et mois, avec export CSV et rapport
  imprimable.
* Rentabilité calculée comme chiffre d'affaires moins coût des marchandises vendues
  moins dépenses de fonctionnement. Les achats d'approvisionnement sont suivis à
  part et ne sont pas déduits une seconde fois. Le coût des ventes utilise le coût
  moyen pondéré stocké lors de chaque vente.
* Application installable (PWA) avec cache de l'application.
* Isolation des données par boutique.
* Tests API automatisés avec Vitest et Supertest.

Tests

```bash
cd backend
npm test
```

```bash
cd frontend
npm run lint
npm run build
```

Déploiement Docker

```bash
Copy-Item .env.example .env
docker compose up --build
```

Variables principales dans `.env` :

* `MYSQL_ROOT_PASSWORD`
* `MYSQL_DATABASE`
* `MYSQL_USER`
* `MYSQL_PASSWORD`
* `SESSION_SECRET`
* `FRONTEND_URL`
* `BREVO_API_KEY`
* `BREVO_SENDER_EMAIL`
* `BREVO_SENDER_NAME`

Déploiement Railway

Le dépôt est préparé pour Railway avec `railway.json`, le `Dockerfile` multi-stage et la route de santé `/healthz`.

1. Créer un projet Railway et ajouter un service MySQL.
2. Ajouter le dépôt GitHub comme service d’application. Railway détectera le Dockerfile à la racine.
3. Dans les variables du service applicatif, définir :
   * `DATABASE_URL` en référence à la variable `MYSQL_URL` du service MySQL (par exemple `${{MySQL.MYSQL_URL}}`, en adaptant le nom du service).
   * `SESSION_SECRET` avec une valeur aléatoire longue et unique.
   * `FRONTEND_URL` avec le domaine HTTPS généré par Railway.
   * `BREVO_API_KEY` et `BREVO_SENDER_EMAIL` lorsque les identifiants Brevo sont disponibles.
4. Générer un domaine public pour le service applicatif, puis vérifier `/healthz`.
5. Contrôler les logs du premier démarrage : `initDb` applique les migrations avant d’accepter les requêtes.

Ne pas publier les variables secrètes dans GitHub. Les changements de schéma sont appliqués automatiquement au démarrage ; faire une sauvegarde de la base avant le premier déploiement sur une base existante.

Auteur

Projet développé dans le cadre d’un apprentissage Full-Stack.

Dépôt GitHub : https://github.com/shalih8/ministock

Guide de présentation : [PORTFOLIO.md](./PORTFOLIO.md)