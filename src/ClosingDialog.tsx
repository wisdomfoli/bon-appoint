import { useEffect, useState } from 'react'
import type { NextClosing, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'
import { dateTime, gap, input, money, moneyFactor, parse } from './format.ts'

type Props = { settings: Settings; isManager: boolean; onSaved: () => Promise<void>; onClose: () => void }

export function ClosingDialog({ settings, isManager, onSaved, onClose }: Props) {
  const { currency, timeZone } = settings
  const factor = moneyFactor(currency)
  const fmt = (amount: number) => money(amount, currency)
  const [next, setNext] = useState<NextClosing | null>(null)
  const [opening, setOpening] = useState('')
  const [counted, setCounted] = useState('')
  const [kept, setKept] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api<NextClosing>('GET', '/closings/next').then(
      (n) => {
        setNext(n)
        setOpening(input(n.opening, factor))
        setKept(input(n.opening, factor))
      },
      (err) => setError(message(err)),
    )
  }, [factor])

  const [start, count, left] = [opening, counted, kept].map((v) => parse(v, factor))
  const expected = next && start !== null ? start + next.cash : null
  const ready = next && start !== null && count !== null && left !== null

  async function save() {
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      const { previousId, lastSaleId } = next
      await api('POST', '/closings', { previousId, lastSaleId, opening: start, counted: count, kept: left, note })
      await onSaved()
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title="Clôturer la caisse" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {next && (
          <>
            <p>
              {next.since ? `Ventes depuis la clôture du ${dateTime(next.since, timeZone)}.` : 'Première clôture : toutes les ventes faites jusqu’ici.'}
            </p>
            {(isManager || !next.previousId) && (
              <label>
                Espèces dans la caisse au départ
                <input required inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
              </label>
            )}
            <dl className="sums">
              {!isManager && next.previousId > 0 && (
                <div>
                  <dt>Laissé à la dernière clôture</dt>
                  <dd>{fmt(next.opening)}</dd>
                </div>
              )}
              <div>
                <dt>Ventes en espèces</dt>
                <dd>{fmt(next.cash)}</dd>
              </div>
              <div>
                <dt>La caisse devrait contenir</dt>
                <dd>{expected === null ? '' : fmt(expected)}</dd>
              </div>
            </dl>
            <label>
              Espèces comptées
              <input data-focus required inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />
            </label>
            {count !== null && expected !== null && (
              <p className="display">
                {gap(count - expected)} <b>{fmt(Math.abs(count - expected))}</b>
              </p>
            )}
            <label>
              Espèces laissées pour la prochaine fois
              <input required inputMode="decimal" value={kept} onChange={(e) => setKept(e.target.value)} />
            </label>
            <label>
              Note (facultatif)
              <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <BusyButton className="primary" busy={busy} disabled={!ready}>
          Enregistrer la clôture
        </BusyButton>
      </form>
    </Dialog>
  )
}
