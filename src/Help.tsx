import type { ReactNode } from 'react'
import type { BusinessType } from '../shared/types.ts'
import { WORDS } from './format.ts'

const ARTICLES: Record<BusinessType, string> = {
  boutique:
    'Pour un produit à code-barres, cliquez dans le champ « Code-barres » et scannez-le. Pour vendre au poids, choisissez l’unité « kg ».',
  restaurant:
    'Créez d’abord les ingrédients : décochez « Vendu en caisse » et cochez « Suivre le stock ». Créez ensuite les plats, et indiquez leur recette pour une portion.',
  services:
    'Une prestation n’a pas de stock : laissez « Suivre le stock » décoché. Cochez-le pour les produits que vous vendez en plus.',
}

export function Help({ type, device, onStart }: { type: BusinessType; device: boolean; onStart: () => void }) {
  const topics: [title: string, text: ReactNode][] = [
    [
      'Vendre',
      <ol>
        <li>
          Dans Caisse, touchez les articles{type === 'boutique' && ' ou scannez leur code-barres'}. Touchez deux fois pour en mettre
          deux.
        </li>
        <li>Touchez « Encaisser », choisissez le moyen de paiement, puis « Valider le paiement ».</li>
        <li>La facture est créée et le stock baisse tout seul. Vous pouvez l'imprimer en ticket ou en A4.</li>
      </ol>,
    ],
    [
      'Payer en plusieurs moyens',
      <p>
        Touchez « Partagé » et écrivez le montant de chaque moyen. « Le reste » complète tout seul. La monnaie se rend seulement sur
        les espèces.
      </p>,
    ],
    [
      'Faire crédit',
      <>
        <p>
          Touchez « À crédit » et donnez le nom du client. Pour un acompte, touchez « Partagé » et mettez le reste à crédit. La
          caisse reconnaît un client à son nom : écrivez-le toujours de la même façon.
        </p>
        <p>Quand il rembourse, allez dans Ventes, à « Crédits clients », et touchez « Encaisser ».</p>
      </>,
    ],
    [
      'Vendre sans internet',
      <p>
        Si la caisse était déjà ouverte sur cet appareil, continuez à encaisser. Le ticket porte un numéro provisoire, et la vente
        part toute seule au retour de la connexion. Le nombre de ventes à envoyer s'affiche en haut. N'effacez pas les données du
        navigateur avant.
      </p>,
    ],
    [
      type === 'restaurant' ? 'Garder une table ouverte' : 'Encaisser plus tard',
      <p>
        Remplissez « {WORDS[type].label} », puis touchez « {WORDS[type].hold} ». La commande reste en haut de la caisse, sous{' '}
        {`« ${WORDS[type].open} »`}. Touchez-la pour la compléter ou l'encaisser.
      </p>,
    ],
    [
      'Faire une remise',
      <p>
        Dans la commande, touchez le symbole % à côté d'un article, ou « Remise sur le total ». Donnez un pourcentage ou un montant.
      </p>,
    ],
    [
      'Ajouter un article',
      <>
        <p>Dans Stock, touchez « Nouvel article ». Donnez un nom, une catégorie, un prix et une photo si vous en avez une.</p>
        <p>{ARTICLES[type]}</p>
      </>,
    ],
    [
      'Suivre le stock',
      <ul>
        <li>
          <b>Réception</b> : ce qui vient d'arriver.
        </li>
        <li>
          <b>Perte</b> : ce qui est cassé, périmé ou volé.
        </li>
        <li>
          <b>Inventaire</b> : ce que vous comptez vraiment. La caisse corrige l'écart.
        </li>
        <li>
          <b>À racheter</b> : les articles passés sous votre seuil d'alerte.
        </li>
      </ul>,
    ],
    [
      'Annuler une facture ou reprendre un article',
      <p>
        Dans Ventes, choisissez le jour, touchez le numéro de la facture, puis « Annuler ou rendre des articles ». Choisissez toute
        la facture ou seulement certains articles. La facture reste dans l'historique, et l'avoir dit combien rendre et comment.
      </p>,
    ],
    [
      'Faire les comptes',
      <>
        <p>
          Dans Ventes, choisissez le jour, la semaine ou le mois pour voir les totaux et les articles les plus vendus. « Exporter
          pour Excel » donne un fichier pour votre comptable.
        </p>
        <p>
          Donnez un prix d'achat à vos articles pour voir le bénéfice : ventes hors TVA, moins ce que les articles vous ont coûté.
          Vos vendeurs ne le voient pas. Loyer, salaires et pertes ne sont pas comptés.
        </p>
        <p>
          En fin de journée, touchez « Clôturer la caisse » et comptez les espèces. La caisse calcule l'écart avec les ventes.
          Avec plusieurs points d'encaissement, ajoutez un tiroir-caisse dans Réglages : chacun se clôture à part.
        </p>
      </>,
    ],
    [
      'Changer les couleurs',
      <p>
        Dans Réglages (ou « Apparence » pour un vendeur), choisissez un thème clair ou sombre et votre couleur. Chaque appareil garde les
        siens.
      </p>,
    ],
    [
      'Donner un code à chaque vendeur',
      <p>
        Dans Réglages, ajoutez-vous d'abord : vous devenez gérant. Ajoutez ensuite vos vendeurs. Pour changer de personne, touchez le
        nom affiché en haut de la caisse.
      </p>,
    ],
    [
      'Vendre sur un autre appareil',
      device ? (
        <p>
          Cet appareil n'ouvre que cette caisse. Le propriétaire peut <a href="/connexion">se connecter à son compte</a>.
        </p>
      ) : (
        <p>
          Dans Réglages, touchez « Autoriser un appareil », puis tapez le code sur la tablette ou le téléphone du vendeur. Un
          appareil perdu ? Touchez « Retirer » : il n'ouvre plus rien.
        </p>
      ),
    ],
    [
      'Protéger vos données',
      <p>
        La caisse fait une copie chaque jour, mais sur ce même ordinateur. Chaque semaine, allez dans Réglages, touchez
        « Télécharger une sauvegarde » et mettez le fichier sur une clé USB.
      </p>,
    ],
  ]
  return (
    <main className="page help">
      <h1>Comment ça marche</h1>
      {topics.map(([title, text]) => (
        <section key={title}>
          <h2>{title}</h2>
          <div>{text}</div>
        </section>
      ))}
      <button className="primary" onClick={onStart}>
        Aller à la caisse
      </button>
    </main>
  )
}
