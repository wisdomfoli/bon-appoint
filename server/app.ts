import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express, { type ErrorRequestHandler, type RequestHandler } from 'express'
import { z } from 'zod'
import { BUSINESS_TYPES, CURRENCIES, PAYMENTS, STOCK_ACTIONS } from '../shared/types.ts'
import type { Db } from './db.ts'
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

const settingsBody = z.object({
  type: z.enum(BUSINESS_TYPES),
  name: required(80, 'Donnez un nom à votre commerce.'),
  address: text(200),
  phone: text(40),
  taxId: text(60),
  logo: image,
  currency: z.enum(CURRENCIES),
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
const lines = z
  .array(z.object({ itemId: id, qty: soldQty }))
  .min(1, 'La commande est vide.')
  .max(200)
  .refine((l) => new Set(l.map((x) => x.itemId)).size === l.length, 'Un article apparaît deux fois.')
const orderBody = z.object({ id: id.optional(), label: required(60, 'Donnez un nom à la commande.'), lines })
const payBody = z.object({
  requestId: z.uuid(),
  orderId: id.optional(),
  label: text(60),
  customer: text(200),
  payment: z.enum(PAYMENTS),
  received: z.int().min(0).max(1_000_000_000_000),
  lines,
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

// La caisse n'a pas de mot de passe : elle ne répond qu'à cette machine. Ce contrôle empêche
// un site ouvert dans le même navigateur de la piloter (CSRF, DNS rebinding).
export const localOnly: RequestHandler = (req, res, next) => {
  const local = (host: string) => ['localhost', '127.0.0.1'].includes(host)
  const origin = req.headers.origin
  if (local(req.hostname) && (!origin || (URL.canParse(origin) && new URL(origin).host === req.headers.host))) next()
  else res.status(403).json({ error: 'Accès réservé à cet ordinateur.' })
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof shop.ShopError) res.status(err.status).json({ error: err.message, shortages: err.shortages })
  else if (err instanceof z.ZodError) res.status(400).json({ error: err.issues[0].message })
  else if (err.type?.startsWith('entity.')) res.status(400).json({ error: 'Requête illisible.' })
  else {
    console.error(err)
    res.status(500).json({ error: "L'opération a échoué. Rien n'a été enregistré." })
  }
}

export function createApi(db: Db) {
  const api = express.Router()
  api.use(localOnly, express.json({ limit: '500kb' }))

  api.get('/state', (_req, res) => void res.json(shop.getState(db)))
  api.put('/settings', (req, res) => {
    const { settings, examples } = z.object({ settings: settingsBody, examples: z.boolean() }).parse(req.body)
    res.json(shop.saveSettings(db, settings, examples))
  })

  // Une copie faite par SQLite reste cohérente même si une vente arrive en même temps.
  api.get('/backup', (_req, res, next) => {
    const dir = mkdtempSync(join(tmpdir(), 'caisse-'))
    const clean = () => rmSync(dir, { recursive: true, force: true })
    try {
      const file = join(dir, 'caisse.db')
      db.prepare('VACUUM INTO ?').run(file)
      res.download(file, `caisse-${new Date().toLocaleDateString('sv')}.db`, (err) => {
        clean()
        if (err && !res.headersSent) next(err)
      })
    } catch (err) {
      clean()
      throw err
    }
  })

  api.post('/items', (req, res) => {
    const { item, stock } = z.object({ item: itemBody, stock: stockQty }).parse(req.body)
    res.status(201).json({ id: shop.createItem(db, item, stock) })
  })
  api.put('/items/:id', (req, res) => {
    shop.updateItem(db, id.parse(req.params.id), itemBody.parse(req.body))
    res.json({})
  })
  api.delete('/items/:id', (req, res) => {
    shop.deleteItem(db, id.parse(req.params.id))
    res.json({})
  })
  // Une photo remplacée change de numéro : le navigateur peut garder l'ancienne sans risque.
  api.get('/photos/:id', (req, res) =>
    void res
      .type('jpeg')
      .set('Cache-Control', 'private, max-age=31536000, immutable')
      .send(shop.getPhoto(db, id.parse(req.params.id))),
  )
  api.get('/items/:id/moves', (req, res) => void res.json(shop.getMoves(db, id.parse(req.params.id))))
  api.post('/stock', (req, res) => {
    const body = stockBody.parse(req.body)
    shop.changeStock(db, body.action, body.lines, body.note)
    res.json({})
  })

  api.post('/orders', (req, res) => void res.json({ id: shop.saveOrder(db, orderBody.parse(req.body)) }))
  api.delete('/orders/:id', (req, res) => {
    shop.deleteOrder(db, id.parse(req.params.id))
    res.json({})
  })

  api.get('/sales', (req, res) => void res.json(shop.getSales(db, z.iso.date().parse(req.query.day))))
  api.post('/sales', (req, res) => void res.json(shop.pay(db, payBody.parse(req.body))))
  api.post('/sales/:id/refund', (req, res) =>
    void res.json(shop.refund(db, id.parse(req.params.id), refundBody.parse(req.body))),
  )

  api.use((_req, res) => void res.status(404).json({ error: 'Adresse inconnue.' }))
  api.use(onError)
  return api
}
