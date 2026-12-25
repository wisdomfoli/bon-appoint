import {
  CaretDownIcon,
  BasketIcon, ClockIcon, LockSimpleIcon, MagnifyingGlassIcon, MinusIcon, PercentIcon, PlusIcon, TrashIcon,
} from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { priceOrder } from '../shared/money.ts'
import type { CartLine, Customer, Discount, Drawer, Item, OpenOrder, Seller, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { EMPTY_CART, type Cart } from './App.tsx'
import { BusyButton } from './BusyButton.tsx'
import { available, discountText, money, parse, qty, qtyUnit, WORDS } from './format.ts'
import { ConfirmDialog, type Question } from './Dialog.tsx'
import { DiscountDialog } from './DiscountDialog.tsx'
import { ItemDialog } from './ItemDialog.tsx'
import { PayDialog } from './PayDialog.tsx'
import { Thumb } from './Thumb.tsx'

type Props = {
  settings: Settings
  items: Item[]
  orders: OpenOrder[]
  customers: Customer[]
  drawers: Drawer[]
  cart: Cart
  setCart: (cart: Cart) => void
  refresh: (done?: string) => Promise<void>
  me: Seller | null
  isManager: boolean
  onSwitch?: () => void
}

export function Till({ settings, items, orders, customers, drawers, cart, setCart, refresh, me, isManager, onSwitch }: Props) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [paying, setPaying] = useState(false)
  const [creating, setCreating] = useState(false)
  // Numéro de l'article dont on change la remise, ou 'total'.
  const [discounting, setDiscounting] = useState<number | 'total' | null>(null)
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
  const price = ({ lines, discount }: { lines: CartLine[]; discount?: Discount | null }) =>
    priceOrder(lines.map((l) => ({ ...l, price: byId.get(l.itemId)?.price ?? 0 })), discount)
  const priced = price(cart)
  const { total } = priced
  const fmt = (amount: number) => money(amount, settings.currency)

  function setQty(itemId: number, value: number) {
    const exists = cart.lines.some((l) => l.itemId === itemId)
    const lines = exists
      ? cart.lines.map((l) => (l.itemId === itemId ? { ...l, qty: value } : l)).filter((l) => l.qty > 0)
      : [...cart.lines, { itemId, qty: value }]
    setCart({ ...cart, lines, discount: lines.length ? cart.discount : null, dirty: true })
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
  const save = () => api('POST', '/orders', { id: cart.orderId, label: cart.label, lines: cart.lines, discount: cart.discount })

  const hold = () =>
    run(async () => {
      await save()
      setCart(EMPTY_CART)
      await refresh('Commande gardée.')
    })

  /** Passe à une autre commande sans perdre celle en cours. */
  const switchTo = (next: Cart, abandon = false) =>
    run(async () => {
      let done: string | undefined
      if (cart.dirty && cart.lines.length) {
        if (cart.orderId) {
          await save()
          done = 'Commande gardée.'
        } else if (abandon) done = 'Commande abandonnée.'
        else
          return setQuestion({
            title: 'Abandonner la commande en cours ?',
            text: "Elle n'est pas enregistrée : ses articles seront retirés.",
            action: 'Abandonner',
            onConfirm: () => void switchTo(next, true),
          })
      }
      setCart(next)
      await refresh(done)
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
      onConfirm: () => {
        setCart(EMPTY_CART)
        void refresh('Commande vidée.')
      },
    })

  return (
    <main className="till">
      <section aria-label="Articles">
        <header className="top">
          <div>
            <div className="title">
              <h1>{settings.name}</h1>
              {isManager && onSwitch && (
                <button className="round" aria-label="Changer de commerce" onClick={onSwitch}>
                  <CaretDownIcon weight="bold" aria-hidden />
                </button>
              )}
            </div>
            <p>{new Date().toLocaleDateString('fr', { timeZone: settings.timeZone, weekday: 'long', day: 'numeric', month: 'long' })}</p>
            {me && (
              <button
                className="quiet who"
                aria-label={`${me.name} : verrouiller la caisse`}
                disabled={busy}
                onClick={() => run(async () => { await api('POST', '/logout'); await refresh() })}
              >
                <LockSimpleIcon aria-hidden /> {me.name}
              </button>
            )}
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
                onClick={() => cart.orderId !== o.id && switchTo({ orderId: o.id, label: o.label, lines: o.lines, discount: o.discount, dirty: false })}
              >
                <span>
                  {o.label} <b>{fmt(price(o).total)}</b>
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
            {isManager ? (
              <>
                <p>Ajoutez un premier article avec son nom, son prix et une photo si vous en avez une.</p>
                <button className="primary" onClick={() => setCreating(true)}>
                  <PlusIcon weight="bold" aria-hidden /> Créer un article
                </button>
              </>
            ) : (
              <p>Le gérant doit d'abord ajouter des articles.</p>
            )}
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
            {cart.lines.map((l, index) => {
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
                    <button
                      className={l.discount ? 'off on' : 'off'}
                      aria-label={`Remise sur ${name}`}
                      title="Remise"
                      onClick={() => setDiscounting(l.itemId)}
                    >
                      {l.discount ? `−${discountText(l.discount, settings.currency)}` : <PercentIcon aria-hidden />}
                    </button>
                  </div>
                  <b>{fmt(priced.lines[index].total + priced.lines[index].share)}</b>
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
        {cart.lines.length > 0 && (
          <button className="quiet reduce" onClick={() => setDiscounting('total')}>
            <PercentIcon aria-hidden />
            {cart.discount ? (
              <>
                Remise {cart.discount.kind === 'percent' && discountText(cart.discount, settings.currency)}{' '}
                <b>{fmt(-priced.discount)}</b>
              </>
            ) : (
              'Remise sur le total'
            )}
          </button>
        )}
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
      {discounting && (
        <DiscountDialog
          title={discounting === 'total' ? 'Remise sur le total' : `Remise sur ${byId.get(discounting)?.name ?? 'cet article'}`}
          currency={settings.currency}
          amount={
            discounting === 'total'
              ? priced.subtotal
              : price({ lines: cart.lines.filter((l) => l.itemId === discounting).map((l) => ({ ...l, discount: null })) }).total
          }
          current={discounting === 'total' ? cart.discount : cart.lines.find((l) => l.itemId === discounting)?.discount}
          onSave={(discount) => {
            setCart(
              discounting === 'total'
                ? { ...cart, discount, dirty: true }
                : { ...cart, lines: cart.lines.map((l) => (l.itemId === discounting ? { ...l, discount } : l)), dirty: true },
            )
            void refresh(discount ? 'Remise appliquée.' : 'Remise retirée.')
          }}
          onClose={() => setDiscounting(null)}
        />
      )}
      {creating && <ItemDialog {...{ settings, items, refresh }} item={null} onClose={() => setCreating(false)} />}
      {paying && (
        <PayDialog
          {...{ settings, items, customers, drawers, cart, total }}
          seller={me?.name ?? ''}
          onPaid={async (done) => {
            setCart(EMPTY_CART)
            await refresh(done)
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
