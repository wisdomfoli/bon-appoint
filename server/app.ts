import { mkdtempSync, rm } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express, { type ErrorRequestHandler, type NextFunction, type RequestHandler, type Response } from 'express'
import { z } from 'zod'
import { dayIn } from '../shared/dates.ts'
import { BUSINESS_TYPES, CURRENCIES, PAYMENTS, ROLES, STOCK_ACTIONS, type Seller } from '../shared/types.ts'
import type { Db } from './db.ts'
import * as staff from './sellers.ts'
import * as shop from './shop.ts'

const text = (max: number) => z.string().trim().max(max)
const required = (max: number, message: string) => text(max).min(1, message)
const id = z.coerce.number().int().positive()
// Bornes choisies pour que prix × quantité reste un entier exact en JavaScript.
const price = z.int().min(0).max(500_000_000)
const soldQty = z.int().positive('La quantité doit être positive.').max(10_000_000)
const stockQty = z.int().min(0).max(1_000_000_000)
const tax = z.int().min(0).max(10_000)

// Le navigateur réduit la photo et l'envoie en JPEG : « /9j/ » est le début de tout fichier JPEG.
const PHOTO = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/
const image = text(400_000).refine((v) => v.length <= 30 || PHOTO.test(v), 'Cette image est illisible.')

const timeZone = text(60).refine((v) => {
  try {
    return !!new Intl.DateTimeFormat('fr', { timeZone: v })
  } catch {
    return false
  }
}, 'Ce fuseau horaire est inconnu.')

const settingsBody = z.object({
  type: z.enum(BUSINESS_TYPES),
  name: required(80, 'Donnez un nom à votre commerce.'),
  address: text(200),
  phone: text(40),
  taxId: text(60),
  logo: image,
  currency: z.enum(CURRENCIES),
  timeZone,
  defaultTax: tax,
  footer: text(300),
})
const itemBody = z.object({
  name: required(80, "Donnez un nom à l'article."),
  category: required(40, 'Donnez une catégorie.'),
  image,
  barcode: text(60),
  price,
  tax,
  unit: required(20, 'Donnez une unité.'),
  sellable: z.boolean(),
  tracked: z.boolean(),
  alertAt: stockQty,
  active: z.boolean(),
  recipe: z.array(z.object({ ingredientId: id, qty: soldQty })).max(50),
})
const amount = z.int().min(0).max(1_000_000_000_000)
const discount = z
  .object({ kind: z.enum(['percent', 'amount']), value: amount.min(1) })
  .refine((d) => d.kind === 'amount' || d.value <= 10_000, 'Une remise ne dépasse pas 100 %.')
  .nullish()
const lines = z
  .array(z.object({ itemId: id, qty: soldQty, discount }))
  .min(1, 'La commande est vide.')
  .max(200)
  .refine((l) => new Set(l.map((x) => x.itemId)).size === l.length, 'Un article apparaît deux fois.')
const orderBody = z.object({ id: id.optional(), label: required(60, 'Donnez un nom à la commande.'), lines, discount })
const payBody = z.object({
  requestId: z.uuid(),
  orderId: id.optional(),
  label: text(60),
  customer: text(200),
  payment: z.enum(PAYMENTS),
  received: amount,
  lines,
  discount,
  allowShortage: z.boolean(),
})
const refundBody = z.object({
  requestId: z.uuid(),
  note: required(200, "Indiquez la raison de l'annulation."),
  restock: z.boolean(),
})
const stockBody = z.object({
  action: z.enum(STOCK_ACTIONS),
  lines: z.array(z.object({ itemId: id, qty: stockQty })).min(1).max(1000),
  note: text(200),
})

const closingBody = z.object({
  previousId: z.int().min(0),
  lastSaleId: z.int().min(0),
  opening: amount,
  counted: amount,
  kept: amount,
  note: text(200),
})
const period = z.object({ from: z.iso.date(), to: z.iso.date() })
const code = z.string().regex(/^\d{4,8}$/, 'Le code doit avoir de 4 à 8 chiffres.')

// Même avec des codes vendeurs, la caisse ne répond qu'à cette machine. Ce contrôle empêche
// un site ouvert dans le même navigateur de la piloter (CSRF, DNS rebinding).
export const localOnly: RequestHandler = (req, res, next) => {
  const local = (host: string) => ['localhost', '127.0.0.1'].includes(host)
  const origin = req.headers.origin
  if (local(req.hostname) && (!origin || (URL.canParse(origin) && new URL(origin).host === req.headers.host))) next()
  else res.status(403).json({ error: 'Accès réservé à cet ordinateur.' })
}

export const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof shop.ShopError) res.status(err.status).json({ error: err.message, shortages: err.shortages })
  else if (err instanceof z.ZodError) res.status(400).json({ error: err.issues[0].message })
  else if (err.type?.startsWith('entity.')) res.status(400).json({ error: 'Requête illisible.' })
  else {
    console.error(err)
    res.status(500).json({ error: "L'opération a échoué. Rien n'a été enregistré." })
  }
}

/** Envoie la base en un fichier. Une copie faite par SQLite reste cohérente même si une vente arrive en même temps. */
export function sendCopy(db: Db, res: Response, next: NextFunction) {
  const dir = mkdtempSync(join(tmpdir(), 'caisse-'))
  const clean = () => rm(dir, { recursive: true, force: true, maxRetries: 3 }, () => {})
  try {
    const file = join(dir, 'caisse.db')
    db.prepare('VACUUM INTO ?').run(file)
    res.download(file, `caisse-${dayIn(shop.zone(db))(new Date().toISOString())}.db`, (err) => {
      clean()
      if (err && !res.headersSent) next(err)
    })
  } catch (err) {
    clean()
    throw err
  }
}

export function createApi(db: Db) {
  const api = express.Router()
  const sessions = staff.createSessions(db)
  const token = (req: express.Request) => req.headers.cookie?.match(/(?:^|; )caisse=([0-9a-f]{64})/)?.[1] ?? ''
  const signIn = (res: Response, value: string) =>
    res.cookie('caisse', value, { httpOnly: true, sameSite: 'strict', path: res.req.baseUrl })
  const seller = (res: Response) => (res.locals.me as Seller | null)?.name ?? ''
  const isManager = (res: Response) => !res.locals.sellers.length || res.locals.me?.role === 'gerant'
  const manager: RequestHandler = (_req, res, next) => {
    if (isManager(res)) next()
    else res.status(403).json({ error: 'Réservé au gérant.' })
  }

  api.use(localOnly, express.json({ limit: '500kb' }), (req, res, next) => {
    res.locals.sellers = staff.getSellers(db)
    res.locals.me = sessions.find(token(req))
    next()
  })

  // Avant le code, la caisse ne montre que l'enseigne et le nom des vendeurs.
  api.get('/state', (_req, res) => {
    const { sellers, me } = res.locals
    const locked = sellers.length > 0 && !me
    res.json(locked ? { settings: shop.getSettings(db), items: [], orders: [], sellers, me } : { ...shop.getState(db), sellers, me })
  })
  // Une photo remplacée change de numéro : le navigateur peut garder l'ancienne sans risque.
  api.get('/photos/:id', (req, res) =>
    void res
      .type('jpeg')
      .set('Cache-Control', 'private, max-age=31536000, immutable')
      .send(shop.getPhoto(db, id.parse(req.params.id))),
  )
  api.post('/login', (req, res) => {
    const body = z.object({ id, code: z.string().max(20) }).parse(req.body)
    signIn(res, sessions.login(body.id, body.code)).json({})
  })
  api.use((_req, res, next) => {
    if (!res.locals.sellers.length || res.locals.me) next()
    else res.status(401).json({ error: 'Entrez votre code pour continuer.' })
  })
  api.post('/logout', (req, res) => {
    sessions.stop(token(req))
    res.json({})
  })

  api.post('/sellers', manager, (req, res) => {
    const body = z.object({ name: required(40, 'Donnez un nom.'), code, role: z.enum(ROLES) }).parse(req.body)
    const created = staff.addSeller(db, body.name, body.code, body.role)
    // Le premier gérant vient de se créer lui-même : il garde la main.
    if (!res.locals.sellers.length) signIn(res, sessions.start(created))
    res.status(201).json({})
  })
  api.put('/sellers/:id/code', manager, (req, res) => {
    const target = id.parse(req.params.id)
    staff.changeCode(db, target, z.object({ code }).parse(req.body).code)
    sessions.stopAll(target)
    if (target === res.locals.me?.id) signIn(res, sessions.start(target))
    res.json({})
  })
  api.delete('/sellers/:id', manager, (req, res) => {
    const target = id.parse(req.params.id)
    staff.removeSeller(db, target)
    sessions.stopAll(target)
    res.json({})
  })

  api.put('/settings', manager, (req, res) => {
    const { settings, examples } = z.object({ settings: settingsBody, examples: z.boolean() }).parse(req.body)
    res.json(shop.saveSettings(db, settings, examples))
  })

  api.get('/backup', manager, (_req, res, next) => sendCopy(db, res, next))

  api.post('/items', manager, (req, res) => {
    const { item, stock } = z.object({ item: itemBody, stock: stockQty }).parse(req.body)
    res.status(201).json({ id: shop.createItem(db, item, stock) })
  })
  api.put('/items/:id', manager, (req, res) => {
    shop.updateItem(db, id.parse(req.params.id), itemBody.parse(req.body))
    res.json({})
  })
  api.delete('/items/:id', manager, (req, res) => {
    shop.deleteItem(db, id.parse(req.params.id))
    res.json({})
  })
  api.get('/items/:id/moves', (req, res) => void res.json(shop.getMoves(db, id.parse(req.params.id))))
  api.post('/stock', manager, (req, res) => {
    const body = stockBody.parse(req.body)
    shop.changeStock(db, body.action, body.lines, body.note)
    res.json({})
  })

  api.post('/orders', (req, res) => void res.json({ id: shop.saveOrder(db, orderBody.parse(req.body)) }))
  api.delete('/orders/:id', (req, res) => {
    shop.deleteOrder(db, id.parse(req.params.id))
    res.json({})
  })

  api.get('/sales', (req, res) => {
    const { from, to } = period.parse(req.query)
    res.json(shop.getSales(db, from, to))
  })
  api.post('/sales', (req, res) => void res.json(shop.pay(db, payBody.parse(req.body), seller(res))))
  api.post('/sales/:id/refund', manager, (req, res) =>
    void res.json(shop.refund(db, id.parse(req.params.id), refundBody.parse(req.body), seller(res))),
  )

  api.get('/closings', (req, res) => {
    const { from, to } = period.parse(req.query)
    res.json(shop.getClosings(db, from, to))
  })
  api.get('/closings/next', (_req, res) => void res.json(shop.nextClosing(db)))
  api.post('/closings', (req, res) => {
    shop.closeTill(db, closingBody.parse(req.body), seller(res), isManager(res))
    res.status(201).json({})
  })

  api.use((_req, res) => void res.status(404).json({ error: 'Adresse inconnue.' }))
  api.use(onError)
  return api
}
