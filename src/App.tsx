import { ChartBarIcon, CheckCircleIcon, DownloadSimpleIcon, GearSixIcon, PackageIcon, QuestionIcon, ShoppingCartIcon, type Icon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import type { LineInput, State } from '../shared/types.ts'
import welcome from './accueil.webp'
import { api, message } from './api.ts'
import { Help } from './Help.tsx'
import { TYPE_ICONS } from './icons.ts'
import { imageUrl } from './images.ts'
import { Sales } from './Sales.tsx'
import { SettingsForm } from './SettingsForm.tsx'
import { Stock } from './Stock.tsx'
import { Till } from './Till.tsx'

type Tab = 'caisse' | 'stock' | 'ventes' | 'reglages'
const TABS: Record<Tab, [name: string, icon: Icon]> = {
  caisse: ['Caisse', ShoppingCartIcon],
  stock: ['Stock', PackageIcon],
  ventes: ['Ventes', ChartBarIcon],
  reglages: ['Réglages', GearSixIcon],
}

export type Cart = { orderId?: number; label: string; lines: LineInput[]; dirty: boolean }
export const EMPTY_CART: Cart = { label: '', lines: [], dirty: false }

export function App() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('caisse')
  const [cart, setCart] = useState(EMPTY_CART)
  const [helping, setHelping] = useState(false)
  const [notice, setNotice] = useState<{ text: string } | null>(null)

  /** Relit les données. `done` confirme à l'écran ce qui vient d'être enregistré. */
  const refresh = useCallback(async (done?: string) => {
    if (done) setNotice({ text: done })
    try {
      const next = await api<State>('GET', '/state')
      setState(next)
      // Un article supprimé quitte la commande en cours : son numéro peut resservir pour un autre.
      setCart((c) => {
        const lines = c.lines.filter((l) => next.items.some((i) => i.id === l.itemId))
        return lines.length === c.lines.length ? c : { ...c, lines }
      })
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }, [])
  useEffect(() => void refresh(), [refresh])
  useEffect(() => {
    const timer = setTimeout(() => setNotice(null), 2500)
    return () => clearTimeout(timer)
  }, [notice])

  if (!state)
    return error ? (
      <main className="page">
        <p className="error" role="alert">
          {error}
        </p>
        <button onClick={() => refresh()}>Réessayer</button>
      </main>
    ) : null

  const { settings, items, orders } = state
  if (!settings)
    return (
      <main className="setup">
        <img src={welcome} alt="" />
        <div>
          <h1>Quel commerce tenez-vous ?</h1>
          <p>La caisse s'adapte à votre réponse. Vous pourrez la changer dans les réglages.</p>
          <SettingsForm
            settings={null}
            locked={false}
            onSaved={async () => {
              await refresh()
              setHelping(true)
            }}
          />
        </div>
      </main>
    )

  const ShopIcon = TYPE_ICONS[settings.type]
  return (
    <div className="app">
      <nav className="rail" aria-label="Écrans">
        <span className={settings.logo ? 'logo own' : 'logo'}>
          {settings.logo ? <img src={imageUrl({ image: settings.logo, name: '' })} alt="" /> : <ShopIcon aria-hidden />}
        </span>
        {Object.entries(TABS).map(([key, [name, TabIcon]]) => (
          <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key as Tab)}>
            <TabIcon weight={tab === key ? 'fill' : 'regular'} aria-hidden />
            {name}
          </button>
        ))}
        <button aria-haspopup="dialog" onClick={() => setHelping(true)}>
          <QuestionIcon aria-hidden />
          Aide
        </button>
      </nav>
      <div className="notice" role="status">
        {notice && (
          <p>
            <CheckCircleIcon weight="fill" aria-hidden /> {notice.text}
          </p>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {tab === 'caisse' && <Till {...{ settings, items, orders, cart, setCart, refresh }} />}
      {tab === 'stock' && <Stock {...{ settings, items, refresh }} />}
      {tab === 'ventes' && <Sales {...{ settings, refresh }} />}
      {tab === 'reglages' && (
        <main className="page narrow">
          <h1>Réglages</h1>
          <SettingsForm settings={settings} locked={items.length > 0} onSaved={refresh} />
          <section className="backup">
            <h2>Sauvegarde</h2>
            <p>
              Un seul fichier contient vos articles, vos ventes et vos réglages. Gardez-en une copie ailleurs que sur cet
              ordinateur, en lieu sûr : il contient aussi les noms de vos clients.
            </p>
            <a className="button" href="/api/backup" download>
              <DownloadSimpleIcon aria-hidden /> Télécharger une sauvegarde
            </a>
          </section>
        </main>
      )}
      {helping && <Help type={settings.type} onClose={() => setHelping(false)} />}
    </div>
  )
}
