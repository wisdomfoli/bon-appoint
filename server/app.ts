import { mkdtempSync, rm } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express, { type ErrorRequestHandler, type NextFunction, type RequestHandler, type Response } from 'express'
import { z } from 'zod'
import { dayIn } from '../shared/dates.ts'
import { BUSINESS_TYPES, CURRENCIES, PAYMENTS, ROLES, STOCK_ACTIONS, type Sale, type Seller, type State } from '../shared/types.ts'
import type { Db } from './db.ts'
import type { Devices } from './devices.ts'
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
  cost: price.nullable(),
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
const soldLines = z
  .array(z.object({
    itemId: id, qty: soldQty, discount,
    sold: z.object({ name: required(80, 'Donnez un nom.'), unit: required(20, 'Donnez une unité.'), price, tax }).optional(),
  }))
  .min(1, 'La commande est vide.')
  .max(200)
  .refine((l) => new Set(l.map((x) => x.itemId)).size === l.length, 'Un article apparaît deux fois.')
const drawerId = id.optional()
const orderBody = z.object({ id: id.optional(), label: required(60, 'Donnez un nom à la commande.'), lines, discount })
const payBody = z.object({
  requestId: z.uuid(),
  orderId: id.optional(),
  label: text(60),
  customer: text(200),
  payments: z
    .array(z.object({ method: z.enum(PAYMENTS), amount: amount.optional() }))
    .min(1, 'Choisissez un moyen de paiement.')
    .refine((p) => new Set(p.map((x) => x.method)).size === p.length, 'Un moyen de paiement apparaît deux fois.')
    .refine((p) => p.filter((x) => x.amount === undefined).length < 2, 'Donnez le montant de chaque paiement.'),
  drawerId,
  lines: soldLines,
  discount,
  allowShortage: z.boolean(),
  offline: z.object({ ref: z.string().regex(/^[0-9A-F]{8}$/), paidAt: z.iso.datetime(), seller: text(40) }).optional(),
})
const repayBody = z.object({
  requestId: z.uuid(),
  method: z.enum(PAYMENTS).exclude(['credit']),
  amount: amount.min(1, 'Donnez un montant.'),
  drawerId,
})
const drawerBody = z.object({ name: required(40, 'Donnez un nom.') })
const refundBody = z.object({
  requestId: z.uuid(),
  note: required(200, "Indiquez la raison de l'annulation."),
  restock: z.boolean(),
  lines: z.array(z.object({ lineId: id, qty: soldQty })).max(200).optional(),
  drawerId,
})
const stockBody = z.object({
  action: z.enum(STOCK_ACTIONS),
  lines: z.array(z.object({ itemId: id, qty: stockQty })).min(1).max(1000),
  note: text(200),
})

const closingBody = z.object({
  drawerId: id,
  previousId: z.int().min(0),
  lastPaymentId: z.int().min(0),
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

/**
 * API d'un commerce. L'appelant a déjà vérifié l'accès et pose dans `res.locals` : `device`, le numéro de
 * l'appareil autorisé, ou `confirm`, qui vérifie le mot de passe du compte propriétaire.
 */
export function createApi(db: Db, commerceId: string, devices: Devices) {
  const api = express.Router()
  const sessions = staff.createSessions(db)
  const token = (req: express.Request) => req.headers.cookie?.match(/(?:^|; )caisse=([0-9a-f]{64})/)?.[1] ?? ''
  const signIn = (res: Response, value: string) =>
    res.cookie('caisse', value, { httpOnly: true, sameSite: 'strict', path: res.req.baseUrl })
  const seller = (res: Response) => (res.locals.me as Seller | null)?.name ?? ''
  // Sans vendeur enregistré, tout est ouvert au compte propriétaire, mais un appareil autorisé ne fait que vendre.
  const isManager = (res: Response) => res.locals.me?.role === 'gerant' || (!res.locals.sellers.length && !res.locals.device)
  const manager: RequestHandler = (_req, res, next) => {
    if (isManager(res)) next()
    else res.status(403).json({ error: 'Réservé au gérant.' })
  }

  api.use(localOnly, express.json({ limit: '500kb' }), (req, res, next) => {
    res.locals.sellers = staff.getSellers(db)
    const me = sessions.find(token(req))
    res.locals.me = me?.id === staff.OWNER.id && res.locals.device ? null : me
    next()
  })

  // Avant le code, la caisse ne montre que l'enseigne et le nom des vendeurs.
  api.get('/state', (_req, res) => {
    const { sellers, me } = res.locals
    const locked = sellers.length > 0 && !me
    const shown: Omit<State, 'sellers' | 'me' | 'device'> = locked ? { settings: shop.getSettings(db), items: [], orders: [], customers: [], drawers: [] } : shop.getState(db)
    // Les prix d'achat ne regardent que le gérant.
    const items = isManager(res) ? shown.items : shown.items.map((i) => ({ ...i, cost: null }))
    res.json({ ...shown, items, sellers, me, device: !!res.locals.device })
  })
  // Une photo remplacée change de numéro : le navigateur peut garder l'ancienne sans risque.
  api.get('/photos/:id', (req, res) =>
    void res
      .type('jpeg')
      .set('Cache-Control', 'private, max-age=31536000, immutable')
      .send(shop.getPhoto(db, id.parse(req.params.id))),
  )
  const forReader = (res: Response, sale: Sale): Sale =>
    isManager(res) ? sale : { ...sale, lines: sale.lines.map((l) => ({ ...l, cost: null })) }

  api.post('/login', async (req, res) => {
    // Code oublié : le propriétaire entre avec le mot de passe de son compte, jamais depuis un appareil autorisé.
    if (req.body?.password !== undefined) {
      if (!res.locals.confirm) throw new shop.ShopError(403, 'Réservé au propriétaire.')
      await res.locals.confirm(req.body.password)
      return void signIn(res, sessions.start(staff.OWNER.id)).json({})
    }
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

  api.post('/sellers', manager, async (req, res) => {
    const body = z.object({ name: required(40, 'Donnez un nom.'), code, role: z.enum(ROLES) }).parse(req.body)
    // Sinon il suffirait de se créer un code gérant pour télécharger la sauvegarde sans le mot de passe du compte.
    if (!res.locals.sellers.length) await res.locals.confirm?.(req.body.password)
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

  // Le fichier contient tout : il faut un code gérant. Sans vendeur, le propriétaire passe par /export et son mot de passe.
  api.get('/backup', manager, (_req, res, next) => {
    if (!res.locals.me) throw new shop.ShopError(403, 'Confirmez avec le mot de passe de votre compte.')
    sendCopy(db, res, next)
  })

  api.get('/devices', manager, (_req, res) =>
    void res.json(devices.list(commerceId).map((d) => ({ ...d, current: d.id === res.locals.device }))),
  )
  api.post('/devices/code', manager, (_req, res) => void res.status(201).json(devices.newCode(commerceId)))
  api.delete('/devices/:id', manager, (req, res) => {
    devices.remove(commerceId, id.parse(req.params.id))
    res.json({})
  })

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
    res.json(shop.getSales(db, from, to).map((s) => forReader(res, s)))
  })
  api.post('/sales', (req, res) => void res.json(forReader(res, shop.pay(db, payBody.parse(req.body), seller(res)))))
  api.post('/sales/:id/refund', manager, (req, res) =>
    void res.json(shop.refund(db, id.parse(req.params.id), refundBody.parse(req.body), seller(res))),
  )

  api.post('/customers/:id/payments', (req, res) => {
    shop.repay(db, id.parse(req.params.id), repayBody.parse(req.body), seller(res))
    res.status(201).json({})
  })
  api.get('/repayments', (req, res) => {
    const { from, to } = period.parse(req.query)
    res.json(shop.getRepayments(db, from, to))
  })

  api.post('/drawers', manager, (req, res) => {
    shop.addDrawer(db, drawerBody.parse(req.body).name)
    res.status(201).json({})
  })
  api.put('/drawers/:id', manager, (req, res) => {
    shop.renameDrawer(db, id.parse(req.params.id), drawerBody.parse(req.body).name)
    res.json({})
  })
  api.delete('/drawers/:id', manager, (req, res) => {
    shop.removeDrawer(db, id.parse(req.params.id))
    res.json({})
  })

  api.get('/closings', (req, res) => {
    const { from, to } = period.parse(req.query)
    res.json(shop.getClosings(db, from, to))
  })
  api.get('/closings/next', (req, res) => void res.json(shop.nextClosing(db, id.parse(req.query.drawerId))))
  api.post('/closings', (req, res) => {
    shop.closeTill(db, closingBody.parse(req.body), seller(res), isManager(res))
    res.status(201).json({})
  })

  api.use((_req, res) => void res.status(404).json({ error: 'Adresse inconnue.' }))
  api.use(onError)
  return api
}
