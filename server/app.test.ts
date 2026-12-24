import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { taxBreakdown } from '../shared/money.ts'
import type { BusinessType, Item, Sale, State } from '../shared/types.ts'
import { createApi } from './app.ts'
import { openDb } from './db.ts'

let server: Server
let base: string

beforeEach(async () => {
  const app = express().use('/api', createApi(openDb(':memory:')))
  await new Promise<void>((ok) => (server = app.listen(0, '127.0.0.1', () => ok())))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
})
afterEach(() => new Promise((ok) => server.close(ok)))

async function call<T = { error: string }>(method: string, path: string, body?: unknown, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as T }
}
const state = async () => (await call<State>('GET', '/state')).body
const find = async (name: string) => (await state()).items.find((i) => i.name === name) as Item

const settings = (type: BusinessType) => ({
  type, name: 'Test', address: '', phone: '', taxId: '', logo: '', currency: 'XOF', defaultTax: 1800, footer: '',
})
const open = (type: BusinessType) => call('PUT', '/settings', { settings: settings(type), examples: true })
const payment = (lines: { itemId: number; qty: number }[], more = {}) => ({
  requestId: randomUUID(), label: '', customer: '', payment: 'carte', received: 0, lines, allowShortage: false, ...more,
})

test('la taxe est extraite du prix TTC et la somme retombe juste', () => {
  expect(taxBreakdown([{ tax: 1800, total: 1180 }, { tax: 0, total: 500 }, { tax: 1800, total: 1 }])).toEqual([
    { rate: 0, net: 500, tax: 0 },
    { rate: 1800, net: 1001, tax: 180 },
  ])
})

test("une base créée avant les images s'ouvre et garde ses articles", () => {
  const dir = mkdtempSync(join(tmpdir(), 'caisse-'))
  const old = openDb(join(dir, 'caisse.db'))
  old.exec(`ALTER TABLE items DROP COLUMN image;
    ALTER TABLE items DROP COLUMN sold;
    INSERT INTO items (name, category, barcode, price, tax, unit, sellable, tracked, alertAt, active)
    VALUES ('Riz', 'Épicerie', '', 650, 0, 'kg', 1, 1, 0, 1), ('Savon', 'Hygiène', '', 350, 0, 'pièce', 1, 1, 0, 1);
    INSERT INTO sales VALUES (1, 'x', 'facture', 'F-2026-0001', '', '', 'carte', 650, 650, '2026-12-24', '', '{}', NULL);
    INSERT INTO sale_lines (saleId, name, unit, qty, price, tax, total) VALUES (1, 'Riz', 'kg', 1000, 650, 0, 650)`)
  old.close()
  const db = openDb(join(dir, 'caisse.db'))
  expect(db.prepare('SELECT name, image, sold FROM items ORDER BY id').all().map((r) => ({ ...r }))).toEqual([
    { name: 'Riz', image: '', sold: 1 },
    { name: 'Savon', image: '', sold: 0 },
  ])
  db.close()
  rmSync(dir, { recursive: true })
})

describe('boutique', () => {
  beforeEach(() => open('boutique'))

  test('une vente crée une facture numérotée et baisse le stock', async () => {
    const riz = await find('Riz')
    const savon = await find('Savon')
    const sale = await call<Sale>('POST', '/sales', payment([{ itemId: riz.id, qty: 2500 }, { itemId: savon.id, qty: 2000 }]))
    expect(sale.body.total).toBe(1625 + 700)
    expect(sale.body.number).toMatch(/^F-\d{4}-0001$/)
    expect((await find('Riz')).stock).toBe(47500)
    expect((await find('Savon')).stock).toBe(38000)
    const second = await call<Sale>('POST', '/sales', payment([{ itemId: riz.id, qty: 1000 }]))
    expect(second.body.number).toMatch(/-0002$/)
  })

  test('un double clic ne facture qu’une fois', async () => {
    const savon = await find('Savon')
    const body = payment([{ itemId: savon.id, qty: 1000 }])
    const [a, b] = await Promise.all([call<Sale>('POST', '/sales', body), call<Sale>('POST', '/sales', body)])
    expect(a.body.number).toBe(b.body.number)
    expect((await find('Savon')).stock).toBe(39000)
  })

  test('un stock insuffisant bloque, sauf accord explicite', async () => {
    const jus = await find('Jus de mangue')
    const lines = [{ itemId: jus.id, qty: 6000 }]
    const refused = await call<{ shortages: unknown[] }>('POST', '/sales', payment(lines))
    expect(refused.status).toBe(409)
    expect(refused.body.shortages).toEqual([{ name: 'Jus de mangue', unit: 'pièce', stock: 5000, needed: 6000 }])
    expect((await find('Jus de mangue')).stock).toBe(5000)
    expect((await call('POST', '/sales', payment(lines, { allowShortage: true }))).status).toBe(200)
    expect((await find('Jus de mangue')).stock).toBe(-1000)
  })

  test('les espèces doivent couvrir le total', async () => {
    const savon = await find('Savon')
    const lines = [{ itemId: savon.id, qty: 1000 }]
    expect((await call('POST', '/sales', payment(lines, { payment: 'especes', received: 349 }))).status).toBe(400)
    expect((await call('POST', '/sales', payment(lines, { payment: 'especes', received: 500 }))).status).toBe(200)
  })

  test('un avoir annule la facture une seule fois et rend le stock', async () => {
    const savon = await find('Savon')
    const sale = (await call<Sale>('POST', '/sales', payment([{ itemId: savon.id, qty: 3000 }]))).body
    const cancel = () => call<Sale>('POST', `/sales/${sale.id}/refund`, { requestId: randomUUID(), note: 'Erreur', restock: true })
    const credit = await cancel()
    expect(credit.body).toMatchObject({ kind: 'avoir', total: -1050, refundOf: sale.number })
    expect((await find('Savon')).stock).toBe(40000)
    expect((await cancel()).status).toBe(409)
    const day = new Date().toLocaleDateString('sv')
    const sales = (await call<Sale[]>('GET', `/sales?day=${day}`)).body
    expect(sales.reduce((sum, s) => sum + s.total, 0)).toBe(0)
  })

  test("l'inventaire remplace le stock et garde la trace de l'écart", async () => {
    const savon = await find('Savon')
    await call('POST', '/stock', { action: 'inventaire', lines: [{ itemId: savon.id, qty: 37000 }], note: '' })
    await call('POST', '/stock', { action: 'reception', lines: [{ itemId: savon.id, qty: 10000 }], note: '' })
    await call('POST', '/stock', { action: 'perte', lines: [{ itemId: savon.id, qty: 1000 }], note: 'Abîmé' })
    expect((await find('Savon')).stock).toBe(46000)
    const moves = (await call<{ qty: number }[]>('GET', `/items/${savon.id}/moves`)).body
    expect(moves.map((m) => m.qty)).toEqual([-1000, 10000, -3000, 40000])
  })

  test('changer un prix ne modifie pas une facture déjà émise', async () => {
    const { id, stock: _stock, ...savon } = await find('Savon')
    const sale = (await call<Sale>('POST', '/sales', payment([{ itemId: id, qty: 1000 }]))).body
    await call('PUT', `/items/${id}`, { ...savon, price: 999 })
    const day = new Date().toLocaleDateString('sv')
    expect((await call<Sale[]>('GET', `/sales?day=${day}`)).body[0]).toEqual(sale)
  })

  test('un article jamais vendu se supprime, un article vendu reste', async () => {
    const [riz, savon, jus] = [await find('Riz'), await find('Savon'), await find('Jus de mangue')]
    await call('POST', '/sales', payment([{ itemId: riz.id, qty: 1000 }]))
    await call('POST', '/orders', { label: 'Afi', lines: [{ itemId: jus.id, qty: 1000 }] })
    expect((await find('Riz')).sold).toBe(true)
    expect((await call('DELETE', `/items/${riz.id}`)).status).toBe(409)
    expect((await call('DELETE', `/items/${jus.id}`)).body.error).toContain('commande')
    expect((await call('DELETE', `/items/${savon.id}`)).status).toBe(200)
    expect((await call('DELETE', `/items/${savon.id}`)).status).toBe(404)
    expect((await state()).items.map((i) => i.name)).not.toContain('Savon')
  })

  test("la photo d'un article est gardée, remplacée, puis effacée avec lui", async () => {
    const { id, ...savon } = await find('Savon')
    const jpeg = (byte: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, byte, 1, 2]).toString('base64')}`
    const photo = (image: string) => fetch(`${base}/photos/${image.replace('photo-', '')}`)
    await call('PUT', `/items/${id}`, { ...savon, image: jpeg(1) })
    const first = (await find('Savon')).image
    const res = await photo(first)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 1, 1, 2])

    await call('PUT', `/items/${id}`, { ...savon, image: first, price: 400 })
    expect((await photo(first)).status).toBe(200)
    await call('PUT', `/items/${id}`, { ...savon, image: jpeg(2) })
    const second = (await find('Savon')).image
    expect(second).not.toBe(first)
    expect((await photo(first)).status).toBe(404)
    await call('DELETE', `/items/${id}`)
    expect((await photo(second)).status).toBe(404)

    const { id: rizId, ...riz } = await find('Riz')
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`
    expect((await call('PUT', `/items/${rizId}`, { ...riz, image: svg })).status).toBe(400)
  })

  test('une facture garde le logo du jour de la vente', async () => {
    const jpeg = (byte: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, byte, 1, 2]).toString('base64')}`
    const setLogo = async (logo: string) =>
      (await call<{ logo: string }>('PUT', '/settings', { settings: { ...settings('boutique'), logo }, examples: false })).body.logo
    const status = async (logo: string) => (await fetch(`${base}/photos/${logo.replace('photo-', '')}`)).status

    const unused = await setLogo(jpeg(1))
    const first = await setLogo(jpeg(2))
    expect(await status(unused)).toBe(404)
    const sale = await call<Sale>('POST', '/sales', payment([{ itemId: (await find('Savon')).id, qty: 1000 }]))
    expect(sale.body.issuer.logo).toBe(first)
    const second = await setLogo(jpeg(3))
    await setLogo('')
    expect((await state()).settings?.logo).toBe('')
    expect(await status(first)).toBe(200)
    expect(await status(second)).toBe(404)
  })

  test('la sauvegarde téléchargée est une base complète', async () => {
    const res = await fetch(`${base}/backup`)
    expect(res.headers.get('content-disposition')).toMatch(/caisse-\d{4}-\d\d-\d\d\.db/)
    const dir = mkdtempSync(join(tmpdir(), 'caisse-test-'))
    const file = join(dir, 'copie.db')
    writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    const copy = new DatabaseSync(file)
    expect(copy.prepare('SELECT count(*) AS n FROM items').get()).toEqual({ n: (await state()).items.length })
    copy.close()
    rmSync(dir, { recursive: true })
    expect((await fetch(`${base}/backup`, { headers: { origin: 'https://ailleurs.example' } })).status).toBe(403)
  })

  test('les entrées invalides et les autres sites sont refusés', async () => {
    const savon = await find('Savon')
    expect((await call('POST', '/sales', payment([]))).body.error).toBe('La commande est vide.')
    expect((await call('POST', '/sales', payment([{ itemId: savon.id, qty: -1000 }]))).status).toBe(400)
    expect((await call('PUT', '/settings', { settings: { ...settings('boutique'), currency: 'EUR' }, examples: false })).status).toBe(409)
    expect((await call('GET', '/state', undefined, { origin: 'https://exemple.com' })).status).toBe(403)
  })
})

describe('restaurant', () => {
  beforeEach(() => open('restaurant'))

  test('vendre un plat consomme ses ingrédients, à l’encaissement de la table', async () => {
    const plat = await find('Riz au poulet')
    const eau = await find('Eau 50 cl')
    const lines = [{ itemId: plat.id, qty: 2000 }, { itemId: eau.id, qty: 1000 }]
    const { id } = (await call<{ id: number }>('POST', '/orders', { label: 'Table 4', lines })).body
    expect((await state()).orders).toMatchObject([{ id, label: 'Table 4', lines }])
    expect((await find('Riz')).stock).toBe(20000)

    expect((await call('POST', '/sales', payment(lines, { orderId: id, label: 'Table 4' }))).status).toBe(200)
    expect((await find('Riz')).stock).toBe(19600)
    expect((await find('Poulet')).stock).toBe(11500)
    expect((await find('Eau 50 cl')).stock).toBe(47000)
    expect((await state()).orders).toEqual([])
    expect((await call('POST', '/sales', payment(lines, { orderId: id }))).status).toBe(409)
    expect((await find('Riz')).stock).toBe(19600)
  })

  test('un ingrédient utilisé ne peut pas être supprimé', async () => {
    expect((await call('DELETE', `/items/${(await find('Riz')).id}`)).body.error).toContain('sert à préparer')
  })

  test('un ingrédient utilisé ne peut pas être archivé', async () => {
    const { id, stock: _stock, ...riz } = await find('Riz')
    const res = await call('PUT', `/items/${id}`, { ...riz, active: false })
    expect(res.status).toBe(409)
    expect(res.body.error).toContain('Riz au')
  })
})

test('services : une prestation se vend sans stock, un produit sort du stock', async () => {
  await open('services')
  const coupe = await find('Coupe')
  const shampoing = await find('Shampoing 250 ml')
  const lines = [{ itemId: coupe.id, qty: 1000 }, { itemId: shampoing.id, qty: 1000 }]
  expect((await call<Sale>('POST', '/sales', payment(lines))).body.total).toBe(6500)
  expect((await find('Coupe')).stock).toBe(0)
  expect((await find('Shampoing 250 ml')).stock).toBe(14000)
})
