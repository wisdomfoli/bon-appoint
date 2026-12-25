import { CaretDownIcon, HandCoinsIcon, ListIcon, LockKeyIcon, MicrosoftExcelLogoIcon, VaultIcon, WhatsappLogoIcon, XIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import caisse from './accueil/caisse.webp'
import huile from './accueil/comptoir-huile.webp'
import jus from './accueil/comptoir-jus.webp'
import savon from './accueil/comptoir-savon.webp'
import facture from './accueil/facture.webp'
import stock from './accueil/stock.webp'
import { imageUrl } from './images.ts'
import logo from './logo.svg'

// Numéro au format international, chiffres seuls. Sans numéro, « Se connecter » prend la place du bouton.
const PHONE = import.meta.env.VITE_WHATSAPP as string | undefined
const ASK = 'Bonjour, je voudrais un accès à Bon Appoint pour mon commerce.'

const LINKS = [
  ['#fonctions', 'Fonctions'],
  ['#commerces', 'Commerces'],
  ['#etapes', 'Comment démarrer'],
  ['#questions', 'Questions'],
]
const EXTRAS = [
  [HandCoinsIcon, 'Le crédit des clients', 'Notez qui doit combien, encaissez plus tard, en une ou plusieurs fois.'],
  [VaultIcon, 'La clôture du soir', 'Comptez le tiroir. La caisse dit s’il manque de l’argent, et combien.'],
  [LockKeyIcon, 'Un code par vendeur', 'Chaque vente porte un nom. Les prix et le stock restent au gérant.'],
  [MicrosoftExcelLogoIcon, 'Les ventes dans Excel', 'Le jour, la semaine ou le mois, dans un fichier prêt à ouvrir.'],
] as const
const TYPES: [name: string, text: string, images: string[]][] = [
  ['Boutique', 'Vente à la pièce ou au kilo, codes-barres, et la liste de ce qu’il faut racheter.', ['riz', 'lessive', 'tomate']],
  ['Restaurant', 'Les tables restent ouvertes jusqu’au paiement. Chaque plat retire ses ingrédients du stock.', ['bissap', 'riz-poulet', 'burger']],
  ['Services', 'Prestations à prix fixe ou à l’heure, avec les produits vendus à côté.', ['shampoing', 'couture', 'coupe']],
]
const STEPS = [
  ['Demandez un accès', 'Vous recevez un lien d’invitation pour créer votre compte.'],
  ['Ouvrez votre commerce', 'Choisissez boutique, restaurant ou services, donnez son nom et ajoutez vos articles.'],
  ['Vendez à plusieurs', 'Un code relie le téléphone de chaque vendeur à votre caisse.'],
]
const QUESTIONS = [
  [
    'Que se passe-t-il quand la connexion coupe ?',
    'Vous continuez à vendre sur l’appareil où la caisse est déjà ouverte. Le client reçoit un ticket provisoire. Au retour du réseau, la vente part toute seule et prend son numéro de facture.',
  ],
  [
    'Faut-il une imprimante ?',
    'Non. La facture s’affiche à l’écran et se garde en PDF. Avec une imprimante, vous sortez un ticket ou une page A4.',
  ],
  [
    'TMoney et Flooz sont-ils pris en charge ?',
    'La caisse note comment le client a payé : espèces, TMoney, Flooz ou carte. L’argent arrive directement chez vous, il ne passe pas par Bon Appoint.',
  ],
  [
    'Puis-je gérer plusieurs commerces ?',
    'Oui. Un seul compte réunit votre boutique et votre restaurant, chacun avec ses articles et ses vendeurs. Vous voyez le total des ventes du jour.',
  ],
  ['Mes données restent-elles à moi ?', 'Oui. Vous téléchargez une sauvegarde complète et vos ventes pour Excel quand vous voulez.'],
]

const Ask = () =>
  PHONE ? (
    <a className="button ask" href={`https://wa.me/${PHONE}?text=${encodeURIComponent(ASK)}`} target="_blank" rel="noreferrer">
      <WhatsappLogoIcon aria-hidden /> Demander un accès
    </a>
  ) : (
    <a className="button ask" href="/connexion">
      Se connecter
    </a>
  )

const Phone = ({ src, alt, lazy }: { src: string; alt: string; lazy?: boolean }) => (
  <img className="phone" src={src} alt={alt} width="780" height="1560" loading={lazy ? 'lazy' : undefined} />
)

function Navbar() {
  const [open, setOpen] = useState(false)
  return (
    <header className="navbar">
      <div className="wide">
        <a className="name" href="/">
          <img src={logo} alt="" /> Bon Appoint
        </a>
        <nav id="menu" className={open ? 'open' : undefined} aria-label="Sections de la page" onClick={() => setOpen(false)}>
          {LINKS.map(([href, name]) => (
            <a key={href} href={href}>
              {name}
            </a>
          ))}
        </nav>
        <a className="login" href="/connexion">
          Se connecter
        </a>
        {PHONE && <Ask />}
        <button className="round" aria-label="Menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
          {open ? <XIcon aria-hidden /> : <ListIcon aria-hidden />}
        </button>
      </div>
    </header>
  )
}

/** Le comptoir : les trois produits posés, la caisse qui les compte, le ticket qui sort. Mêmes articles et mêmes prix partout. */
const Hero = () => (
  <section className="hero">
    <div className="wide">
      <div className="pitch">
        <h1>La caisse qui continue quand la connexion coupe.</h1>
        <p>Ventes, stock et factures sur votre téléphone, pour votre boutique, votre restaurant ou vos services.</p>
        <div className="actions">
          <Ask />
          <a className="button" href="#fonctions">
            Voir la caisse
          </a>
        </div>
      </div>
      <div className="goods" aria-hidden>
        <img src={savon} alt="" />
        <img src={huile} alt="" />
        <img src={jus} alt="" />
      </div>
      <div className="till-scene">
        <Phone src={caisse} alt="La caisse sur un téléphone sans connexion, avec une commande de 2 700 F CFA." />
        <div className="receipt" aria-hidden>
          <b>Boutique Soleil</b>
          <p>
            Savon × 2 <span>700</span>
          </p>
          <p>
            Huile 1 L <span>1 200</span>
          </p>
          <p>
            Jus de mangue <span>800</span>
          </p>
          <p className="sum">
            Total <span>2 700 F</span>
          </p>
          <small>Merci de votre visite.</small>
        </div>
      </div>
    </div>
  </section>
)

/** Page publique, à l'adresse « / », quand aucun compte n'est connecté. */
export function Home() {
  return (
    <div className="home">
      <Navbar />
      <main>
        <Hero />
        <section id="fonctions" className="wide">
          <h2>Vous vendez. Le stock et les factures suivent.</h2>
          <div className="proofs">
            <article>
              <div>
                <h3>Le stock baisse à chaque vente</h3>
                <p>Quand il en reste trop peu, l’article passe dans la liste «&nbsp;À&nbsp;racheter&nbsp;».</p>
              </div>
              <Phone lazy src={stock} alt="La liste des articles avec leur prix et ce qu’il en reste. Le jus de mangue est signalé « Bas »." />
            </article>
            <article>
              <div>
                <h3>La facture est prête aussitôt</h3>
                <p>Au nom de votre commerce : ticket, A4 ou PDF.</p>
              </div>
              <Phone lazy src={facture} alt="Une facture de 2 700 F CFA avec ses trois articles." />
            </article>
          </div>
          <ul className="extras">
            {EXTRAS.map(([Icon, name, text]) => (
              <li key={name}>
                <Icon aria-hidden />
                <h3>{name}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>
        <section id="commerces" className="band">
          <div className="wide">
            <h2>Un comptoir pour chaque métier</h2>
            <ul>
              {TYPES.map(([name, text, images]) => (
                <li key={name}>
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
          </div>
        </section>
        <section id="etapes" className="wide">
          <h2>Ouvert en trois étapes</h2>
          <ol>
            {STEPS.map(([name, text]) => (
              <li key={name}>
                <h3>{name}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>
        <section id="questions" className="wide">
          <h2>Vos questions</h2>
          <div>
            {QUESTIONS.map(([question, answer]) => (
              <details key={question} name="questions">
                <summary>
                  {question} <CaretDownIcon aria-hidden />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="closing">
          <div className="wide">
            <h2>Votre prochaine vente peut passer par ici.</h2>
            <p>L’inscription se fait sur invitation, pour bien accompagner chaque commerce.</p>
            <Ask />
          </div>
        </section>
      </main>
      <footer>
        <div className="wide">
          <a className="name" href="/">
            <img src={logo} alt="" /> Bon Appoint
          </a>
          <nav aria-label="Pied de page">
            {LINKS.map(([href, name]) => (
              <a key={href} href={href}>
                {name}
              </a>
            ))}
            <a href="/appareil">Relier un appareil de vendeur</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
