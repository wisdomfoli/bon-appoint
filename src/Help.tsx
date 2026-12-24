import type { ReactNode } from 'react'
import type { BusinessType } from '../shared/types.ts'
import { Dialog } from './Dialog.tsx'
import { WORDS } from './format.ts'

const ARTICLES: Record<BusinessType, string> = {
  boutique:
    'Pour un produit à code-barres, cliquez dans le champ « Code-barres » et scannez-le. Pour vendre au poids, choisissez l’unité « kg ».',
  restaurant:
    'Créez d’abord les ingrédients : décochez « Vendu en caisse » et cochez « Suivre le stock ». Créez ensuite les plats, et indiquez leur recette pour une portion.',
  services:
    'Une prestation n’a pas de stock : laissez « Suivre le stock » décoché. Cochez-le pour les produits que vous vendez en plus.',
}

export function Help({ type, onClose }: { type: BusinessType; onClose: () => void }) {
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
      type === 'restaurant' ? 'Garder une table ouverte' : 'Encaisser plus tard',
      <p>
        Remplissez « {WORDS[type].label} », puis touchez « {WORDS[type].hold} ». La commande reste en haut de la caisse, sous{' '}
        {`« ${WORDS[type].open} »`}. Touchez-la pour la compléter ou l'encaisser.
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
      'Annuler une facture',
      <p>
        Dans Ventes, choisissez le jour, touchez le numéro de la facture, puis « Annuler cette facture ». Elle reste dans
        l'historique et un avoir du même montant est créé.
      </p>,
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
    <Dialog title="Comment ça marche" onClose={onClose}>
      <div className="help">
        {topics.map(([title, text], i) => (
          <details key={title} name="aide" open={i === 0}>
            <summary>{title}</summary>
            {text}
          </details>
        ))}
        <button className="primary" onClick={onClose}>
          J'ai compris
        </button>
      </div>
    </Dialog>
  )
}
