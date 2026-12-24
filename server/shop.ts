import { lineTotal } from '../shared/money.ts'
import type {
  Item,
  ItemInput,
  LineInput,
  OpenOrder,
  Payment,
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

export function getSettings(db: Db): Settings | null {
  const row = one<{ json: string }>(db, 'SELECT json FROM settings')
  // Les réglages et factures d'une version plus ancienne n'ont pas de logo.
  return row ? { logo: '', ...JSON.parse(row.json) } : null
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

export function getState(db: Db): State {
  const lines = all<LineInput & { orderId: number }>(db, 'SELECT * FROM order_lines ORDER BY rowid')
  const orders = all<Omit<OpenOrder, 'lines'>>(db, 'SELECT * FROM orders ORDER BY id').map((o) => ({
    ...o,
    lines: lines.filter((l) => l.orderId === o.id).map(({ itemId, qty }) => ({ itemId, qty })),
  }))
  return { settings: getSettings(db), items: getItems(db), orders }
}

const SALE = `SELECT s.id, s.kind, s.number, s.label, s.customer, s.payment, s.received, s.total, s.paidAt, s.note,
  s.issuer, o.number AS refundOf, r.number AS refundedBy
  FROM sales s LEFT JOIN sales o ON o.id = s.refundOf LEFT JOIN sales r ON r.refundOf = s.id`

function toSale(db: Db, row: Omit<Sale, 'issuer' | 'lines'> & { issuer: string }): Sale {
  const lines = all<SaleLine>(
    db,
    'SELECT name, unit, qty, price, tax, total FROM sale_lines WHERE saleId = ? ORDER BY id',
    row.id,
  )
  return { ...row, issuer: { logo: '', ...JSON.parse(row.issuer) }, lines }
}

export function getSale(db: Db, id: number): Sale {
  const row = one<Parameters<typeof toSale>[1]>(db, `${SALE} WHERE s.id = ?`, id)
  if (!row) throw new ShopError(404, 'Facture introuvable.')
  return toSale(db, row)
}

export function getSales(db: Db, day: string): Sale[] {
  return all<Parameters<typeof toSale>[1]>(
    db,
    `${SALE} WHERE date(s.paidAt, 'localtime') = ? ORDER BY s.id DESC`,
    day,
  ).map((r) => toSale(db, r))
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

const COLUMNS = ['name', 'category', 'image', 'barcode', 'price', 'tax', 'unit', 'sellable', 'tracked', 'alertAt', 'active'] as const
const columnValues = (i: ItemInput) => COLUMNS.map((c) => (typeof i[c] === 'boolean' ? Number(i[c]) : i[c]))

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

function move(db: Db, itemId: number, qty: number, reason: StockMove['reason'], note = '', saleId: number | null = null) {
  const row = one<{ stock: number }>(db, 'UPDATE items SET stock = stock + ? WHERE id = ? RETURNING stock', qty, itemId)
  if (!row) throw new ShopError(404, 'Article introuvable.')
  db.prepare(
    'INSERT INTO stock_moves (itemId, qty, stockAfter, reason, note, saleId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(itemId, qty, row.stock, reason, note, saleId, now())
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

function soldItems(db: Db, lines: LineInput[]) {
  const items = new Map(getItems(db).map((i) => [i.id, i]))
  return lines.map(({ itemId, qty }) => {
    const item = items.get(itemId)
    if (!item?.active || !item.sellable)
      throw new ShopError(409, `${item ? `« ${item.name} »` : 'Un article'} n'est plus en vente. Retirez-le de la commande.`)
    return { item, qty }
  })
}

export function saveOrder(db: Db, order: { id?: number; label: string; lines: LineInput[] }): number {
  return transaction(db, () => {
    soldItems(db, order.lines)
    let id = order.id
    if (id) {
      const { changes } = db.prepare('UPDATE orders SET label = ? WHERE id = ?').run(order.label, id)
      if (!changes) throw new ShopError(409, 'Cette commande a déjà été encaissée ou supprimée.')
      db.prepare('DELETE FROM order_lines WHERE orderId = ?').run(id)
    } else {
      id = Number(db.prepare('INSERT INTO orders (label, createdAt) VALUES (?, ?)').run(order.label, now()).lastInsertRowid)
    }
    for (const l of order.lines) db.prepare('INSERT INTO order_lines VALUES (?, ?, ?)').run(id, l.itemId, l.qty)
    return id
  })
}

export function deleteOrder(db: Db, id: number) {
  db.prepare('DELETE FROM orders WHERE id = ?').run(id)
}

function nextNumber(db: Db, kind: Sale['kind']) {
  const prefix = `${kind === 'facture' ? 'F' : 'A'}-${new Date().getFullYear()}-`
  const { last } = one<{ last: number }>(
    db,
    'SELECT coalesce(max(CAST(substr(number, ?) AS INTEGER)), 0) AS last FROM sales WHERE number LIKE ?',
    prefix.length + 1,
    `${prefix}%`,
  )!
  return prefix + String(last + 1).padStart(4, '0')
}

function insertSale(
  db: Db,
  requestId: string,
  s: Omit<Sale, 'id' | 'number' | 'paidAt' | 'refundOf' | 'refundedBy'>,
  refundOf: number | null,
): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO sales (requestId, kind, number, label, customer, payment, received, total, paidAt, note, issuer, refundOf)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      requestId, s.kind, nextNumber(db, s.kind), s.label, s.customer, s.payment, s.received, s.total, now(), s.note,
      JSON.stringify(s.issuer), refundOf,
    )
  const id = Number(lastInsertRowid)
  for (const l of s.lines)
    db.prepare('INSERT INTO sale_lines (saleId, name, unit, qty, price, tax, total) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id, l.name, l.unit, l.qty, l.price, l.tax, l.total,
    )
  return id
}

export type PayInput = {
  requestId: string
  orderId?: number
  label: string
  customer: string
  payment: Payment
  received: number
  lines: LineInput[]
  allowShortage: boolean
}

/** Facture, sortie de stock et fermeture de la commande : tout passe, ou rien. */
export function pay(db: Db, input: PayInput): Sale {
  const id = transaction(db, () => {
    const done = one<{ id: number }>(db, 'SELECT id FROM sales WHERE requestId = ?', input.requestId)
    if (done) return done.id

    const issuer = getSettings(db)
    if (!issuer) throw new ShopError(409, 'Configurez votre commerce avant de vendre.')
    const sold = soldItems(db, input.lines)
    const lines = sold.map(({ item, qty }) => ({
      name: item.name, unit: item.unit, qty, price: item.price, tax: item.tax, total: lineTotal(item.price, qty),
    }))
    const total = lines.reduce((sum, l) => sum + l.total, 0)
    if (input.payment === 'especes' && input.received < total)
      throw new ShopError(400, 'Le montant reçu est inférieur au total.')

    const needed = new Map<number, number>()
    const need = (itemId: number, qty: number) => needed.set(itemId, (needed.get(itemId) ?? 0) + qty)
    for (const { item, qty } of sold) {
      if (item.recipe.length) for (const r of item.recipe) need(r.ingredientId, Math.round((r.qty * qty) / 1000))
      else if (item.tracked) need(item.id, qty)
    }
    const shortages = getItems(db)
      .filter((i) => (needed.get(i.id) ?? 0) > i.stock)
      .map((i) => ({ name: i.name, unit: i.unit, stock: i.stock, needed: needed.get(i.id)! }))
    if (shortages.length && !input.allowShortage) throw new ShopError(409, 'Stock insuffisant.', shortages)

    if (input.orderId && !db.prepare('DELETE FROM orders WHERE id = ?').run(input.orderId).changes)
      throw new ShopError(409, 'Cette commande a déjà été encaissée ou supprimée.')

    const saleId = insertSale(
      db,
      input.requestId,
      {
        kind: 'facture', label: input.label, customer: input.customer, payment: input.payment,
        received: input.payment === 'especes' ? input.received : total, total, note: '', issuer, lines,
      },
      null,
    )
    for (const itemId of new Set([...input.lines.map((l) => l.itemId), ...needed.keys()]))
      db.prepare('UPDATE items SET sold = 1 WHERE id = ?').run(itemId)
    for (const [itemId, qty] of needed) if (qty) move(db, itemId, -qty, 'vente', '', saleId)
    return saleId
  })
  return getSale(db, id)
}

/** Une facture émise ne s'efface pas : l'annulation crée un avoir numéroté. */
export function refund(db: Db, saleId: number, input: { requestId: string; note: string; restock: boolean }): Sale {
  const id = transaction(db, () => {
    const done = one<{ id: number }>(db, 'SELECT id FROM sales WHERE requestId = ?', input.requestId)
    if (done) return done.id
    const sale = getSale(db, saleId)
    if (sale.kind === 'avoir') throw new ShopError(409, 'Un avoir ne peut pas être annulé.')
    if (sale.refundedBy) throw new ShopError(409, `Cette facture est déjà annulée par l'avoir ${sale.refundedBy}.`)
    const creditId = insertSale(
      db,
      input.requestId,
      {
        ...sale, kind: 'avoir', received: -sale.total, total: -sale.total, note: input.note,
        lines: sale.lines.map((l) => ({ ...l, qty: -l.qty, total: -l.total })),
      },
      saleId,
    )
    if (input.restock)
      for (const m of all<LineInput>(db, 'SELECT itemId, qty FROM stock_moves WHERE saleId = ?', saleId))
        move(db, m.itemId, -m.qty, 'retour', input.note, creditId)
    return creditId
  })
  return getSale(db, id)
}
