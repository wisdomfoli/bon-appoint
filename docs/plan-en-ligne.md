# Étape 1 : Bon Appoint en ligne, avec comptes et plusieurs commerces

Plan à valider. Aucun code n'est écrit avant l'accord. Rédigé le 25 décembre 2026.

## But

Une personne crée un compte, ajoute sa boutique et son resto, et les suit depuis n'importe quel appareil. Ses vendeurs encaissent sur un téléphone, une tablette ou un ordinateur, sans rien installer.

**L'étape est réussie quand :**

1. Un compte gère deux commerces, sans qu'un article, une vente ou un vendeur passe de l'un à l'autre.
2. Une personne d'un autre compte ne peut rien lire ni modifier, même en changeant l'adresse à la main.
3. Le propriétaire voit les ventes de tous ses commerces sur une page.
4. Les données actuelles d'ezazozo sont reprises, avec les mêmes totaux avant et après.
5. Une sauvegarde a été restaurée pour de vrai sur une machine vide.

## Ce que chacun verra

**Le propriétaire**

1. Il crée son compte avec une adresse mail et un mot de passe, puis confirme son adresse.
2. Il arrive sur « Mes commerces » :

```text
Mes commerces                              [Ajouter un commerce]

Aujourd'hui : 187 500 F CFA

ezazozo            Restaurant     142 000 F CFA    [Ouvrir]
Boutique Akpavi    Boutique        45 500 F CFA    [Ouvrir]
```

3. « Ouvrir » donne les écrans actuels : Caisse, Stock, Ventes, Réglages, Aide. Le nom du commerce reste affiché dans le menu et permet d'en changer.
4. Si ses commerces n'ont pas la même devise, il voit un total par devise. Rien n'est converti.

**Le vendeur**

1. Le propriétaire ou un gérant ouvre Réglages, « Autoriser un appareil », et obtient un code valable 10 minutes.
2. Sur la tablette de la caisse, on tape ce code une seule fois. L'appareil est alors lié à ce commerce, et à lui seul.
3. Chaque jour, le vendeur voit l'enseigne du commerce, choisit son nom et tape son code, comme aujourd'hui.
4. Tablette perdue : le propriétaire la retire de la liste et elle ne peut plus rien ouvrir.

**Qui peut faire quoi**

| | Propriétaire | Gérant | Vendeur |
|---|---|---|---|
| Accès | Mail et mot de passe | Code, sur un appareil autorisé | Code, sur un appareil autorisé |
| Commerces | Tous les siens | Un seul | Un seul |
| Vendre, faire une remise, clôturer | Oui | Oui | Oui |
| Stock, réglages, vendeurs, annulations | Oui | Oui | Non |
| Autoriser ou retirer un appareil | Oui | Oui | Non |
| Créer ou supprimer un commerce | Oui | Non | Non |

Un appareil autorisé dans un commerce sans vendeur enregistré a les droits d'un vendeur, jamais ceux d'un gérant.

## Choix techniques

### Données : un fichier SQLite par commerce

J'avais annoncé PostgreSQL. Après relecture du code, je recommande de garder SQLite avec un fichier par commerce.

| | Un fichier SQLite par commerce (conseillé) | PostgreSQL pour tous |
|---|---|---|
| Séparation des commerces | Chaque commerce a sa base : une requête ne peut pas mélanger deux commerces | Un filtre à ne jamais oublier dans chaque requête |
| Code existant | Règles de vente, stock et clôture gardées telles quelles | 63 appels à la base à réécrire |
| Reprise d'ezazozo | Copie du fichier | Conversion des données |
| Sauvegarde d'un commerce | Un fichier, comme aujourd'hui | Extraction à écrire |
| Total de plusieurs commerces | Une petite lecture par commerce | Une seule requête |
| Limite | Un seul serveur, avec un disque durable | Plusieurs serveurs possibles |

La limite d'un seul serveur se posera avec un grand nombre de commerces actifs en même temps. Un test de charge donnera un ordre de grandeur avant l'ouverture au public. On pourra passer à PostgreSQL plus tard si la mesure le demande.

```text
donnees/
  comptes.db              comptes, commerces, appareils autorisés
  commerces/
    3f9c….db              articles, ventes, stock, vendeurs d'un commerce
    a71e….db
```

`node:sqlite` est encore marqué expérimental dans Node 22, la version utilisée ici, et « release candidate » depuis Node 25.7. Le projet s'en sert déjà. La version de Node sera fixée sur le serveur.

### Comptes : Better Auth

Better Auth gère l'inscription, la connexion, la confirmation de l'adresse et le mot de passe oublié. Il fonctionne avec Express et accepte directement `node:sqlite`. Écrire cette partie à la main serait plus risqué. Les codes vendeurs actuels restent, avec leur propre système.

### Hébergement et sauvegardes

- **Serveur :** un hébergeur avec un disque durable, dans une région européenne. Vercel ne convient pas, car il ne garde pas de fichiers. Je propose Fly.io ou Railway, à trancher au lot 6 sur les prix officiels et un essai de vitesse depuis votre connexion.
- **Sauvegardes :** Litestream copie chaque base en continu vers un stockage séparé, chez un autre fournisseur, et prend en compte les nouveaux commerces tout seul.
- **Mails :** un service d'envoi pour la confirmation et le mot de passe oublié.

### Version installée sur ordinateur

Elle est figée sous l'étiquette `v1-locale` et reste téléchargeable avec ses lanceurs. `main` devient la version en ligne. Garder les deux à jour doublerait le travail.

## Ce qui doit changer dans le code

| Partie | Changement |
|---|---|
| `server/shop.ts` | Presque rien : les fonctions reçoivent déjà la base en paramètre |
| `server/app.ts` | Les adresses passent sous `/api/commerces/:id`. Le serveur vérifie l'accès, puis ouvre la bonne base |
| Règle « réservé à cet ordinateur » | Remplacée par le contrôle du domaine, la connexion et HTTPS |
| Dates | Elles suivent l'horloge du serveur. Chaque commerce aura son fuseau horaire, sinon une vente du soir pourrait compter pour un autre jour, ou une facture pour une autre année |
| Sessions des vendeurs | Gardées en base : aujourd'hui, un redémarrage déconnecte tout le monde |
| Écran à jour | Relecture au retour sur la page et toutes les 30 secondes, car un autre appareil a pu vendre entre-temps |
| `src/api.ts` | Le commerce ouvert est ajouté aux appels ; les photos et la sauvegarde suivent |
| Écrans nouveaux | Inscription, connexion, mot de passe oublié, Mes commerces, appareils |

## Sécurité

- Accès vérifié par le serveur à chaque appel. Un commerce d'un autre compte répond « introuvable ».
- Cookies `HttpOnly`, `Secure`, `SameSite`. HTTPS obligatoire.
- Nombre d'essais limité pour la connexion, l'inscription, les codes vendeurs et les codes d'appareil.
- Limites par compte : nombre de commerces, taille des photos, espace utilisé.
- Clés et mots de passe du service dans les variables du serveur, jamais dans GitHub.
- Suppression d'un commerce : archivé 30 jours, puis effacé, avec export proposé avant.
- Journal des actions sensibles : annulation, changement de code, appareil ajouté ou retiré.

**Inscriptions sur invitation** pendant toute cette étape. Sans vente hors connexion ni règles fiscales, ouvrir à tout le monde serait trop tôt.

## Les lots, dans l'ordre

Le travail se fait sur une branche `en-ligne`. Votre caisse actuelle continue de tourner jusqu'au bout.

| Lot | Contenu | Vérification |
|---|---|---|
| 1. Séparer les commerces | Une base par commerce, adresses par commerce, fuseau horaire | Les 30 tests actuels passent. Deux commerces ouverts ensemble ne se mélangent pas |
| 2. Comptes | Inscription sur invitation, connexion, mot de passe oublié | Chaque adresse de l'API testée sans connexion et avec le compte d'un autre |
| 3. Mes commerces | Créer, ouvrir, changer, archiver, total du jour | Parcours complet : une boutique et un resto dans le même compte |
| 4. Appareils et vendeurs | Autoriser, retirer, code vendeur, sessions gardées | Un appareil retiré est bloqué à l'appel suivant |
| 5. Reprise des données | Commande qui importe une base existante dans un compte | Mêmes nombres d'articles et de factures, mêmes totaux, sur une copie d'ezazozo |
| 6. Mise en ligne | Hébergeur, domaine, mails, sauvegardes, alertes en cas de panne | Restauration réelle, test de charge, essai sur iPhone et Android |

Je vous montre le résultat après le lot 3, puis après le lot 5. La mise en ligne n'a lieu qu'après votre accord.

## Ce que cette étape ne fait pas

- Vendre sans internet : c'est l'étape 2. D'ici là, une coupure bloque la vente en ligne.
- Bénéfice, crédit client, paiement partagé, retour partiel : étape 3.
- Factures officielles et vrai paiement mobile money.
- Deux tiroirs-caisses dans le même commerce. Plusieurs appareils peuvent vendre, mais la clôture compte un seul tiroir.
- Connexion par numéro de téléphone et SMS, qui coûte à chaque envoi. À revoir après l'essai avec des commerçants.

## Ce que vous aurez à faire, au lot 6

- Ouvrir les comptes chez l'hébergeur, le stockage des sauvegardes et le service de mails, et y mettre votre moyen de paiement.
- Acheter le nom de domaine. `bonappoint.com` et `bonappoint.app` étaient libres le 25 décembre 2026.
- Prévoir un budget mensuel. Des comparatifs de 2026 placent un petit serveur avec disque entre 5 et 20 dollars par mois environ, hors domaine, sauvegardes et mails. À confirmer sur les prix officiels avant de payer.

Le dépôt GitHub est public : tout le monde peut lire le code. Si vous voulez vendre un abonnement, passez-le en privé avant la mise en ligne. C'est votre décision et elle ne bloque pas les lots 1 à 5.

## Ce que votre accord valide

1. Un fichier SQLite par commerce, au lieu de PostgreSQL.
2. Un compte avec adresse mail et mot de passe, sans SMS pour l'instant.
3. Des inscriptions sur invitation pendant cette étape.
4. La version sur ordinateur figée, `main` devenant la version en ligne.

## Sources

- Better Auth avec `node:sqlite` : <https://github.com/better-auth/better-auth/blob/main/docs/content/docs/adapters/sqlite.mdx>
- Litestream, dossier de bases surveillé : <https://litestream.io/guides/directory-watcher/>
- État de `node:sqlite` : <https://nodejs.org/dist/latest/docs/api/sqlite.html>
- Comparatifs de prix d'hébergement : <https://tech-insider.org/render-vs-railway-vs-fly-io-2026/> et <https://sota.io/blog/railway-vs-render-vs-fly-pricing-2026>
