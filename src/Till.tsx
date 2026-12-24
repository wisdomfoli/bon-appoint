import {
  BasketIcon, ClockIcon, MagnifyingGlassIcon, MinusIcon, PlusIcon, TrashIcon,
} from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { lineTotal } from '../shared/money.ts'
import type { Item, OpenOrder, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { EMPTY_CART, type Cart } from './App.tsx'
import { BusyButton } from './BusyButton.tsx'
import { available, money, parse, qty, qtyUnit, WORDS } from './format.ts'
import { ConfirmDialog, type Question } from './Dialog.tsx'
import { ItemDialog } from './ItemDialog.tsx'
import { PayDialog } from './PayDialog.tsx'
import { Thumb } from './Thumb.tsx'

type Props = {
  settings: Settings
  items: Item[]
  orders: OpenOrder[]
  cart: Cart
  setCart: (cart: Cart) => void
  refresh: (done?: string) => Promise<void>
}

export function Till({ settings, items, orders, cart, setCart, refresh }: Props) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [paying, setPaying] = useState(false)
  const [creating, setCreating] = useState(false)
  const [question, setQuestion] = useState<Question | null>(null)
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
      await refresh('Commande gardée.')
    })

  /** Passe à une autre commande sans perdre celle en cours. */
  const switchTo = (next: Cart, abandon = false) =>
    run(async () => {
      if (cart.dirty && cart.lines.length) {
        if (cart.orderId) await save()
        else if (!abandon)
          return setQuestion({
            title: 'Abandonner la commande en cours ?',
            text: "Elle n'est pas enregistrée : ses articles seront retirés.",
            action: 'Abandonner',
            onConfirm: () => void switchTo(next, true),
          })
      }
      setCart(next)
      await refresh()
    })

  const drop = () =>
    setQuestion({
      title: 'Supprimer cette commande ?',
      text: `« ${cart.label} » sera supprimée sans être encaissée.`,
      action: 'Supprimer',
      onConfirm: () =>
        void run(async () => {
          await api('DELETE', `/orders/${cart.orderId}`)
          setCart(EMPTY_CART)
          await refresh('Commande supprimée.')
        }),
    })
  const empty = () =>
    setQuestion({
      title: 'Vider la commande ?',
      text: 'Ses articles seront retirés.',
      action: 'Vider',
      onConfirm: () => setCart(EMPTY_CART),
    })

  return (
    <main className="till">
      <section aria-label="Articles">
        <header className="top">
          <div>
            <h1>{settings.name}</h1>
            <p>{new Date().toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              scan()
            }}
          >
            <MagnifyingGlassIcon aria-hidden />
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
        </header>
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
                <span>
                  {o.label} <b>{fmt(sum(o.lines))}</b>
                </span>
              </button>
            ))}
          </div>
        )}
        {sellable.length > 0 && (
          <div className="categories" role="group" aria-label="Catégories">
            {['', ...categories].map((c) => (
              <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>
                {c || 'Tout'}
              </button>
            ))}
          </div>
        )}
        <div className="keys" key={category}>
          {shown.map((item) => {
            const left = available(item, items)
            const inCart = cart.lines.find((l) => l.itemId === item.id)?.qty
            return (
              <button key={item.id} className={inCart ? 'chosen' : undefined} onClick={() => add(item)}>
                <Thumb item={item} />
                <span>{item.name}</span>
                <b>
                  {fmt(item.price)}
                  {item.unit !== 'pièce' && <small> / {item.unit}</small>}
                </b>
                {left !== null && (
                  <small className={left <= 0 ? 'out' : ''}>{left <= 0 ? 'Épuisé' : `Reste ${qtyUnit(left, item.unit)}`}</small>
                )}
                {inCart && <i key={inCart} aria-label={`${qty(inCart)} dans la commande`}>{qty(inCart)}</i>}
              </button>
            )
          })}
        </div>
        {sellable.length > 0 && !shown.length && <p className="empty">Aucun article ne correspond à cette recherche.</p>}
        {!sellable.length && (
          <div className="first">
            <h2>Rien à vendre pour l'instant</h2>
            <p>Ajoutez un premier article avec son nom, son prix et une photo si vous en avez une.</p>
            <button className="primary" onClick={() => setCreating(true)}>
              <PlusIcon weight="bold" aria-hidden /> Créer un article
            </button>
          </div>
        )}
      </section>

      <aside className="ticket" id="ticket" aria-label="Commande en cours">
        <header>
          <h2>Commande</h2>
          {cart.orderId ? (
            <>
              <button className="quiet" disabled={busy} onClick={() => switchTo(EMPTY_CART)}>
                <PlusIcon weight="bold" aria-hidden /> Nouvelle
              </button>
              <button className="quiet danger" disabled={busy} onClick={drop}>
                <TrashIcon aria-hidden /> Supprimer
              </button>
            </>
          ) : (
            cart.lines.length > 0 && (
              <button className="quiet danger" onClick={empty}>
                <TrashIcon aria-hidden /> Vider
              </button>
            )
          )}
        </header>
        <label>
          {words.label}
          <input
            value={cart.label}
            maxLength={60}
            placeholder="À remplir pour encaisser plus tard"
            onChange={(e) => setCart({ ...cart, label: e.target.value, dirty: true })}
          />
        </label>
        {cart.lines.length ? (
          <ul>
            {cart.lines.map((l) => {
              const item = byId.get(l.itemId)
              const name = item?.name ?? 'Article supprimé'
              return (
                <li key={l.itemId}>
                  <Thumb item={item ?? { image: '', name }} />
                  <span>{name}</span>
                  <div>
                    <button aria-label={`Enlever un ${name}`} onClick={() => setQty(l.itemId, l.qty - 1000)}>
                      <MinusIcon weight="bold" aria-hidden />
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
                      <PlusIcon weight="bold" aria-hidden />
                    </button>
                    {item && item.unit !== 'pièce' && <small>{item.unit}</small>}
                  </div>
                  <b>{fmt(lineTotal(item?.price ?? 0, l.qty))}</b>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="empty">
            <BasketIcon weight="light" aria-hidden />
            Touchez un article pour commencer la commande.
          </p>
        )}
        <p className="error" role="alert">
          {error}
        </p>
        <p className="total">
          Total <b>{fmt(total)}</b>
        </p>
        <button className="primary" disabled={!cart.lines.length || busy} onClick={() => setPaying(true)}>
          Encaisser
        </button>
        <BusyButton busy={busy} disabled={!cart.lines.length || !cart.label.trim()} onClick={hold}>
          <ClockIcon aria-hidden /> {words.hold}
        </BusyButton>
      </aside>

      {cart.lines.length > 0 && (
        <a className="to-ticket" href="#ticket">
          <BasketIcon aria-hidden /> Voir la commande <b>{fmt(total)}</b>
        </a>
      )}
      {question && <ConfirmDialog {...question} onClose={() => setQuestion(null)} />}
      {creating && <ItemDialog {...{ settings, items, refresh }} item={null} onClose={() => setCreating(false)} />}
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
