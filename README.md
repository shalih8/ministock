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

DATABASE_URL=mysql://root:VOTRE_MOT_DE_PASSE@localhost:3306/ministock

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

Évolutions prévues

* Authentification et gestion des comptes utilisateurs.
* Modification et récupération du mot de passe.
* Gestion de plusieurs commerçants avec isolation des données.
* Gestion des fournisseurs.
* Gestion des approvisionnements.
* Suivi des dépenses et de la rentabilité.
* Rapports avancés et export PDF/Excel.
* Application installable (PWA).
* Hébergement et mise en ligne.

Auteur

Projet développé dans le cadre d’un apprentissage Full-Stack.

Dépôt GitHub : https://github.com/shalih8/ministock