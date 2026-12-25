import { useState } from 'react'
import { priceOrder } from '../shared/money.ts'
import type { Currency, Discount } from '../shared/types.ts'
import { Dialog } from './Dialog.tsx'
import { input, money, moneyFactor, parse } from './format.ts'

type Props = {
  title: string
  amount: number
  currency: Currency
  current?: Discount | null
  onSave: (discount: Discount | null) => void
  onClose: () => void
}

export function DiscountDialog({ title, amount, currency, current, onSave, onClose }: Props) {
  const [kind, setKind] = useState<Discount['kind']>(current?.kind ?? 'percent')
  const factor = kind === 'percent' ? 100 : moneyFactor(currency)
  const [text, setText] = useState(current ? input(current.value, factor) : '')
  const value = parse(text, factor)
  const valid = value !== null && value > 0 && (kind === 'percent' ? value <= 10_000 : value <= amount)
  const total = priceOrder([{ price: amount, qty: 1000 }], valid ? { kind, value } : null).total

  const save = (discount: Discount | null) => {
    onSave(discount)
    onClose()
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) save({ kind, value })
        }}
      >
        <fieldset className="choices two">
          <legend>Type de remise</legend>
          {(['percent', 'amount'] as const).map((k) => (
            <label key={k}>
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
              {k === 'percent' ? 'Pourcentage' : 'Montant'}
            </label>
          ))}
        </fieldset>
        <label>
          {kind === 'percent' ? 'Remise (%)' : `Remise (${currency})`}
          <input data-focus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {text.trim() && !valid && (
          <p className="error" role="alert">
            {kind === 'percent' ? 'Entrez un nombre entre 0 et 100.' : `Entrez un montant jusqu'à ${money(amount, currency)}.`}
          </p>
        )}
        <p className="display">
          Reste à payer <b>{money(total, currency)}</b>
        </p>
        <button className="primary" disabled={!valid}>
          Appliquer la remise
        </button>
        {current && (
          <button type="button" className="quiet danger" onClick={() => save(null)}>
            Retirer la remise
          </button>
        )}
      </form>
    </Dialog>
  )
}
