import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import devantAtelier from './accueil/devant-atelier.webp'
import devantBoutique from './accueil/devant-boutique.webp'
import devantCoupure from './accueil/devant-coupure.webp'
import devantMaquis from './accueil/devant-maquis.webp'
import ecranAtelier from './accueil/ecran-atelier.webp'
import ecranBoutique from './accueil/ecran-boutique.webp'
import ecranCoupure from './accueil/ecran-coupure.webp'
import ecranMaquis from './accueil/ecran-maquis.webp'
import fondAtelier from './accueil/fond-atelier.webp'
import fondBoutique from './accueil/fond-boutique.webp'
import fondCoupure from './accueil/fond-coupure.webp'
import fondMaquis from './accueil/fond-maquis.webp'
import cousuCourt from './accueil/mots-cousu-court.webp'
import cousu from './accueil/mots-cousu.webp'
import nuitCourt from './accueil/mots-nuit-court.webp'
import nuit from './accueil/mots-nuit.webp'
import serviCourt from './accueil/mots-servi-court.webp'
import servi from './accueil/mots-servi.webp'
import totalCourt from './accueil/mots-total-court.webp'
import total from './accueil/mots-total.webp'
import venduCourt from './accueil/mots-vendu-court.webp'
import vendu from './accueil/mots-vendu.webp'

const SCENES = [
  { name: 'boutique', back: fondBoutique, front: devantBoutique, screen: ecranBoutique, word: vendu, short: venduCourt, price: '2 700 F', what: 'savon, huile, jus' },
  { name: 'coupure', back: fondCoupure, front: devantCoupure, screen: ecranCoupure, word: nuit, short: nuitCourt, price: '2 700 F', what: 'sans réseau' },
  { name: 'maquis', back: fondMaquis, front: devantMaquis, screen: ecranMaquis, word: servi, short: serviCourt, price: '4 200 F', what: 'poulet, bissap' },
  { name: 'atelier', back: fondAtelier, front: devantAtelier, screen: ecranAtelier, word: cousu, short: cousuCourt, price: '17 500 F', what: 'robe, retouche' },
  { name: 'soir', back: fondCoupure, front: devantCoupure, screen: ecranBoutique, word: total, short: totalCourt, price: '84 500 F', what: 'ventes du jour' },
]
const COINS = 24

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
/** La lumière hésite avant de s'éteindre. */
const flicker = (x: number) => (x < 0.25 ? 0 : x < 0.4 ? 0.8 : x < 0.55 ? 0.15 : x < 0.7 ? 0.9 : x < 0.8 ? 0.5 : 1)

/** Fait avancer la scène avec le défilement. Une unité = un moment ; chaque décor s'ouvre un peu avant son texte. */
function play(root: HTMLElement) {
  const all = <T extends HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)]
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const scenes = all('.decor')
  const cards = all('.moment > div')
  const depths = [...all('.back').map((e) => [e, -1] as const), ...all('.word').map((e) => [e, -0.45] as const), ...all('.front').map((e) => [e, 1] as const)]
  const coins = root.querySelector<HTMLElement>('.coins')
  const paper = root.querySelector<HTMLElement>('.paper')
  let at = NaN
  let drawn = ''
  let mouse = 0
  let mouseAt = 0
  let frame = 0
  const draw = () => {
    frame = 0
    const step = root.querySelector<HTMLElement>('.moment')!.offsetHeight
    const goal = Math.max(0, -root.getBoundingClientRect().top / step)
    at = Number.isNaN(at) || still || Math.abs(goal - at) < 0.0005 ? goal : at + (goal - at) * 0.16
    mouseAt += (mouse - mouseAt) * 0.08
    const key = `${at.toFixed(4)} ${mouseAt.toFixed(3)}`
    if (key !== drawn) {
      drawn = key
      const u = at + 0.3
      scenes.forEach((scene, k) => {
        const x = k === 0 ? 1 : still ? Number(u >= k) : clamp((u - k + 0.14) / 0.28)
        const hidden = x === 0 || (k + 1 < scenes.length && u > k + 1.15)
        scene.style.visibility = hidden ? 'hidden' : 'visible'
        if (k === 1) scene.style.opacity = String(flicker(x))
        // Les autres décors sortent de l'écran du téléphone.
        else if (k > 1) scene.style.clipPath = x === 1 ? 'none' : `circle(${ease(x) * 130}vmax at var(--phone))`
      })
      cards.forEach((card, k) => {
        const seen = still ? 1 : (k === 0 ? 1 : ease((at - k + 0.3) / 0.12)) * (k + 1 < cards.length ? 1 - ease((at - k - 0.3) / 0.1) : 1)
        card.style.opacity = String(seen)
        card.style.pointerEvents = seen < 0.5 ? 'none' : ''
      })
      if (!still) {
        const pan = Math.sin(at * 2.6) * (innerWidth > innerHeight ? 1.1 : 0.4) + mouseAt * 0.7
        for (const [e, depth] of depths) e.style.transform = `translate3d(${pan * depth}%, 0, 0) scale(${1 + (depth + 1) * 0.012 * (1 - Math.cos(at * 2.6))})`
      }
      if (paper) paper.style.transform = `translateY(${still ? 0 : 100 - Math.round(clamp((u - 1.2) / 0.35) * 14) * (100 / 14)}%)`
      if (coins) {
        const n = still ? COINS - 1 : Math.round(clamp((u - 4.12) / 0.45) * (COINS - 1))
        coins.style.backgroundPosition = `${(n % 6) * 20}% ${Math.floor(n / 6) * (100 / 3)}%`
      }
    }
    if (at !== goal || Math.abs(mouse - mouseAt) > 0.002) ask()
  }
  const ask = () => {
    frame ||= requestAnimationFrame(draw)
  }
  const point = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || still) return
    mouse = (e.clientX / innerWidth) * 2 - 1
    ask()
  }
  draw()
  addEventListener('scroll', ask, { passive: true })
  addEventListener('resize', ask)
  addEventListener('pointermove', point)
  return () => {
    cancelAnimationFrame(frame)
    removeEventListener('scroll', ask)
    removeEventListener('resize', ask)
    removeEventListener('pointermove', point)
  }
}

/** Une journée au comptoir : le décor reste à l'écran et change pendant que les textes défilent. */
export function Scene({ ask }: { ask: ReactNode }) {
  const root = useRef<HTMLElement>(null)
  // Le premier décor s'affiche d'abord ; les autres se chargent ensuite.
  const [loaded, setLoaded] = useState(document.readyState === 'complete')
  useEffect(() => {
    const load = () => setLoaded(true)
    addEventListener('load', load)
    return () => removeEventListener('load', load)
  }, [])
  useEffect(() => play(root.current!), [loaded])
  return (
    <section className="story" ref={root}>
      <div className="stage" aria-hidden>
        {(loaded ? SCENES : SCENES.slice(0, 1)).map((s) => (
          <div key={s.name} className={`decor ${s.name}`}>
            <div className="frame">
              <img className="back" src={s.back} alt="" />
            </div>
            <picture className="word">
              <source media="(max-aspect-ratio: 1/1)" srcSet={s.short} />
              <img src={s.word} alt="" />
            </picture>
            <div className="frame">
              <div className="front">
                <img src={s.front} alt="" />
                <img className="screen" src={s.screen} alt="" />
                {s.name === 'coupure' && (
                  <div className="slot">
                    <div className="paper">
                      <b>Boutique Soleil</b>
                      <p>Savon × 2 <span>700</span></p>
                      <p>Huile 1 L <span>1 200</span></p>
                      <p>Jus <span>800</span></p>
                      <p><b>Total <span>2 700 F</span></b></p>
                    </div>
                  </div>
                )}
                {s.name === 'soir' && <div className="coins" />}
              </div>
            </div>
            <p className="tag">
              <b>{s.price}</b> {s.what}
            </p>
          </div>
        ))}
      </div>
      <div className="moments">
        {[
          <Fragment key="0">
            <h1>La caisse qui continue quand la connexion coupe.</h1>
            <p>Ventes, stock et factures sur votre téléphone.</p>
            {ask}
          </Fragment>,
          <Fragment key="1">
            <h2>Plus de réseau. La vente passe.</h2>
            <p>Le client repart avec son ticket. Tout s’envoie au retour de la connexion.</p>
          </Fragment>,
          <Fragment key="2">
            <h2>Au restaurant, les tables restent ouvertes.</h2>
            <p>Vous ajoutez les plats jusqu’au paiement. Chaque plat retire ses ingrédients du stock.</p>
          </Fragment>,
          <Fragment key="3">
            <h2>À l’atelier, chaque travail a son prix.</h2>
            <p>Un prix fixe ou à l’heure, avec les produits vendus à côté.</p>
          </Fragment>,
          <Fragment key="4">
            <h2>Le soir, vous comptez le tiroir.</h2>
            <p>La caisse dit s’il manque de l’argent, et combien.</p>
            {ask}
          </Fragment>,
        ].map((text, k) => (
          <div key={k} className="moment" id={k === 2 ? 'commerces' : undefined}>
            <div>{text}</div>
          </div>
        ))}
      </div>
    </section>
  )
}
