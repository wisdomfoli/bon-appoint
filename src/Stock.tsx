import { ClipboardTextIcon, PlusIcon, TrashIcon, TruckIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Item, Settings, StockAction } from '../shared/types.ts'
import { available, money, qtyUnit } from './format.ts'
import { ItemDialog } from './ItemDialog.tsx'
import { StockDialog } from './StockDialog.tsx'
import { Thumb } from './Thumb.tsx'

const isLow = (i: Item) => i.active && i.tracked && i.stock <= i.alertAt

export function Stock({ settings, items, refresh }: { settings: Settings; items: Item[]; refresh: (done?: string) => Promise<void> }) {
  const [chosen, setFilter] = useState<'actifs' | 'bas' | 'archives'>('actifs')
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const [action, setAction] = useState<StockAction | null>(null)

  if (editing === 'new') {
    return <ItemDialog {...{ settings, items, refresh }} item={null} onClose={() => setEditing(null)} />
  }

  const low = items.filter(isLow)
  const archived = items.filter((i) => !i.active)
  const filter = chosen === 'archives' && !archived.length ? 'actifs' : chosen
  const shown = filter === 'bas' ? low : filter === 'archives' ? archived : items.filter((i) => i.active)
  const filters = { actifs: 'Tous', bas: `À racheter (${low.length})`, ...(archived.length && { archives: 'Archivés' }) }

  return (
    <main className="page">
      <div className="head">
        <h1>Articles et stock</h1>
        <div className="actions">
          <button onClick={() => setAction('reception')}>
            <TruckIcon aria-hidden /> Réception
          </button>
          <button onClick={() => setAction('perte')}>
            <TrashIcon aria-hidden /> Perte
          </button>
          <button onClick={() => setAction('inventaire')}>
            <ClipboardTextIcon aria-hidden /> Inventaire
          </button>
          <button className="primary" onClick={() => setEditing('new')}>
            <PlusIcon weight="bold" aria-hidden /> Nouvel article
          </button>
        </div>
      </div>
      <div className="categories" role="group" aria-label="Filtrer">
        {Object.entries(filters).map(([key, name]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key as typeof filter)}>
            {name}
          </button>
        ))}
      </div>
      {shown.length ? (
        <div className="scroll">
          <table className="list">
            <thead>
              <tr>
                <th>Article</th>
                <th>Catégorie</th>
                <th className="num">Prix</th>
                <th className="num">En stock</th>
                <th className="num">Alerte à</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const left = available(i, items)
                return (
                  <tr key={i.id}>
                    <td>
                      <button className="link" onClick={() => setEditing(i)}>
                        <Thumb item={i} />
                        {i.name}
                      </button>
                    </td>
                    <td>{i.category}</td>
                    <td className="num" data-label={i.sellable ? 'Prix' : undefined}>{i.sellable ? money(i.price, settings.currency) : 'Non vendu'}</td>
                    <td className="num key" data-label={left === null ? undefined : 'Reste'}>
                      {isLow(i) && <span className="low">{i.stock <= 0 ? 'Épuisé' : 'Bas'}</span>}{' '}
                      {i.recipe.length ? `${qtyUnit(left!, 'pièce')} portions` : left === null ? 'Non suivi' : qtyUnit(left, i.unit)}
                    </td>
                    <td className="num" data-label="Alerte à">{i.tracked ? qtyUnit(i.alertAt, i.unit) : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">
          {filter === 'bas' ? "Rien à racheter : tout est au-dessus du seuil d'alerte." : 'Ajoutez votre premier article.'}
        </p>
      )}
      {editing && (
        <ItemDialog {...{ settings, items, refresh }} item={editing} onClose={() => setEditing(null)} />
      )}
      {action && <StockDialog {...{ action, items, refresh }} onClose={() => setAction(null)} />}
    </main>
  )
}
