import { CaretDownIcon, HandCoinsIcon, ListIcon, LockKeyIcon, MicrosoftExcelLogoIcon, VaultIcon, WhatsappLogoIcon, XIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import facture from './accueil/facture.webp'
import stock from './accueil/stock.webp'
import logo from './logo.svg'
import { Scene } from './Scene.tsx'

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

const Phone = ({ src, alt }: { src: string; alt: string }) => (
  <img className="phone" src={src} alt={alt} width="780" height="1560" loading="lazy" />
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

/** Page publique, à l'adresse « / », quand aucun compte n'est connecté. */
export function Home() {
  return (
    <div className="home">
      <Navbar />
      <main>
        <Scene ask={<Ask />} />
        <section id="fonctions" className="wide">
          <h2>Vous vendez. Le stock et les factures suivent.</h2>
          <div className="proofs">
            <article>
              <div>
                <h3>Le stock baisse à chaque vente</h3>
                <p>Quand il en reste trop peu, l’article passe dans la liste «&nbsp;À&nbsp;racheter&nbsp;».</p>
              </div>
              <Phone src={stock} alt="La liste des articles avec leur prix et ce qu’il en reste. Le jus de mangue est signalé « Bas »." />
            </article>
            <article>
              <div>
                <h3>La facture est prête aussitôt</h3>
                <p>Au nom de votre commerce : ticket, A4 ou PDF.</p>
              </div>
              <Phone src={facture} alt="Une facture de 2 700 F CFA avec ses trois articles." />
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
