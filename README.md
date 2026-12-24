# Caisse

Caisse, facturation et stock pour un petit commerce, sur un seul ordinateur. Au premier lancement, on choisit le type de commerce :

- **Boutique** : vente au comptoir, code-barres, vente au poids.
- **Restaurant** : tables ouvertes, et chaque plat vendu retire ses ingrédients du stock.
- **Services** : prestations sans stock, produits en stock.

Chaque encaissement crée une facture numérotée et sort les articles du stock en une seule opération.

## Lancer

Il faut Node.js 22.13 ou plus récent.

```bash
npm install
npm start
```

Ouvrir ensuite <http://localhost:4300>.

Sur Mac, un double-clic sur `Caisse.command` fait tout cela et ouvre le navigateur. Gardez la fenêtre du terminal ouverte pendant la vente : la fermer arrête la caisse. Si macOS bloque le fichier parce qu'il vient d'internet, autorisez-le dans Réglages Système, Confidentialité et sécurité.

Windows n'est pas pris en charge pour l'instant.

| Commande | Effet |
| --- | --- |
| `npm start` | Construit et lance la version finale |
| `npm run dev` | Lance la version de développement |
| `npm test` | Tests : calculs, ventes, stock, avoirs |
| `npm run test:e2e` | Parcours complet dans Google Chrome, sur une base d'essai |
| `npm run typecheck`, `npm run lint` | Vérifications du code |

Variables facultatives : `PORT` (4300 par défaut) et `CAISSE_DATA` (dossier des données, `data` par défaut).

## Données et sauvegardes

Tout est dans `data/caisse.db`, photos et logo compris. Une copie datée est créée chaque jour dans `data/sauvegardes`. Ces copies sont sur le même disque : dans Réglages, « Télécharger une sauvegarde » donne un fichier à garder sur une clé ou dans le cloud.

Pour restaurer : arrêter la caisse, supprimer `caisse.db-wal` et `caisse.db-shm`, remplacer `caisse.db` par la copie choisie, relancer.

## Règles de calcul

- Les prix sont saisis taxe comprise. La TVA est extraite par taux sur le total.
- Les montants sont des entiers (centimes ou francs), les quantités des millièmes d'unité.
- Une facture ne s'efface pas. L'annuler crée un avoir.
- Un article jamais vendu peut être supprimé. Un article déjà vendu s'archive.
- Le stock d'une table ouverte sort à l'encaissement, pas à la prise de commande.

## Limites

- Pas de mot de passe : la caisse ne répond qu'à l'ordinateur sur lequel elle tourne.
- Le logiciel n'est certifié dans aucun pays. Vérifiez vos obligations avant de l'utiliser pour de vraies ventes.
- « Mobile money » et « Carte » notent le moyen de paiement. Aucun paiement n'est déclenché.

## Dossiers

- `server` : API Express, règles de vente et base SQLite
- `shared` : types et calcul de la TVA
- `src` : écrans React
