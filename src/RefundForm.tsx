import { useState } from 'react'
import type { Drawer, Sale, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { useDrawer } from './Drawers.tsx'
import { input, parse, qtyUnit } from './format.ts'

type Props = { sale: Sale; settings: Settings; drawers: Drawer[]; onDone: (credit: Sale) => Promise<void> }

/** Annulation de la facture entière, ou retour de certains articles. Les deux créent un avoir. */
export function RefundForm({ sale, settings, drawers, onDone }: Props) {
  const [requestId] = useState(() => crypto.randomUUID())
  const left = sale.lines.filter((l) => l.returned < l.qty)
  const [some, setSome] = useState(false)
  const [back, setBack] = useState<Record<number, string>>({})
  const { drawerId, field } = useDrawer(drawers)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(form: FormData) {
    const lines = left.flatMap((l) => {
      const text = back[l.id]?.trim()
      return text ? [{ line: l, qty: parse(text, 1000) }] : []
    })
    const wrong = lines.find((l) => l.qty === null || l.qty > l.line.qty - l.line.returned)
    if (some && wrong) return setError(`« ${wrong.line.name} » : la quantité rendue doit être un nombre, au plus ${qtyUnit(wrong.line.qty - wrong.line.returned, wrong.line.unit)}.`)
    const returned = lines.filter((l) => l.qty)
    if (some && !returned.length) return setError('Indiquez la quantité rendue pour au moins un article.')
    setBusy(true)
    setError('')
    try {
      await onDone(
        await api<Sale>('POST', `/sales/${sale.id}/refund`, {
          requestId,
          note: String(form.get('note')),
          restock: form.has('restock'),
          lines: some ? returned.map((l) => ({ lineId: l.line.id, qty: l.qty })) : undefined,
          drawerId,
        }),
      )
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        void save(new FormData(e.currentTarget))
      }}
    >
      <fieldset className="choices two">
        <legend>Que rend le client ?</legend>
        <label>
          <input type="radio" name="what" checked={!some} onChange={() => setSome(false)} />
          {sale.refundedBy ? 'Tout ce qui reste' : 'Toute la facture'}
        </label>
        <label>
          <input type="radio" name="what" checked={some} onChange={() => setSome(true)} />
          Certains articles
        </label>
      </fieldset>
      {some && (
        <fieldset className="shares">
          <legend>Quantité rendue</legend>
          {left.map((l) => (
            <div key={l.id}>
              <label htmlFor={`retour-${l.id}`}>
                {l.name} <small>sur {qtyUnit(l.qty - l.returned, l.unit)}</small>
              </label>
              <button
                type="button"
                className="quiet"
                aria-label={`Tout rendre : ${l.name}`}
                onClick={() => setBack({ ...back, [l.id]: input(l.qty - l.returned, 1000) })}
              >
                Tout
              </button>
              <input
                id={`retour-${l.id}`}
                inputMode="decimal"
                placeholder="0"
                value={back[l.id] ?? ''}
                onChange={(e) => setBack({ ...back, [l.id]: e.target.value })}
              />
            </div>
          ))}
        </fieldset>
      )}
      <label>
        Raison
        <input name="note" required maxLength={200} />
      </label>
      {field}
      <label className="check">
        <input type="checkbox" name="restock" defaultChecked={settings.type !== 'restaurant'} />
        Remettre les articles en stock
      </label>
      <p>La facture reste dans l'historique. L'avoir dit ce qu'il faut rendre au client, et comment.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <BusyButton className="primary" busy={busy}>
        Créer l'avoir
      </BusyButton>
    </form>
  )
}
