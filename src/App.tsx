import { useCallback, useEffect, useState } from 'react'
import type { LineInput, State } from '../shared/types.ts'
import { api, message } from './api.ts'
import { Sales } from './Sales.tsx'
import { SettingsForm } from './SettingsForm.tsx'
import { Stock } from './Stock.tsx'
import { Till } from './Till.tsx'

const TABS = { caisse: 'Caisse', stock: 'Articles et stock', ventes: 'Ventes', reglages: 'Réglages' }
type Tab = keyof typeof TABS

export type Cart = { orderId?: number; label: string; lines: LineInput[]; dirty: boolean }
export const EMPTY_CART: Cart = { label: '', lines: [], dirty: false }

export function App() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('caisse')
  const [cart, setCart] = useState(EMPTY_CART)

  const refresh = useCallback(async () => {
    try {
      setState(await api<State>('GET', '/state'))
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
          <h1>Quel commerce tenez-vous ?</h1>
          <p>La caisse s'adapte à votre réponse. Vous pourrez la changer dans les réglages.</p>
        </header>
        <SettingsForm settings={null} locked={false} onSaved={refresh} />
      </main>
    )

  return (
    <>
      <header className="bar">
        <strong>{settings.name}</strong>
        <nav aria-label="Écrans">
          {Object.entries(TABS).map(([key, name]) => (
            <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key as Tab)}>
              {name}
            </button>
          ))}
        </nav>
      </header>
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
    </>
  )
}
