import { dayIn, localZone } from '../shared/dates.ts'
import { lineTotal, priceOrder, settle } from '../shared/money.ts'
import type {
  CartLine,
  Closing,
  Customer,
  Discount,
  Drawer,
  Item,
  ItemInput,
  LineInput,
  NextClosing,
  OpenOrder,
  Payment,
  PaymentInput,
  PaymentPart,
  Repayment,
  Sale,
  SaleLine,
  Settings,
  Shortage,
  State,
  StockAction,
  StockMove,
} from '../shared/types.ts'
import { transaction, type Db } from './db.ts'
import { examples } from './examples.ts'

export class ShopError extends Error {
  status: number
  shortages?: Shortage[]
  constructor(status: number, message: string, shortages?: Shortage[]) {
    super(message)
    this.status = status
    this.shortages = shortages
  }
}

// node:sqlite renvoie des lignes non typées : le schéma STRICT garantit leur forme.
const all = <T>(db: Db, sql: string, ...args: (string | number | null)[]) => db.prepare(sql).all(...args) as T[]
const one = <T>(db: Db, sql: string, ...args: (string | number | null)[]) =>
  db.prepare(sql).get(...args) as T | undefined

const now = () => new Date().toISOString()

// --- Lecture ---

// Les réglages et factures d'une version plus ancienne n'ont ni logo ni fuseau : c'était celui de l'ordinateur.
const OLDER = { logo: '', timeZone: localZone() }

export function getSettings(db: Db): Settings | null {
  const row = one<{ json: string }>(db, 'SELECT json FROM settings')
  return row ? { ...OLDER, ...JSON.parse(row.json) } : null
}
export const zone = (db: Db) => getSettings(db)?.timeZone ?? OLDER.timeZone

// Les dates sont en temps universel : la requête prend un jour de marge, `within` garde les jours exacts du commerce.
const near = (column: string) => `${column} >= date(?, '-1 day') AND ${column} < date(?, '+2 days')`
function within(db: Db, from: string, to: string) {
  const day = dayIn(zone(db))
  return (iso: string) => day(iso) >= from && day(iso) <= to
}

export function getItems(db: Db): Item[] {
  const recipes = all<{ itemId: number; ingredientId: number; qty: number }>(db, 'SELECT * FROM recipes')
  type Flag = 'sellable' | 'tracked' | 'active' | 'sold'
  type Row = Omit<Item, Flag | 'recipe'> & Record<Flag, number>
  return all<Row>(db, 'SELECT * FROM items ORDER BY category, name').map((r) => ({
    ...r,
    sellable: !!r.sellable,
    tracked: !!r.tracked,
    active: !!r.active,
    sold: !!r.sold,
    recipe: recipes.filter((x) => x.itemId === r.id).map(({ ingredientId, qty }) => ({ ingredientId, qty })),
  }))
}

// Une remise est rangée en JSON, une colonne vide veut dire « aucune ».
const packDiscount = (d?: Discount | null) => (d ? JSON.stringify(d) : '')
const readDiscount = (text: string): Discount | null => (text ? JSON.parse(text) : null)

export function getState(db: Db): Omit<State, 'sellers' | 'me' | 'device'> {
  const lines = all<LineInput & { orderId: number; discount: string }>(db, 'SELECT * FROM order_lines ORDER BY rowid')
  type Row = Omit<OpenOrder, 'lines' | 'discount'> & { discount: string }
  const orders = all<Row>(db, 'SELECT * FROM orders ORDER BY id').map((o) => ({
    ...o,
    discount: readDiscount(o.discount),
    lines: lines
      .filter((l) => l.orderId === o.id)
      .map(({ itemId, qty, discount }) => ({ itemId, qty, discount: readDiscount(discount) })),
  }))
  return { settings: getSettings(db), items: getItems(db), orders, customers: getCustomers(db), drawers: getDrawers(db) }
}

const SALE = `SELECT s.id, s.kind, s.number, s.label, s.customer, s.received, s.total, s.paidAt, s.note,
  s.seller, s.offline, s.issuer, o.number AS refundOf,
  (SELECT group_concat(r.number, ', ') FROM sales r WHERE r.refundOf = s.id) AS refundedBy
  FROM sales s LEFT JOIN sales o ON o.id = s.refundOf`

function toSale(db: Db, row: Omit<Sale, 'issuer' | 'lines' | 'payments'> & { issuer: string }): Sale {
  const lines = all<SaleLine>(
    db,
    `SELECT id, name, unit, qty, price, tax, discount, share, total, cost,
     (SELECT coalesce(-sum(r.qty), 0) FROM sale_lines r WHERE r.lineOf = l.id) AS returned
     FROM sale_lines l WHERE saleId = ? ORDER BY id`,
    row.id,
  )
  const payments = all<PaymentPart>(db, 'SELECT method, amount FROM payments WHERE saleId = ? ORDER BY id', row.id)
  return { ...row, issuer: { ...OLDER, ...JSON.parse(row.issuer) }, lines, payments }
}

export function getSale(db: Db, id: number): Sale {
  const row = one<Parameters<typeof toSale>[1]>(db, `${SALE} WHERE s.id = ?`, id)
  if (!row) throw new ShopError(404, 'Facture introuvable.')
  return toSale(db, row)
}

/** Ventes du premier au dernier jour, compris. */
export function getSales(db: Db, from: string, to: string): Sale[] {
  const kept = within(db, from, to)
  return all<Parameters<typeof toSale>[1]>(db, `${SALE} WHERE ${near('s.paidAt')} ORDER BY s.id DESC`, from, to)
    .filter((r) => kept(r.paidAt))
    .map((r) => toSale(db, r))
}

export function todayTotal(db: Db): number {
  const today = dayIn(zone(db))(now())
  const kept = within(db, today, today)
  return all<{ paidAt: string; total: number }>(db, `SELECT paidAt, total FROM sales WHERE ${near('paidAt')}`, today, today)
    .filter((s) => kept(s.paidAt))
    .reduce((sum, s) => sum + s.total, 0)
}

export function getMoves(db: Db, itemId: number): StockMove[] {
  return all<StockMove>(
    db,
    `SELECT m.id, m.qty, m.stockAfter, m.reason, m.note, m.createdAt, s.number AS saleNumber
     FROM stock_moves m LEFT JOIN sales s ON s.id = m.saleId WHERE m.itemId = ? ORDER BY m.id DESC LIMIT 100`,
    itemId,
  )
}

// --- Réglages et articles ---

export function saveSettings(db: Db, input: Settings, withExamples: boolean): Settings {
  return transaction(db, () => {
    const settings = { ...input, logo: storePhoto(db, input.logo) }
    const previous = getSettings(db)
    const hasItems = !!one(db, 'SELECT 1 FROM items LIMIT 1')
    if (previous && hasItems && previous.currency !== settings.currency)
      throw new ShopError(409, 'La devise ne peut plus changer : des articles ont déjà un prix.')
    db.prepare('INSERT INTO settings VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json').run(
      JSON.stringify(settings),
    )
    if (withExamples && !hasItems) {
      const ids = new Map<string, number>()
      for (const { stock, uses, ...item } of examples(settings)) {
        const recipe = uses.map(([name, qty]) => ({ ingredientId: ids.get(name)!, qty }))
        ids.set(item.name, insertItem(db, { ...item, recipe }, stock))
      }
    }
    dropUnusedPhotos(db)
    return settings
  })
}

function checkItem(db: Db, id: number | null, input: ItemInput) {
  const items = getItems(db)
  if (input.active && input.barcode) {
    const twin = items.find((i) => i.active && i.id !== id && i.barcode === input.barcode)
    if (twin) throw new ShopError(409, `Ce code-barres est déjà celui de « ${twin.name} ».`)
  }
  const user = items.find((i) => i.active && i.recipe.some((r) => r.ingredientId === id))
  if (user && (!input.active || !input.tracked || input.recipe.length))
    throw new ShopError(409, `« ${input.name} » sert à préparer « ${user.name} ». Retirez-le d'abord de cette recette.`)
  if (new Set(input.recipe.map((r) => r.ingredientId)).size !== input.recipe.length)
    throw new ShopError(400, 'Un ingrédient apparaît deux fois dans la recette.')
  for (const r of input.recipe) {
    const ingredient = items.find((i) => i.id === r.ingredientId)
    if (!ingredient?.active || !ingredient.tracked || ingredient.recipe.length || ingredient.id === id)
      throw new ShopError(400, 'Un ingrédient de la recette doit être un article simple suivi en stock.')
  }
}

const COLUMNS = ['name', 'category', 'image', 'barcode', 'price', 'cost', 'tax', 'unit', 'sellable', 'tracked', 'alertAt', 'active'] as const
const columnValues = (i: ItemInput) =>
  COLUMNS.map((c) => {
    const value = i[c]
    return typeof value === 'boolean' ? Number(value) : value
  })

function writeRecipe(db: Db, id: number, input: ItemInput) {
  db.prepare('DELETE FROM recipes WHERE itemId = ?').run(id)
  for (const r of input.recipe) db.prepare('INSERT INTO recipes VALUES (?, ?, ?)').run(id, r.ingredientId, r.qty)
}

export function getPhoto(db: Db, id: number): Buffer {
  const row = one<{ data: Uint8Array }>(db, 'SELECT data FROM photos WHERE id = ?', id)
  if (!row) throw new ShopError(404, 'Photo introuvable.')
  return Buffer.from(row.data)
}

/** Range une nouvelle photo et la remplace par sa clé. */
function storePhoto(db: Db, image: string): string {
  if (!image.startsWith('data:')) return image
  const data = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64')
  const { lastInsertRowid } = db.prepare('INSERT INTO photos (data) VALUES (?)').run(data)
  return `photo-${lastInsertRowid}`
}

/** Une facture émise garde son logo, même après un changement dans les réglages. */
const dropUnusedPhotos = (db: Db) =>
  db.exec(`DELETE FROM photos WHERE 'photo-' || id NOT IN (
    SELECT image FROM items
    UNION SELECT coalesce(json ->> 'logo', '') FROM settings
    UNION SELECT coalesce(issuer ->> 'logo', '') FROM sales)`)

function insertItem(db: Db, input: ItemInput, stock: number): number {
  checkItem(db, null, input)
  const id = Number(
    db
      .prepare(`INSERT INTO items (${COLUMNS.join()}) VALUES (${COLUMNS.map(() => '?').join()})`)
      .run(...columnValues({ ...input, image: storePhoto(db, input.image) })).lastInsertRowid,
  )
  writeRecipe(db, id, input)
  if (input.tracked && stock) move(db, id, stock, 'inventaire', 'Stock de départ')
  return id
}

export const createItem = (db: Db, input: ItemInput, stock: number) =>
  transaction(db, () => insertItem(db, input, stock))

export function updateItem(db: Db, id: number, input: ItemInput) {
  transaction(db, () => {
    if (!one(db, 'SELECT 1 FROM items WHERE id = ?', id)) throw new ShopError(404, 'Article introuvable.')
    checkItem(db, id, input)
    db.prepare(`UPDATE items SET ${COLUMNS.map((c) => `${c} = ?`).join()} WHERE id = ?`).run(
      ...columnValues({ ...input, image: storePhoto(db, input.image) }), id,
    )
    writeRecipe(db, id, input)
    dropUnusedPhotos(db)
  })
}

export function deleteItem(db: Db, id: number) {
  transaction(db, () => {
    const items = getItems(db)
    const item = items.find((i) => i.id === id)
    if (!item) throw new ShopError(404, 'Article introuvable.')
    if (item.sold) throw new ShopError(409, `« ${item.name} » a déjà été vendu. Archivez-le pour garder l'historique.`)
    const user = items.find((i) => i.recipe.some((r) => r.ingredientId === id))
    if (user) throw new ShopError(409, `« ${item.name} » sert à préparer « ${user.name} ». Retirez-le d'abord de cette recette.`)
    if (one(db, 'SELECT 1 FROM order_lines WHERE itemId = ?', id))
      throw new ShopError(409, `« ${item.name} » est dans une commande ouverte. Retirez-le d'abord de cette commande.`)
    for (const sql of ['DELETE FROM recipes WHERE itemId = ?', 'DELETE FROM stock_moves WHERE itemId = ?', 'DELETE FROM items WHERE id = ?'])
      db.prepare(sql).run(id)
    dropUnusedPhotos(db)
  })
}

// --- Stock ---

function move(db: Db, itemId: number, qty: number, reason: StockMove['reason'], note = '', saleId: number | null = null, lineId: number | null = null) {
  const row = one<{ stock: number }>(db, 'UPDATE items SET stock = stock + ? WHERE id = ? RETURNING stock', qty, itemId)
  if (!row) throw new ShopError(404, 'Article introuvable.')
  db.prepare(
    'INSERT INTO stock_moves (itemId, qty, stockAfter, reason, note, saleId, lineId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(itemId, qty, row.stock, reason, note, saleId, lineId, now())
}

/** Pour un inventaire, qty est la quantité comptée ; sinon c'est la quantité reçue ou perdue. */
export function changeStock(db: Db, action: StockAction, lines: LineInput[], note: string) {
  transaction(db, () => {
    for (const { itemId, qty } of lines) {
      const item = one<{ stock: number; tracked: number }>(db, 'SELECT stock, tracked FROM items WHERE id = ?', itemId)
      if (!item?.tracked) throw new ShopError(400, "Cet article n'est pas suivi en stock.")
      const delta = action === 'inventaire' ? qty - item.stock : action === 'perte' ? -qty : qty
      if (delta) move(db, itemId, delta, action, note)
    }
  })
}

// --- Commandes et ventes ---

function soldItems(db: Db, lines: CartLine[]) {
  const items = new Map(getItems(db).map((i) => [i.id, i]))
  return lines.map(({ itemId, qty, discount }) => {
    const item = items.get(itemId)
    if (!item?.active || !item.sellable)
      throw new ShopError(409, `${item ? `« ${item.name} »` : 'Un article'} n'est plus en vente. Retirez-le de la commande.`)
    return { item, qty, discount }
  })
}

export function saveOrder(db: Db, order: Omit<OpenOrder, 'id' | 'createdAt'> & { id?: number }): number {
  return transaction(db, () => {
    soldItems(db, order.lines)
    let id = order.id
    const discount = packDiscount(order.discount)
    if (id) {
      const { changes } = db.prepare('UPDATE orders SET label = ?, discount = ? WHERE id = ?').run(order.label, discount, id)
      if (!changes) throw new ShopError(409, 'Cette commande a déjà été encaissée ou supprimée.')
      db.prepare('DELETE FROM order_lines WHERE orderId = ?').run(id)
    } else {
      id = Number(
        db.prepare('INSERT INTO orders (label, createdAt, discount) VALUES (?, ?, ?)').run(order.label, now(), discount)
          .lastInsertRowid,
      )
    }
    for (const l of order.lines)
      db.prepare('INSERT INTO order_lines (orderId, itemId, qty, discount) VALUES (?, ?, ?, ?)').run(
        id, l.itemId, l.qty, packDiscount(l.discount),
      )
    return id
  })
}

export function deleteOrder(db: Db, id: number) {
  db.prepare('DELETE FROM orders WHERE id = ?').run(id)
}

function nextNumber(db: Db, kind: Sale['kind'], paidAt: string) {
  const prefix = `${kind === 'facture' ? 'F' : 'A'}-${dayIn(zone(db))(paidAt).slice(0, 4)}-`
  const { last } = one<{ last: number }>(
    db,
    'SELECT coalesce(max(CAST(substr(number, ?) AS INTEGER)), 0) AS last FROM sales WHERE number LIKE ?',
    prefix.length + 1,
    `${prefix}%`,
  )!
  return prefix + String(last + 1).padStart(4, '0')
}

type NewLine = Omit<SaleLine, 'id' | 'returned'> & { lineOf?: number }
type NewSale = Omit<Sale, 'id' | 'number' | 'refundOf' | 'refundedBy' | 'lines'> & {
  requestId: string
  refundOf: number | null
  lines: NewLine[]
  customerId: number | null
  drawerId: number | null
}

/** Écrit la vente, ses lignes et ses paiements. Donne le numéro de la vente et ceux des lignes, dans l'ordre. */
function insertSale(db: Db, s: NewSale): { id: number; lineIds: number[] } {
  const id = Number(
    db
      .prepare(
        `INSERT INTO sales (requestId, kind, number, label, customer, received, total, paidAt, note, issuer, refundOf, seller, offline)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        s.requestId, s.kind, nextNumber(db, s.kind, s.paidAt), s.label, s.customer, s.received, s.total, s.paidAt, s.note,
        JSON.stringify(s.issuer), s.refundOf, s.seller, s.offline,
      ).lastInsertRowid,
  )
  const lineIds = s.lines.map((l) =>
    Number(
      db
        .prepare(
          `INSERT INTO sale_lines (saleId, name, unit, qty, price, tax, discount, share, total, cost, lineOf)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, l.name, l.unit, l.qty, l.price, l.tax, l.discount, l.share, l.total, l.cost, l.lineOf ?? null).lastInsertRowid,
    ),
  )
  for (const p of s.payments) insertPayment(db, { ...p, saleId: id, customerId: s.customerId, drawerId: s.drawerId, paidAt: s.paidAt, seller: s.seller })
  return { id, lineIds }
}

type NewPayment = PaymentPart & {
  saleId?: number
  customerId: number | null
  drawerId: number | null
  paidAt: string
  seller: string
  requestId?: string
}
function insertPayment(db: Db, p: NewPayment) {
  db.prepare('INSERT INTO payments (saleId, customerId, drawerId, method, amount, paidAt, seller, requestId) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    // Le client ne compte que pour un crédit ou son remboursement, le tiroir que pour des espèces.
    p.saleId ?? null, p.method === 'credit' || !p.saleId ? p.customerId : null, p.method === 'especes' ? p.drawerId : null,
    p.method, p.amount, p.paidAt, p.seller, p.requestId ?? null,
  )
}

/** Une ligne vendue sans connexion garde le nom et le prix annoncés au client, même si l'article a changé depuis. */
type SoldLine = CartLine & { sold?: Pick<SaleLine, 'name' | 'unit' | 'price' | 'tax'> }
export type PayInput = {
  requestId: string
  orderId?: number
  label: string
  customer: string
  payments: PaymentInput[]
  drawerId?: number
  lines: SoldLine[]
  discount?: Discount | null
  allowShortage: boolean
  /** Vente faite sans connexion et envoyée après coup. */
  offline?: { ref: string; paidAt: string; seller: string }
}

/** L'heure d'une vente hors connexion vient de l'appareil : une horloge fausse ne doit pas changer l'année de la facture. */
const trustedDate = (iso: string) => {
  const age = Date.now() - Date.parse(iso)
  return age > 0 && age < 60 * 86_400_000 ? new Date(iso).toISOString() : now()
}

function offlineItems(db: Db, lines: SoldLine[]) {
  const items = new Map(getItems(db).map((i) => [i.id, i]))
  return lines.map(({ itemId, qty, discount, sold }) => {
    if (!sold) throw new ShopError(400, 'Vente hors connexion incomplète.')
    const item = items.get(itemId)
    // Un numéro libéré par une suppression peut être celui d'un autre article.
    return { ...sold, item: item?.name === sold.name ? item : undefined, qty, discount }
  })
}

/** Le nom, l'heure et les prix d'une vente hors connexion viennent de l'appareil. Ce qui diffère d'ici est gardé pour le gérant. */
function toCheck(offline: { seller: string; paidAt: string }, seller: string, sold: ReturnType<typeof offlineItems>) {
  const changed = sold.filter(({ item, price, tax }) => item?.price !== price || item.tax !== tax).map((l) => l.name)
  const hours = (Date.now() - Date.parse(offline.paidAt)) / 3_600_000
  return [
    // Cinq minutes d'avance : une horloge à peu près juste.
    (hours < -1 / 12 || hours >= 60 * 24) && "Heure de l'appareil fausse, remplacée par celle de l'envoi.",
    hours > 16 && hours < 60 * 24 && `Envoyée ${Math.round(hours)} heures après l'heure donnée par l'appareil.`,
    offline.seller !== seller && `Vente au nom de ${offline.seller || 'personne'}, envoyée ${seller ? `par ${seller}` : 'sans code vendeur'}.`,
    changed.length > 0 && `Prix différent du stock : ${changed.join(', ')}.`,
  ].filter(Boolean).join(' ')
}

/** Ce que chaque ligne retire du stock : l'article lui-même, ou les ingrédients de sa recette. */
function usedBy(item: Item | undefined, qty: number): LineInput[] {
  if (item?.recipe.length) return item.recipe.map((r) => ({ itemId: r.ingredientId, qty: Math.round((r.qty * qty) / 1000) }))
  return item?.tracked ? [{ itemId: item.id, qty }] : []
}

/** Coût d'achat d'une ligne. Vide si un seul prix d'achat manque. */
function costOf(item: Item | undefined, qty: number, items: Item[]): number | null {
  if (!item) return null
  if (!item.recipe.length) return item.cost === null ? null : lineTotal(item.cost, qty)
  let total = 0
  for (const used of usedBy(item, qty)) {
    const cost = items.find((i) => i.id === used.itemId)?.cost ?? null
    if (cost === null) return null
    total += lineTotal(cost, used.qty)
  }
  return total
}

/** Facture, sortie de stock et fermeture de la commande : tout passe, ou rien. */
export function pay(db: Db, input: PayInput, seller = ''): Sale {
  const id = transaction(db, () => {
    const done = one<{ id: number }>(db, 'SELECT id FROM sales WHERE requestId = ?', input.requestId)
    if (done) return done.id

    const issuer = getSettings(db)
    if (!issuer) throw new ShopError(409, 'Configurez votre commerce avant de vendre.')
    const { offline } = input
    const sold = offline
      ? offlineItems(db, input.lines)
      : soldItems(db, input.lines).map(({ item, qty, discount }) => ({ ...item, item, qty, discount }))
    const priced = priceOrder(sold, input.discount)
    const { total } = priced
    const { payments, change, error } = settle(total, input.payments)
    if (error) throw new ShopError(400, error)
    const onCredit = payments.some((p) => p.method === 'credit')
    if (onCredit && !input.customer) throw new ShopError(400, 'Donnez le nom du client pour lui faire crédit.')

    const items = getItems(db)
    const uses = sold.map((l) => usedBy(l.item, l.qty))
    const needed = new Map<number, number>()
    for (const { itemId, qty } of uses.flat()) needed.set(itemId, (needed.get(itemId) ?? 0) + qty)
    const shortages = items
      .filter((i) => (needed.get(i.id) ?? 0) > i.stock)
      .map((i) => ({ name: i.name, unit: i.unit, stock: i.stock, needed: needed.get(i.id)! }))
    // Hors connexion, la marchandise est déjà partie.
    if (shortages.length && !input.allowShortage && !offline) throw new ShopError(409, 'Stock insuffisant.', shortages)

    if (input.orderId && !db.prepare('DELETE FROM orders WHERE id = ?').run(input.orderId).changes && !offline)
      throw new ShopError(409, 'Cette commande a déjà été encaissée ou supprimée.')

    const { id, lineIds } = insertSale(db, {
      requestId: input.requestId, kind: 'facture', label: input.label, customer: input.customer, payments, received: total + change, total,
      note: offline ? toCheck(offline, seller, sold) : '', seller: offline?.seller ?? seller, issuer, refundOf: null, offline: offline?.ref ?? '',
      paidAt: offline ? trustedDate(offline.paidAt) : now(),
      customerId: onCredit ? customerNamed(db, input.customer) : null,
      drawerId: payments.some((p) => p.method === 'especes') ? cashDrawer(db, input.drawerId, !!offline) : null,
      lines: sold.map((l, i) => ({
        name: l.name, unit: l.unit, qty: l.qty, price: l.price, tax: l.tax, ...priced.lines[i], cost: costOf(l.item, l.qty, items),
      })),
    })
    for (const itemId of new Set([...sold.flatMap((l) => l.item?.id ?? []), ...needed.keys()]))
      db.prepare('UPDATE items SET sold = 1 WHERE id = ?').run(itemId)
    uses.forEach((used, i) => {
      for (const { itemId, qty } of used) if (qty) move(db, itemId, -qty, 'vente', '', id, lineIds[i])
    })
    return id
  })
  return getSale(db, id)
}

export type RefundInput = {
  requestId: string
  note: string
  restock: boolean
  /** Articles rendus. Absent : tout ce qui reste de la facture. */
  lines?: { lineId: number; qty: number }[]
  drawerId?: number
}

/** Une facture émise ne s'efface pas : l'annulation ou le retour crée un avoir numéroté. */
export function refund(db: Db, saleId: number, input: RefundInput, seller = ''): Sale {
  const id = transaction(db, () => {
    const done = one<{ id: number }>(db, 'SELECT id FROM sales WHERE requestId = ?', input.requestId)
    if (done) return done.id
    const sale = getSale(db, saleId)
    if (sale.kind === 'avoir') throw new ShopError(409, 'Un avoir ne peut pas être annulé.')
    const back = sale.lines.flatMap((l) => {
      const qty = input.lines ? (input.lines.find((x) => x.lineId === l.id)?.qty ?? 0) : l.qty - l.returned
      if (qty > l.qty - l.returned) throw new ShopError(409, `« ${l.name} » : il ne reste pas autant d'articles à rendre sur cette facture.`)
      // Arrondi sur le cumul : plusieurs retours partiels redonnent exactement le montant payé.
      const upTo = (value: number, returned: number) => Math.round((value * returned) / l.qty)
      const part = (value: number) => upTo(value, l.returned + qty) - upTo(value, l.returned)
      return qty ? [{ line: l, qty, part }] : []
    })
    if (!back.length) throw new ShopError(409, sale.refundedBy ? `Cette facture est déjà annulée par l'avoir ${sale.refundedBy}.` : 'Choisissez au moins un article à rendre.')
    const total = back.reduce((sum, { line, part }) => sum + part(line.total), 0)
    const { payments, customerId } = giveBack(db, saleId, total)

    const { id, lineIds } = insertSale(db, {
      ...sale, requestId: input.requestId, kind: 'avoir', payments, received: -total, total: -total, note: input.note, seller, paidAt: now(),
      offline: '', refundOf: saleId, customerId,
      drawerId: payments.some((p) => p.method === 'especes') ? cashDrawer(db, input.drawerId) : null,
      lines: back.map(({ line: l, qty, part }) => ({
        ...l, qty: -qty, discount: -part(l.discount), share: -part(l.share), total: -part(l.total), lineOf: l.id,
        // Un article rendu mais jeté reste un achat perdu.
        cost: l.cost === null ? null : input.restock ? -part(l.cost) : 0,
      })),
    })
    if (input.restock) restock(db, saleId, back.map((b, i) => ({ ...b, lineId: lineIds[i] })), !input.lines && !sale.refundedBy, input.note, id)
    return id
  })
  return getSale(db, id)
}

/** Un retour réduit d'abord ce que le client doit encore, puis suit les moyens de paiement de la vente. */
function giveBack(db: Db, saleId: number, total: number) {
  const paid = all<PaymentPart & { customerId: number | null }>(
    db,
    `SELECT method, sum(amount) AS amount, max(customerId) AS customerId FROM payments
     WHERE saleId = ? OR saleId IN (SELECT id FROM sales WHERE refundOf = ?) GROUP BY method`,
    saleId,
    saleId,
  )
  const customerId = paid.find((p) => p.method === 'credit')?.customerId ?? null
  const owed = customerId ? getCustomers(db).find((c) => c.id === customerId)!.owed : 0
  let left = total
  const payments: PaymentPart[] = []
  const give = (method: Payment, most: number) => {
    const amount = Math.min(left, Math.max(0, most))
    if (amount) payments.push({ method, amount: -amount })
    left -= amount
  }
  const amountOf = (method: Payment) => paid.find((p) => p.method === method)?.amount ?? 0
  give('credit', Math.min(amountOf('credit'), owed))
  const cash = Math.min(left, Math.max(0, amountOf('especes')))
  left -= cash
  for (const p of paid) if (p.method !== 'credit' && p.method !== 'especes') give(p.method, p.amount)
  // Un crédit déjà remboursé se rend en espèces.
  left += cash
  give('especes', left)
  return { payments, customerId }
}

type Back = { line: SaleLine; qty: number; lineId: number }
function restock(db: Db, saleId: number, back: Back[], everything: boolean, note: string, creditId: number) {
  const moves = all<LineInput & { lineId: number | null }>(db, "SELECT itemId, qty, lineId FROM stock_moves WHERE saleId = ? AND reason = 'vente'", saleId)
  if (everything) return moves.forEach((m) => move(db, m.itemId, -m.qty, 'retour', note, creditId))
  for (const { line, qty, lineId } of back) {
    const used = moves.filter((m) => m.lineId === line.id)
    if (!used.length && moves.some((m) => m.lineId === null))
      throw new ShopError(409, `Cette vente est trop ancienne pour remettre « ${line.name} » en stock tout seul. Décochez la remise en stock, puis corrigez par un inventaire.`)
    const upTo = (value: number, returned: number) => Math.round((value * returned) / line.qty)
    for (const m of used) {
      const amount = upTo(-m.qty, line.returned + qty) - upTo(-m.qty, line.returned)
      if (amount) move(db, m.itemId, amount, 'retour', note, creditId, lineId)
    }
  }
}

// --- Crédit des clients ---

export function getCustomers(db: Db): Customer[] {
  return all<Customer>(
    db,
    `SELECT c.id, c.name, coalesce(sum(CASE WHEN p.saleId IS NULL THEN -p.amount ELSE p.amount END), 0) AS owed
     FROM customers c LEFT JOIN payments p ON p.customerId = c.id GROUP BY c.id ORDER BY c.name`,
  )
}

/** Un client se reconnaît à son nom, sans tenir compte des majuscules. */
function customerNamed(db: Db, name: string): number {
  const same = getCustomers(db).find((c) => c.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))
  return same?.id ?? Number(db.prepare('INSERT INTO customers (name) VALUES (?)').run(name).lastInsertRowid)
}

export type RepayInput = PaymentPart & { requestId: string; drawerId?: number }

export function repay(db: Db, customerId: number, input: RepayInput, seller = '') {
  transaction(db, () => {
    if (one(db, 'SELECT 1 FROM payments WHERE requestId = ?', input.requestId)) return
    const customer = getCustomers(db).find((c) => c.id === customerId)
    if (!customer) throw new ShopError(404, 'Client introuvable.')
    if (input.amount > customer.owed) throw new ShopError(400, `${customer.name} doit moins que ce montant.`)
    insertPayment(db, {
      ...input, customerId, paidAt: now(), seller, drawerId: input.method === 'especes' ? cashDrawer(db, input.drawerId) : null,
    })
  })
}

export function getRepayments(db: Db, from: string, to: string): Repayment[] {
  const kept = within(db, from, to)
  return all<Repayment>(
    db,
    `SELECT p.id, p.method, p.amount, p.paidAt, p.seller, c.name AS customer FROM payments p JOIN customers c ON c.id = p.customerId
     WHERE p.saleId IS NULL AND ${near('p.paidAt')} ORDER BY p.id DESC`,
    from,
    to,
  ).filter((p) => kept(p.paidAt))
}

// --- Tiroirs-caisses ---

export const getDrawers = (db: Db) => all<Drawer>(db, 'SELECT id, name FROM drawers WHERE active = 1 ORDER BY id')

/** Le tiroir qui reçoit ou rend les espèces. Avec un seul tiroir, inutile de le préciser. */
function cashDrawer(db: Db, wanted: number | undefined, offline = false): number {
  const drawers = getDrawers(db)
  const known = drawers.find((d) => d.id === wanted)
  // Un tiroir retiré pendant la coupure : l'argent doit quand même apparaître dans une clôture.
  if (!known && drawers.length > 1 && !offline) throw new ShopError(400, 'Choisissez le tiroir-caisse.')
  return (known ?? drawers[0]).id
}

function checkDrawer(db: Db, id: number | null, name: string) {
  if (getDrawers(db).some((d) => d.id !== id && d.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr')))
    throw new ShopError(409, `« ${name} » existe déjà.`)
}

export function addDrawer(db: Db, name: string) {
  checkDrawer(db, null, name)
  db.prepare('INSERT INTO drawers (name) VALUES (?)').run(name)
}

export function renameDrawer(db: Db, id: number, name: string) {
  checkDrawer(db, id, name)
  if (!db.prepare('UPDATE drawers SET name = ? WHERE id = ? AND active = 1').run(name, id).changes) throw new ShopError(404, 'Tiroir introuvable.')
}

export function removeDrawer(db: Db, id: number) {
  transaction(db, () => {
    if (getDrawers(db).length < 2) throw new ShopError(409, 'Il faut garder au moins un tiroir.')
    const { opening, cash } = nextClosing(db, id)
    if (opening + cash) throw new ShopError(409, "Ce tiroir contient encore de l'argent. Clôturez-le d'abord, sans rien y laisser.")
    db.prepare('UPDATE drawers SET active = 0 WHERE id = ?').run(id)
  })
}

// --- Clôture de caisse ---

/** Espèces attendues dans ce tiroir depuis sa dernière clôture. Un remboursement au client compte en moins. */
export function nextClosing(db: Db, drawerId: number): NextClosing {
  if (!getDrawers(db).some((d) => d.id === drawerId)) throw new ShopError(404, 'Tiroir introuvable.')
  const previous = one<{ id: number; closedAt: string; lastPaymentId: number; kept: number }>(
    db,
    'SELECT id, closedAt, lastPaymentId, kept FROM closings WHERE drawerId = ? ORDER BY id DESC LIMIT 1',
    drawerId,
  )
  const last = previous?.lastPaymentId ?? 0
  const { lastPaymentId, cash } = one<{ lastPaymentId: number; cash: number }>(
    db,
    'SELECT coalesce(max(id), ?) AS lastPaymentId, coalesce(sum(amount), 0) AS cash FROM payments WHERE drawerId = ? AND id > ?',
    last,
    drawerId,
    last,
  )!
  return { previousId: previous?.id ?? 0, since: previous?.closedAt ?? null, lastPaymentId, opening: previous?.kept ?? 0, cash }
}

export type ClosingInput = Pick<Closing, 'opening' | 'counted' | 'kept' | 'note'> & Pick<NextClosing, 'previousId' | 'lastPaymentId'> & { drawerId: number }

export function closeTill(db: Db, input: ClosingInput, seller: string, isManager: boolean) {
  transaction(db, () => {
    const next = nextClosing(db, input.drawerId)
    // Une vente ou une clôture faite entre-temps fausserait l'écart affiché.
    if (next.previousId !== input.previousId || next.lastPaymentId !== input.lastPaymentId)
      throw new ShopError(409, 'La caisse a changé pendant le comptage. Fermez cette fenêtre et recommencez.')
    // Baisser le départ cacherait un manque.
    if (!isManager && next.previousId && input.opening !== next.opening)
      throw new ShopError(403, 'Seul le gérant peut changer les espèces de départ.')
    if (input.kept > input.counted) throw new ShopError(400, 'Vous ne pouvez pas laisser plus que ce que vous avez compté.')
    db.prepare(
      'INSERT INTO closings (closedAt, lastPaymentId, opening, cash, counted, kept, note, seller, drawerId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(now(), next.lastPaymentId, input.opening, next.cash, input.counted, input.kept, input.note, seller, input.drawerId)
  })
}

export function getClosings(db: Db, from: string, to: string): Closing[] {
  const kept = within(db, from, to)
  return all<Closing>(
    db,
    `SELECT c.id, closedAt, opening, cash, counted, kept, note, seller, d.name AS drawer FROM closings c JOIN drawers d ON d.id = c.drawerId
     WHERE ${near('closedAt')} ORDER BY c.id DESC`,
    from,
    to,
  ).filter((c) => kept(c.closedAt))
}
