import { WhatsappLogoIcon } from '@phosphor-icons/react'
import type { BusinessType } from '../shared/types.ts'
import caisse from './accueil/caisse.webp'
import facture from './accueil/facture.webp'
import stock from './accueil/stock.webp'
import { imageUrl } from './images.ts'
import logo from './logo.svg'

// Numéro au format international, chiffres seuls. Sans numéro, la page n'affiche pas le bouton.
const PHONE = import.meta.env.VITE_WHATSAPP as string | undefined
const ASK = 'Bonjour, je voudrais un accès à Bon Appoint pour mon commerce.'

const TYPES: { type: BusinessType; name: string; text: string; images: string[] }[] = [
  {
    type: 'boutique',
    name: 'Boutique',
    text: 'Vente à la pièce ou au kilo, codes-barres, et la liste de ce qu’il faut racheter.',
    images: ['savon', 'riz', 'tomate', 'chaussures'],
  },
  {
    type: 'restaurant',
    name: 'Restaurant',
    text: 'Chaque plat vendu retire ses ingrédients du stock. Les tables restent ouvertes jusqu’au paiement.',
    images: ['riz-poulet', 'burger', 'bissap', 'soupe'],
  },
  {
    type: 'services',
    name: 'Services',
    text: 'Prestations à prix fixe ou à l’heure, avec les produits vendus à côté.',
    images: ['coupe', 'couture', 'reparation', 'shampoing'],
  },
]

const Ask = () =>
  PHONE ? (
    <a className="button primary" href={`https://wa.me/${PHONE}?text=${encodeURIComponent(ASK)}`} target="_blank" rel="noreferrer">
      <WhatsappLogoIcon aria-hidden /> Demander un accès
    </a>
  ) : null

const Phone = ({ src, alt, lazy }: { src: string; alt: string; lazy?: boolean }) => (
  <div className="phone">
    <img src={src} alt={alt} width="780" height="1560" loading={lazy ? 'lazy' : undefined} />
  </div>
)

/** Page publique, à l'adresse « / », quand aucun compte n'est connecté. */
export function Home() {
  return (
    <div className="home">
      <header>
        <img src={logo} alt="" />
        <b>Bon Appoint</b>
        <a className="button" href="/connexion">
          Se connecter
        </a>
      </header>
      <main>
        <section className="promise">
          <div>
            <h1>Caisse, stock et factures sur votre téléphone, même quand la connexion coupe.</h1>
            <p>Sans réseau, vous continuez à encaisser. Les ventes partent toutes seules au retour de la connexion.</p>
            <Ask />
            <small>L’inscription se fait sur invitation.</small>
          </div>
          <Phone src={caisse} alt="La caisse sur un téléphone sans connexion : les articles et une commande de 1 800 F CFA." />
        </section>
        <section className="proofs">
          <div>
            <h2>Le stock suit chaque vente</h2>
            <p>Une vente retire les articles du stock. Quand il en reste trop peu, l’article est signalé.</p>
            <Phone lazy src={stock} alt="La liste des articles avec leur prix et ce qu’il en reste. Le jus de mangue est signalé « Bas »." />
          </div>
          <div>
            <h2>La facture est prête aussitôt</h2>
            <p>Un ticket ou une facture A4 au nom de votre commerce, à imprimer ou à garder en PDF.</p>
            <Phone lazy src={facture} alt="Une facture de 2 700 F CFA avec ses trois articles et les boutons pour l’imprimer." />
          </div>
        </section>
        <section className="trades">
          <h2>Boutique, restaurant ou services</h2>
          <ul>
            {TYPES.map(({ type, name, text, images }) => (
              <li key={type}>
                <div aria-hidden>
                  {images.map((image) => (
                    <img key={image} src={imageUrl({ image, name: '' })} alt="" loading="lazy" />
                  ))}
                </div>
                <h3>{name}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
          <p>Plusieurs commerces ? Un seul compte les réunit, avec le total des ventes du jour.</p>
          <Ask />
        </section>
      </main>
    </div>
  )
}
