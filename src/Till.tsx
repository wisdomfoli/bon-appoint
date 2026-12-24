import { useRef, useState } from 'react'
import { lineTotal } from '../shared/money.ts'
import type { Item, OpenOrder, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { EMPTY_CART, type Cart } from './App.tsx'
import { available, money, parse, qty, qtyUnit, WORDS } from './format.ts'
import { PayDialog } from './PayDialog.tsx'

type Props = {
  settings: Settings
  items: Item[]
  orders: OpenOrder[]
  cart: Cart
  setCart: (cart: Cart) => void
  refresh: () => Promise<void>
}

export function Till({ settings, items, orders, cart, setCart, refresh }: Props) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [paying, setPaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  const words = WORDS[settings.type]
  const byId = new Map(items.map((i) => [i.id, i]))
  const sellable = items.filter((i) => i.active && i.sellable)
  const categories = [...new Set(sellable.map((i) => i.category))]
  const term = search.trim().toLocaleLowerCase('fr')
  const shown = sellable.filter(
    (i) => (!category || i.category === category) && (!term || i.barcode === search.trim() || i.name.toLocaleLowerCase('fr').includes(term)),
  )
  const sum = (lines: Cart['lines']) => lines.reduce((t, l) => t + lineTotal(byId.get(l.itemId)?.price ?? 0, l.qty), 0)
  const total = sum(cart.lines)
  const fmt = (amount: number) => money(amount, settings.currency)

  function setQty(itemId: number, value: number) {
    const exists = cart.lines.some((l) => l.itemId === itemId)
    const lines = exists
      ? cart.lines.map((l) => (l.itemId === itemId ? { itemId, qty: value } : l)).filter((l) => l.qty > 0)
      : [...cart.lines, { itemId, qty: value }]
    setCart({ ...cart, lines, dirty: true })
  }
  const add = (item: Item) => {
    setError('')
    setQty(item.id, (cart.lines.find((l) => l.itemId === item.id)?.qty ?? 0) + 1000)
  }

  function scan() {
    const item = sellable.find((i) => i.barcode && i.barcode === search.trim()) ?? (shown.length === 1 ? shown[0] : null)
    if (!term) return
    if (!item) return setError(shown.length ? 'Plusieurs articles correspondent. Touchez le bon.' : `Aucun article pour « ${search} ».`)
    add(item)
    setSearch('')
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  const save = () => api('POST', '/orders', { id: cart.orderId, label: cart.label, lines: cart.lines })

  const hold = () =>
    run(async () => {
      await save()
      setCart(EMPTY_CART)
      await refresh()
    })

  /** Passe à une autre commande sans perdre celle en cours. */
  const switchTo = (next: Cart) =>
    run(async () => {
      if (cart.dirty && cart.lines.length) {
        if (cart.orderId) await save()
        else if (!confirm("La commande en cours n'est pas enregistrée. L'abandonner ?")) return
      }
      setCart(next)
      await refresh()
    })

  const drop = () => {
    if (!confirm(`Supprimer la commande « ${cart.label} » sans l'encaisser ?`)) return
    void run(async () => {
      await api('DELETE', `/orders/${cart.orderId}`)
      setCart(EMPTY_CART)
      await refresh()
    })
  }

  return (
    <main className="till">
      <section aria-label="Articles">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault()
            scan()
          }}
        >
          <input
            ref={searchRef}
            type="search"
            autoFocus
            aria-label="Chercher un article ou scanner un code-barres"
            placeholder={settings.type === 'restaurant' ? 'Chercher un plat' : 'Chercher ou scanner un article'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </form>
        {orders.length > 0 && (
          <div className="orders">
            <h2>{words.open}</h2>
            {orders.map((o) => (
              <button
                key={o.id}
                aria-pressed={cart.orderId === o.id}
                disabled={busy}
                onClick={() => cart.orderId !== o.id && switchTo({ orderId: o.id, label: o.label, lines: o.lines, dirty: false })}
              >
                {o.label} <b>{fmt(sum(o.lines))}</b>
              </button>
            ))}
          </div>
        )}
        <div className="categories" role="group" aria-label="Catégories">
          {['', ...categories].map((c) => (
            <button
              key={c}
              data-hue={c ? categories.indexOf(c) % 5 : undefined}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c || 'Tout'}
            </button>
          ))}
        </div>
        <div className="keys">
          {shown.map((item) => {
            const left = available(item, items)
            return (
              <button key={item.id} data-hue={categories.indexOf(item.category) % 5} onClick={() => add(item)}>
                <span>{item.name}</span>
                <b>
                  {fmt(item.price)}
                  {item.unit !== 'pièce' && ` / ${item.unit}`}
                </b>
                {left !== null && (
                  <small className={left <= 0 ? 'out' : ''}>{left <= 0 ? 'Épuisé' : `Reste ${qtyUnit(left, item.unit)}`}</small>
                )}
              </button>
            )
          })}
        </div>
        {!shown.length && (
          <p className="empty">
            {sellable.length
              ? 'Aucun article ne correspond à cette recherche.'
              : 'Aucun article en vente. Ajoutez le premier dans « Articles et stock ».'}
          </p>
        )}
      </section>

      <aside className="ticket" id="ticket" aria-label="Commande en cours">
        <label>
          {words.label}
          <input value={cart.label} maxLength={60} onChange={(e) => setCart({ ...cart, label: e.target.value, dirty: true })} />
        </label>
        {cart.lines.length ? (
          <ul>
            {cart.lines.map((l) => {
              const item = byId.get(l.itemId)
              const name = item?.name ?? 'Article supprimé'
              return (
                <li key={l.itemId}>
                  <span>{name}</span>
                  <b>{fmt(lineTotal(item?.price ?? 0, l.qty))}</b>
                  <div>
                    <button aria-label={`Enlever un ${name}`} onClick={() => setQty(l.itemId, l.qty - 1000)}>
                      −
                    </button>
                    <input
                      key={l.qty}
                      aria-label={`Quantité de ${name}`}
                      inputMode="decimal"
                      defaultValue={qty(l.qty)}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      onBlur={(e) => {
                        const value = parse(e.currentTarget.value, 1000)
                        if (value === null) e.currentTarget.value = qty(l.qty)
                        else if (value !== l.qty) setQty(l.itemId, value)
                      }}
                    />
                    <button aria-label={`Ajouter un ${name}`} onClick={() => setQty(l.itemId, l.qty + 1000)}>
                      +
                    </button>
                    {item && item.unit !== 'pièce' && <small>{item.unit}</small>}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="empty">Touchez un article pour commencer la commande.</p>
        )}
        {cart.orderId ? (
          <div className="pair">
            <button className="quiet" disabled={busy} onClick={() => switchTo(EMPTY_CART)}>
              Nouvelle commande
            </button>
            <button className="quiet danger" disabled={busy} onClick={drop}>
              Supprimer
            </button>
          </div>
        ) : (
          cart.lines.length > 0 && (
            <div className="pair">
              <small>{!cart.label.trim() && `Pour encaisser plus tard, remplissez « ${words.label} ».`}</small>
              <button className="quiet" onClick={() => setCart(EMPTY_CART)}>
                Vider le ticket
              </button>
            </div>
          )
        )}
        <p className="error" role="alert">
          {error}
        </p>
        <p className="display">
          Total <b>{fmt(total)}</b>
        </p>
        <button className="primary" disabled={!cart.lines.length || busy} onClick={() => setPaying(true)}>
          Encaisser
        </button>
        <button disabled={!cart.lines.length || !cart.label.trim() || busy} onClick={hold}>
          {words.hold}
        </button>
      </aside>

      {cart.lines.length > 0 && (
        <a className="to-ticket" href="#ticket">
          Voir le ticket <b>{fmt(total)}</b>
        </a>
      )}
      {paying && (
        <PayDialog
          {...{ settings, cart, total }}
          onPaid={async () => {
            setCart(EMPTY_CART)
            await refresh()
          }}
          onClose={() => {
            setPaying(false)
            // Prêt pour la douchette, une fois que la fenêtre a rendu le focus.
            setTimeout(() => searchRef.current?.focus())
          }}
        />
      )}
    </main>
  )
}
