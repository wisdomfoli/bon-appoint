import { useState } from 'react'
import type { Item, LineInput, StockAction } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'
import { parse, qtyUnit } from './format.ts'

const TEXT: Record<StockAction, { title: string; help: string; submit: string }> = {
  reception: { title: 'Réception', help: 'Notez ce qui vient d’arriver. Laissez vide le reste.', submit: 'Ajouter au stock' },
  perte: { title: 'Perte', help: 'Notez ce qui est cassé, périmé ou volé.', submit: 'Retirer du stock' },
  inventaire: {
    title: 'Inventaire',
    help: 'Notez ce que vous comptez en rayon. La caisse corrige l’écart. Laissez vide ce que vous n’avez pas compté.',
    submit: 'Enregistrer le comptage',
  },
}

type Props = { action: StockAction; items: Item[]; refresh: (done?: string) => Promise<void>; onClose: () => void }

export function StockDialog({ action, items, refresh, onClose }: Props) {
  const [values, setValues] = useState<Record<number, string>>({})
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tracked = items.filter((i) => i.active && i.tracked)

  async function save() {
    const lines: LineInput[] = []
    for (const i of tracked) {
      if (!values[i.id]?.trim()) continue
      const qty = parse(values[i.id], 1000)
      if (qty === null) return setError(`La quantité de « ${i.name} » n'est pas un nombre.`)
      lines.push({ itemId: i.id, qty })
    }
    if (!lines.length) return setError('Remplissez au moins une quantité.')
    setBusy(true)
    try {
      await api('POST', '/stock', { action, lines, note })
      await refresh('Stock enregistré.')
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={TEXT[action].title} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <p>{tracked.length ? TEXT[action].help : 'Aucun article n’est suivi en stock.'}</p>
        <ul className="counts">
          {tracked.map((i) => {
            const counted = parse(values[i.id] ?? '', 1000)
            const gap = action === 'inventaire' && counted !== null ? counted - i.stock : 0
            return (
              <li key={i.id}>
                <label htmlFor={`count-${i.id}`}>
                  {i.name}
                  <small>En stock : {qtyUnit(i.stock, i.unit)}</small>
                </label>
                {gap !== 0 && (
                  <span className={gap < 0 ? 'low' : ''}>
                    {gap > 0 && '+'}
                    {qtyUnit(gap, i.unit)}
                  </span>
                )}
                <input
                  id={`count-${i.id}`}
                  inputMode="decimal"
                  value={values[i.id] ?? ''}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    // Entrée passe à la ligne suivante au lieu d'enregistrer un comptage incomplet.
                    e.preventDefault()
                    e.currentTarget.closest('li')?.nextElementSibling?.querySelector('input')?.focus()
                  }}
                  onChange={(e) => setValues({ ...values, [i.id]: e.target.value })}
                />
              </li>
            )
          })}
        </ul>
        <label>
          Note (facultatif)
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <BusyButton className="primary" busy={busy} disabled={!tracked.length}>
          {TEXT[action].submit}
        </BusyButton>
      </form>
    </Dialog>
  )
}
