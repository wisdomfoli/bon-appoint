# Bon Appoint

Caisse, facturation et stock pour un ou plusieurs commerces, sur un seul ordinateur. « Mes commerces » les liste avec leurs ventes du jour, avoirs déduits. Un compte en a 20 au plus. À l'ajout, on choisit le type :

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

Un compte se crée sur invitation. Cette commande donne le lien d'inscription, valable 7 jours et pour cette adresse seulement :

```bash
npm run inviter -- adresse@exemple.com
```

Les messages (confirmation d'adresse, mot de passe oublié) s'affichent dans le terminal du serveur : aucun service d'envoi n'est encore branché.

Un double-clic sur `Caisse.command` (Mac) ou `Caisse.bat` (Windows 10 ou plus récent) fait tout cela et ouvre le navigateur. Gardez la fenêtre du terminal ouverte pendant la vente : la fermer arrête la caisse. Si l'ordinateur bloque le fichier parce qu'il vient d'internet, autorisez-le : sur Mac dans Réglages Système, Confidentialité et sécurité ; sur Windows avec « Informations complémentaires », puis « Exécuter quand même ».

| Commande | Effet |
| --- | --- |
| `npm start` | Construit et lance la version finale |
| `npm run dev` | Lance la version de développement |
| `npm test` | Tests : calculs, ventes, stock, avoirs |
| `npm run test:e2e` | Parcours complet dans Google Chrome, sur une base d'essai |
| `npm run typecheck`, `npm run lint` | Vérifications du code, lancées aussi avant chaque commit |
| `npm run inviter -- adresse@exemple.com` | Donne un lien d'inscription |
| `npm run importer -- chemin/caisse.db adresse@exemple.com` | Reprend une ancienne caisse dans un compte |
| `npm run codes:effacer -- "Nom"` | Retire tous les vendeurs d'un commerce, si le gérant a oublié son code |

Variables facultatives : `PORT` (4300 par défaut), `CAISSE_DATA` (dossier des données, `data` par défaut) et `VITE_WHATSAPP`, le numéro du bouton « Demander un accès » de la page d'accueil. Il s'écrit en chiffres avec l'indicatif du pays, dans un fichier `.env.local`. Sans lui, « Se connecter » prend sa place.

## Appareils des vendeurs

Dans Réglages, « Autoriser un appareil » donne un code valable 10 minutes, pour une seule fois. Sur l'autre appareil, on l'écrit à l'adresse `/appareil`. L'appareil n'ouvre alors que cette caisse, et le compte éventuellement connecté y est fermé. « Retirer » le bloque dès l'appel suivant.

Un vendeur tape son code une fois par jour (16 heures). Le propriétaire peut entrer dans une caisse verrouillée avec le mot de passe de son compte.

Tant que la caisse ne répond qu'à cet ordinateur, un appareil se teste dans un autre navigateur ou une fenêtre privée.

## Données et sauvegardes

Chaque commerce a son fichier dans `data/commerces`, photos et logo compris. `data/comptes.db` contient les comptes, la liste des commerces et les appareils autorisés. `data/secret.key` signe les connexions : ne la partagez pas. Elle n'est pas dans les sauvegardes. Si elle manque, une autre est créée et chacun se reconnecte. Une copie datée de l'ensemble est créée chaque jour dans `data/sauvegardes`. Ces copies sont sur le même disque : dans Réglages, « Télécharger une sauvegarde » donne un fichier à garder sur une clé ou dans le cloud.

Un commerce archivé ne vend plus et peut être rétabli pendant 30 jours, puis son fichier est effacé. Les copies déjà faites dans `data/sauvegardes` restent. Avant d'archiver, « Télécharger » donne le fichier du commerce. Archiver et télécharger demandent le mot de passe du compte. Un gérant télécharge aussi une sauvegarde dans Réglages, avec son code.

Pour restaurer un commerce : arrêter la caisse, supprimer les fichiers `-wal` et `-shm` qui portent son numéro, remplacer son fichier `.db` par la copie du même nom, relancer.

### Reprendre une ancienne caisse

Une base d'avant les comptes (`data/caisse.db`, ou un fichier « Télécharger une sauvegarde ») s'ajoute à un compte déjà confirmé :

1. Arrêtez l'ancienne caisse, sinon ses ventes suivantes manqueront dans la copie.
2. Lancez `npm run importer -- chemin/caisse.db adresse@exemple.com`, sur l'ordinateur de cette caisse : son fuseau horaire est écrit dans la copie.
3. Comparez les nombres affichés avec l'ancienne caisse.

L'original est ouvert en lecture seule. Articles, stock, factures, clôtures, photos et codes vendeurs sont repris, et la numérotation des factures continue. La même caisse ne s'importe pas deux fois dans un compte, sauf si la première copie est archivée. Ne copiez pas `caisse.db` à la main : ses dernières ventes sont dans le fichier `caisse.db-wal` à côté.

## Vendre sans connexion

Une caisse déjà ouverte sur un appareil s'y rouvre sans connexion et continue d'encaisser. Chaque vente reste dans le navigateur avec ses prix du moment et un numéro de ticket provisoire. Elle part au retour de la connexion et reçoit alors son numéro de facture. Une vente envoyée deux fois n'est comptée qu'une fois. Si elle est envoyée par un autre vendeur, plus de 16 heures après, ou à un prix différent du stock, le gérant la voit « à vérifier » dans Ventes.

Une caisse rouverte sans connexion n'a que les droits d'un vendeur. S'il y a des codes, elle se verrouille 16 heures après le dernier échange avec le serveur, et il faut alors la connexion pour l'ouvrir.

Sans connexion, on ne peut pas mettre une commande en attente, taper un code vendeur, voir les ventes ni clôturer. Le stock affiché ne baisse pas, et peut passer sous zéro à l'envoi. Effacer les données du navigateur efface les ventes pas encore envoyées. Hors de `localhost`, le navigateur exige une adresse en `https`.

## Règles de calcul

- Les prix sont saisis taxe comprise. La TVA est extraite par taux sur le total.
- Les montants sont des entiers (centimes ou francs), les quantités des millièmes d'unité.
- Une remise sur le total est répartie entre les lignes, pour que la TVA porte sur le montant payé.
- Le jour d'une vente et l'année d'une facture suivent le fuseau horaire du commerce.
- Une facture ne s'efface pas. L'annuler, ou rendre certains articles, crée un avoir.
- Un avoir réduit d'abord ce que le client doit encore sur cette vente, puis suit les moyens de paiement de la vente. Un crédit déjà remboursé se rend en espèces.
- Un paiement peut être partagé. Seules les espèces données en trop se rendent.
- La clôture se fait par tiroir-caisse. Elle compare les espèces comptées à celles encaissées depuis la clôture précédente, remboursements de crédit compris, avoirs déduits.
- Le bénéfice est la vente hors TVA moins le prix d'achat au jour de la vente. Un plat coûte la somme de ses ingrédients. Les lignes sans prix d'achat et les pertes n'y sont pas. Un vendeur ne le voit pas.
- Un article jamais vendu peut être supprimé. Un article déjà vendu s'archive.
- Le stock d'une table ouverte sort à l'encaissement, pas à la prise de commande.

## Limites

- La caisse ne répond qu'à l'ordinateur sur lequel elle tourne.
- Dans un navigateur où le compte du propriétaire reste ouvert, tout le monde voit « Mes commerces » et les ventes du jour. Reliez plutôt un appareil pour les vendeurs.
- Les codes vendeurs sont facultatifs et règlent qui fait quoi à l'écran. Ils ne protègent pas les fichiers : une personne qui sait ouvrir un terminal sur cet ordinateur peut les effacer.
- Le logiciel n'est certifié dans aucun pays. Vérifiez vos obligations avant de l'utiliser pour de vraies ventes.
- « TMoney » et « Flooz » (au Togo), « Mobile money » (ailleurs) et « Carte » notent le moyen de paiement. Aucun paiement n'est déclenché.

## Dossiers

- `server` : API Express, règles de vente et base SQLite
- `shared` : types et calcul de la TVA
- `src` : écrans React
