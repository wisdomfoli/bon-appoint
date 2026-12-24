import { ChartBarIcon, GearSixIcon, PackageIcon, ShoppingCartIcon, type Icon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import type { LineInput, State } from '../shared/types.ts'
import welcome from './accueil.webp'
import { api, message } from './api.ts'
import { TYPE_ICONS } from './icons.ts'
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

  const refresh = useCallback(async () => {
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

  if (!state)
    return error ? (
      <main className="page">
        <p className="error" role="alert">
          {error}
        </p>
        <button onClick={refresh}>Réessayer</button>
      </main>
    ) : null

  const { settings, items, orders } = state
  if (!settings)
    return (
      <main className="setup">
        <header>
          <img src={welcome} alt="" />
          <h1>Bienvenue ! Quel commerce tenez-vous ?</h1>
          <p>La caisse s'adapte à votre réponse. Vous pourrez la changer dans les réglages.</p>
        </header>
        <SettingsForm settings={null} locked={false} onSaved={refresh} />
      </main>
    )

  const ShopIcon = TYPE_ICONS[settings.type]
  return (
    <div className="app">
      <nav className="rail" aria-label="Écrans">
        <span className="logo">
          <ShopIcon weight="fill" aria-hidden />
        </span>
        {Object.entries(TABS).map(([key, [name, TabIcon]]) => (
          <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key as Tab)}>
            <TabIcon weight={tab === key ? 'fill' : 'regular'} aria-hidden />
            {name}
          </button>
        ))}
      </nav>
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
        </main>
      )}
    </div>
  )
}
