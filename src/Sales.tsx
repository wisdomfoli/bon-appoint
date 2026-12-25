import { CalendarBlankIcon, CoinsIcon, FileXlsIcon, TrendUpIcon, WalletIcon } from '@phosphor-icons/react'
import flatpickr from 'flatpickr'
import 'flatpickr/dist/flatpickr.min.css'
import { French } from 'flatpickr/dist/l10n/fr.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dayIn } from '../shared/dates.ts'
import { PAYMENTS, type Closing, type Customer, type Drawer, type Repayment, type Sale, type Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { ClosingDialog } from './ClosingDialog.tsx'
import { Credits } from './Credits.tsx'
import { Dialog } from './Dialog.tsx'
import { bestSellers, download, salesCsv } from './export.ts'
import { dateTime, dayTime, gap, isoDay, money, PAYMENT_NAMES, paymentText, periodOf, PERIODS, profit, qtyUnit, time } from './format.ts'
import { Invoice, isCancelled } from './Invoice.tsx'
import { pendingSales } from './offline.ts'
import { PaymentMark } from './Payments.tsx'
import { RefundForm } from './RefundForm.tsx'

const today = (timeZone: string) => dayIn(timeZone)(new Date().toISOString())
const noon = (day: string) => new Date(`${day}T12:00`)
const longDay = (day: string) => noon(day).toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' })

type Props = {
  settings: Settings
  customers: Customer[]
  drawers: Drawer[]
  refresh: (done?: string) => Promise<void>
  isManager: boolean
}

export function Sales({ settings, customers, drawers, refresh, isManager }: Props) {
  const [day, setDay] = useState(() => today(settings.timeZone))
  const [period, setPeriod] = useState<keyof typeof PERIODS>('jour')
  const { from, to } = periodOf(period, day)
  const [closings, setClosings] = useState<Closing[]>([])
  const [repayments, setRepayments] = useState<Repayment[]>([])
  const [closing, setClosing] = useState(false)
  const [sales, setSales] = useState<Sale[] | null>(null)
  const [selected, setSelected] = useState<Sale | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  const fmt = (amount: number) => money(amount, settings.currency)

  const load = useCallback(async () => {
    try {
      const [list, closed, repaid] = await Promise.all([
        api<Sale[]>('GET', `/sales?from=${from}&to=${to}`),
        api<Closing[]>('GET', `/closings?from=${from}&to=${to}`),
        api<Repayment[]>('GET', `/repayments?from=${from}&to=${to}`),
      ])
      setSales(list)
      setClosings(closed)
      setRepayments(repaid)
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }, [from, to])
  useEffect(() => void load(), [load])

  const { timeZone } = settings
  const dayRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const picker = flatpickr(dayRef.current!, {
      locale: French,
      dateFormat: 'l j F Y',
      defaultDate: noon(today(timeZone)),
      maxDate: noon(today(timeZone)),
      monthSelectorType: 'static',
      disableMobile: true,
      // La caisse peut rester ouverte après minuit.
      onOpen: (_dates, _text, self) => self.set('maxDate', noon(today(timeZone))),
      onChange: ([date]) => date && setDay(isoDay(date)),
    })
    return () => picker.destroy()
  }, [timeZone])

  const close = () => {
    setSelected(null)
    setCancelling(false)
  }

  const best = bestSellers(sales ?? [])
  const total = (sales ?? []).reduce((sum, s) => sum + s.total, 0)
  const paidIn = (method: string) => (sales ?? []).flatMap((s) => s.payments).reduce((sum, p) => sum + (p.method === method ? p.amount : 0), 0)
  const used = PAYMENTS.map((p) => [p, paidIn(p)] as const).filter(([p, amount]) => amount || p === 'especes')
  const earned = profit(sales ?? [])
  // Sans aucun prix d'achat, un bénéfice de zéro serait faux.
  const showProfit = isManager && (sales ?? []).some((s) => s.lines.some((l) => l.cost !== null))
  return (
    <main className="page">
      <div className="head">
        <h1>Ventes</h1>
        <div className="actions">
          <button disabled={!sales?.length} onClick={() => download(`ventes-${from}${from === to ? '' : `-au-${to}`}.csv`, new Blob([salesCsv(sales!)], { type: 'text/csv;charset=utf-8' }))}>
            <FileXlsIcon aria-hidden /> Exporter pour Excel
          </button>
          <button onClick={() => setClosing(true)}>
            <CoinsIcon aria-hidden /> Clôturer la caisse
          </button>
        </div>
      </div>
      <div className="head period">
        <div className="categories" role="group" aria-label="Période">
          {Object.entries(PERIODS).map(([key, name]) => (
            <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key as typeof period)}>
              {name}
            </button>
          ))}
        </div>
        <label className="date">
          <CalendarBlankIcon aria-hidden />
          <input ref={dayRef} aria-label="Jour affiché" />
        </label>
      </div>
      {period !== 'jour' && (
        <p className="range">
          Du {longDay(from)} au {longDay(to)}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {sales?.length === 0 && <p className="empty">Aucune vente sur cette période.</p>}
      {sales && sales.length > 0 && (
        <>
          <dl className="day">
            <div>
              <WalletIcon aria-hidden />
              <dt>Total {period === 'jour' ? 'du jour' : period === 'mois' ? 'du mois' : 'de la semaine'}</dt>
              <dd>{fmt(total)}</dd>
            </div>
            {showProfit && (
              <div>
                <TrendUpIcon aria-hidden />
                <dt>Bénéfice</dt>
                <dd>{fmt(earned.amount)}</dd>
                <small>
                  hors TVA
                  {earned.unknown > 0 && `, sans ${earned.unknown} ${earned.unknown > 1 ? 'lignes' : 'ligne'} au prix d'achat inconnu`}
                </small>
              </div>
            )}
            {used.map(([p, amount]) => (
              <div key={p}>
                <PaymentMark method={p} />
                <dt>{PAYMENT_NAMES[p]}</dt>
                <dd>{fmt(amount)}</dd>
              </div>
            ))}
          </dl>
          {best.length > 0 && (
            <section className="best">
              <h2>Les plus vendus</h2>
              <ol>
                {best.map((i) => (
                  <li key={i.name}>
                    <span>{i.name}</span>
                    <small>{qtyUnit(i.qty, i.unit)}{i.unit === 'pièce' && (i.qty < 2000 ? ' vendu' : ' vendus')}</small>
                    <b>{fmt(i.total)}</b>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <div className="scroll">
            <table className="list">
              <thead>
                <tr>
                  <th>Numéro</th>
                  <th>{period === 'jour' ? 'Heure' : 'Date'}</th>
                  <th>Client ou commande</th>
                  <th>Paiement</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id} className={isCancelled(s) ? 'cancelled' : undefined}>
                    <td className="number">
                      <button className="link" onClick={() => setSelected(s)}>
                        {s.number}
                      </button>
                      {s.refundedBy && <small> {isCancelled(s) ? 'annulée' : 'retour partiel'}</small>}
                      {isManager && s.kind === 'facture' && s.note && <small> à vérifier</small>}
                    </td>
                    <td className="number">{period === 'jour' ? time(s.paidAt, timeZone) : dayTime(s.paidAt, timeZone)}</td>
                    <td>
                      {s.customer || s.label}
                      {s.seller && <small className="by"> par {s.seller}</small>}
                    </td>
                    <td>{paymentText(s.payments)}</td>
                    <td className="num key">{fmt(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Credits
        {...{ settings, customers, drawers, repayments }}
        onSaved={async () => {
          await Promise.all([load(), refresh('Remboursement enregistré.')])
        }}
      />
      {closings.length > 0 && (
        <section className="closings">
          <h2>Clôtures</h2>
          <div className="scroll">
            <table className="list">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Attendu</th>
                  <th className="num">Compté</th>
                  <th className="num">Écart</th>
                </tr>
              </thead>
              <tbody>
                {closings.map((c) => {
                  const diff = c.counted - c.opening - c.cash
                  return (
                    <tr key={c.id}>
                      <td>
                        {dateTime(c.closedAt, timeZone)} {(drawers.length > 1 || c.drawer !== drawers[0]?.name) && <small>{c.drawer}</small>} {c.seller && <small>par {c.seller}</small>}{' '}
                        {c.counted > c.kept && <small>{fmt(c.counted - c.kept)} retirés</small>} {c.note && <small>« {c.note} »</small>}
                      </td>
                      <td className="num" data-label="Attendu">{fmt(c.opening + c.cash)}</td>
                      <td className="num" data-label="Compté">{fmt(c.counted)}</td>
                      <td className="num key">
                        {diff ? <span className={diff < 0 ? 'low' : undefined}>{gap(diff)} {fmt(Math.abs(diff))}</span> : gap(0)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {closing && (
        <ClosingDialog
          {...{ settings, drawers, isManager }}
          waiting={pendingSales().length}
          onSaved={async () => {
            await Promise.all([load(), refresh('Clôture enregistrée.')])
          }}
          onClose={() => setClosing(false)}
        />
      )}
      {selected && (
        <Dialog title={`${selected.kind === 'avoir' ? 'Avoir' : 'Facture'} ${selected.number}`} onClose={close}>
          {isManager && selected.kind === 'facture' && selected.note && (
            <p className="error">À vérifier, vente faite sans connexion. {selected.note}</p>
          )}
          <Invoice key={selected.id} sale={selected}>
            {isManager && selected.kind === 'facture' && !isCancelled(selected) && !cancelling && (
              <button className="quiet danger" onClick={() => setCancelling(true)}>
                Annuler ou rendre des articles
              </button>
            )}
          </Invoice>
          {cancelling && (
            <RefundForm
              sale={selected}
              {...{ settings, drawers }}
              onDone={async (credit) => {
                setCancelling(false)
                setSelected(credit)
                await Promise.all([load(), refresh('Avoir créé.')])
              }}
            />
          )}
        </Dialog>
      )}
    </main>
  )
}
