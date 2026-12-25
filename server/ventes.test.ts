import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, test } from 'vitest'
import type { Item, Settings } from '../shared/types.ts'
import { openDb, type Db } from './db.ts'
import { oldBase } from './essai.ts'
import * as shop from './shop.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const settings: Settings = {
  type: 'boutique', name: 'Test', address: '', phone: '', taxId: '', logo: '', currency: 'XOF', timeZone: 'Africa/Lome', defaultTax: 0, footer: '',
}
let db: Db
beforeEach(() => {
  db = openDb(':memory:')
  shop.saveSettings(db, settings, true)
})
const item = (name: string) => shop.getItems(db).find((i) => i.name === name) as Item
const base = () => ({ requestId: randomUUID(), label: '', customer: '', allowShortage: false })
const sell = (payments: shop.PayInput['payments'], more: Partial<shop.PayInput> = {}, qty = 3000) =>
  shop.pay(db, { ...base(), payments, lines: [{ itemId: item('Savon').id, qty }], ...more })
const back = (id: number, more: Partial<shop.RefundInput> = {}) =>
  shop.refund(db, id, { requestId: randomUUID(), note: 'x', restock: true, ...more })
const owed = (name: string) => shop.getCustomers(db).find((c) => c.name === name)?.owed
const cash = (drawerId = 1) => shop.nextClosing(db, drawerId).cash

describe('paiement partagé', () => {
  test('chaque part est gardée, et seules les espèces se rendent', () => {
    const sale = sell([{ method: 'especes', amount: 700 }, { method: 'tmoney', amount: 500 }])
    expect(sale.total).toBe(1050)
    expect(sale.payments).toEqual([{ method: 'especes', amount: 550 }, { method: 'tmoney', amount: 500 }])
    expect(sale.received - sale.total).toBe(150)
    expect(cash()).toBe(550)
    expect(sell([{ method: 'especes', amount: 50 }, { method: 'flooz' }]).payments[1]).toEqual({ method: 'flooz', amount: 1000 })
  })
  test('trop peu, ou trop sans espèces, est refusé', () => {
    expect(() => sell([{ method: 'especes', amount: 500 }, { method: 'carte', amount: 500 }])).toThrow('inférieur')
    expect(() => sell([{ method: 'especes', amount: 100 }, { method: 'carte', amount: 1200 }])).toThrow('Seules les espèces')
    expect(cash()).toBe(0)
  })
})

describe('crédit client', () => {
  test('le client doit la part à crédit, puis rembourse en une ou plusieurs fois', () => {
    expect(() => sell([{ method: 'credit' }])).toThrow('nom du client')
    sell([{ method: 'especes', amount: 50 }, { method: 'credit' }], { customer: 'Ama Kossi' })
    sell([{ method: 'credit' }], { customer: 'ama kossi' })
    expect(shop.getCustomers(db)).toMatchObject([{ name: 'Ama Kossi', owed: 2050 }])
    const { id } = shop.getCustomers(db)[0]
    const input = { requestId: randomUUID(), method: 'especes', amount: 2000 } as const
    shop.repay(db, id, input)
    shop.repay(db, id, input)
    expect(owed('Ama Kossi')).toBe(50)
    expect(() => shop.repay(db, id, { requestId: randomUUID(), method: 'carte', amount: 51 })).toThrow('moins')
    expect(cash()).toBe(2050)
    const day = new Date().toISOString().slice(0, 10)
    expect(shop.getRepayments(db, day, day)).toMatchObject([{ customer: 'Ama Kossi', amount: 2000, method: 'especes' }])
  })
  test("un retour réduit d'abord la dette, et rend en espèces ce qui est déjà remboursé", () => {
    const sale = sell([{ method: 'credit' }], { customer: 'Ama' })
    shop.repay(db, shop.getCustomers(db)[0].id, { requestId: randomUUID(), method: 'especes', amount: 800 })
    expect(back(sale.id).payments).toEqual([{ method: 'credit', amount: -250 }, { method: 'especes', amount: -800 }])
    expect(owed('Ama')).toBe(0)
    expect(cash()).toBe(0)
  })
})

describe('retour partiel', () => {
  test('trois retours redonnent au franc près le montant payé, remise comprise', () => {
    const sale = sell([{ method: 'carte' }], { discount: { kind: 'amount', value: 50 } })
    const [line] = sale.lines
    const one = () => back(sale.id, { lines: [{ lineId: line.id, qty: 1000 }] }).total
    const totals = [one(), one(), one()]
    expect(totals.reduce((a, b) => a + b, 0)).toBe(-1000)
    expect(item('Savon').stock).toBe(40000)
    expect(shop.getSale(db, sale.id).lines[0].returned).toBe(3000)
    expect(shop.getSale(db, sale.id).refundedBy).toMatch(/^A-\d{4}-0001, A-\d{4}-0002, A-\d{4}-0003$/)
    expect(one).toThrow("il ne reste pas autant d'articles")
    expect(() => back(sale.id)).toThrow('déjà annulée')
  })
  test("annuler après un retour partiel ne rend que le reste, et l'argent suit les moyens de paiement", () => {
    const sale = sell([{ method: 'especes', amount: 350 }, { method: 'flooz' }])
    back(sale.id, { lines: [{ lineId: sale.lines[0].id, qty: 1000 }], restock: false })
    expect(back(sale.id).payments).toEqual([{ method: 'flooz', amount: -700 }])
    expect(item('Savon').stock).toBe(39000)
    expect(cash()).toBe(0)
  })
  test("un plat rendu remet ses propres ingrédients, pas ceux de l'autre plat", () => {
    db = openDb(':memory:')
    shop.saveSettings(db, { ...settings, type: 'restaurant' }, true)
    const dishes = shop.getItems(db).filter((i) => i.recipe.length).slice(0, 2)
    const before = new Map(shop.getItems(db).map((i) => [i.id, i.stock]))
    const sale = shop.pay(db, { ...base(), payments: [{ method: 'carte' }], lines: dishes.map((d) => ({ itemId: d.id, qty: 2000 })) })
    back(sale.id, { lines: [{ lineId: sale.lines[0].id, qty: 1000 }] })
    for (const i of shop.getItems(db)) {
      const used = (d: Item) => d.recipe.find((r) => r.ingredientId === i.id)?.qty ?? 0
      expect(i.stock, i.name).toBe(before.get(i.id)! - used(dishes[0]) - 2 * used(dishes[1]))
    }
  })
})

describe("prix d'achat", () => {
  const setCost = (name: string, cost: number | null) => {
    const { id, stock: _stock, sold: _sold, ...rest } = item(name)
    shop.updateItem(db, id, { ...rest, cost })
  }
  test('la vente garde le coût du jour, un article jeté reste un coût', () => {
    expect(sell([{ method: 'carte' }]).lines[0].cost).toBeNull()
    setCost('Savon', 200)
    const sale = sell([{ method: 'carte' }])
    setCost('Savon', 300)
    expect(shop.getSale(db, sale.id).lines[0].cost).toBe(600)
    const lines = [{ lineId: sale.lines[0].id, qty: 1000 }]
    expect(back(sale.id, { lines }).lines[0].cost).toBe(-200)
    expect(back(sale.id, { lines, restock: false }).lines[0].cost).toBe(0)
  })
})

describe('tiroirs-caisses', () => {
  test('chaque tiroir a ses espèces et sa clôture', () => {
    shop.addDrawer(db, 'Terrasse')
    const cashSale = (drawerId?: number) => sell([{ method: 'especes', amount: 1050 }], { drawerId })
    expect(() => cashSale()).toThrow('Choisissez le tiroir')
    cashSale(1)
    cashSale(2)
    cashSale(2)
    expect([cash(1), cash(2)]).toEqual([1050, 2100])
    sell([{ method: 'carte' }])
    expect(() => shop.removeDrawer(db, 2)).toThrow("contient encore de l'argent")
    const { previousId, lastPaymentId } = shop.nextClosing(db, 2)
    shop.closeTill(db, { drawerId: 2, previousId, lastPaymentId, opening: 0, counted: 2100, kept: 0, note: '' }, '', true)
    expect([cash(1), cash(2)]).toEqual([1050, 0])
    shop.removeDrawer(db, 2)
    expect(shop.getDrawers(db)).toHaveLength(1)
    const day = new Date().toISOString().slice(0, 10)
    expect(shop.getClosings(db, day, day)).toMatchObject([{ drawer: 'Terrasse', cash: 2100 }])
    expect(() => shop.removeDrawer(db, 1)).toThrow('au moins un')
  })
})

describe('vente sans connexion', () => {
  const offline = (more = {}) => ({ ref: '3F9C2A10', paidAt: new Date(Date.now() - 3_600_000).toISOString(), seller: 'Koffi', ...more })
  const sold = { name: 'Savon', unit: 'pièce', price: 300, tax: 0 }
  test("elle garde le prix, l'heure et le vendeur du moment, et ne s'enregistre qu'une fois", () => {
    const input = {
      ...base(), payments: [{ method: 'especes', amount: 15000 } as const], offline: offline(), lines: [{ itemId: item('Savon').id, qty: 50000, sold }],
    }
    const sale = shop.pay(db, input, 'Afi')
    expect(sale).toMatchObject({ total: 15000, seller: 'Koffi', offline: '3F9C2A10', paidAt: input.offline.paidAt })
    expect(shop.pay(db, input).number).toBe(sale.number)
    expect(sale.note).toBe('Vente au nom de Koffi, envoyée par Afi. Prix différent du stock : Savon.')
    const honest = { ...input, requestId: randomUUID(), lines: [{ itemId: item('Savon').id, qty: 1000, sold: { ...sold, price: 350 } }] }
    expect(shop.pay(db, honest, 'Koffi').note).toBe('')
    const sentAfter = (hours: number) => {
      const paidAt = new Date(Date.now() - hours * 3_600_000).toISOString()
      return shop.pay(db, { ...honest, requestId: randomUUID(), offline: offline({ paidAt }) }, 'Koffi').note
    }
    expect(sentAfter(15)).toBe('')
    expect(sentAfter(72)).toBe("Envoyée 72 heures après l'heure donnée par l'appareil.")
    expect([sentAfter(-24), sentAfter(24 * 90)]).toEqual(Array(2).fill("Heure de l'appareil fausse, remplacée par celle de l'envoi."))
    // La marchandise est partie : le stock passe sous zéro au lieu de refuser la vente.
    expect(item('Savon').stock).toBe(-15000)
  })
  test("un article supprimé entre-temps, ou une horloge fausse, ne perdent pas la vente", () => {
    const { id } = item('Savon')
    shop.deleteItem(db, id)
    shop.createItem(db, { ...item('Riz'), name: 'Autre', barcode: '' }, 5000)
    const other = item('Autre')
    const sale = shop.pay(db, {
      ...base(), payments: [{ method: 'carte' }], offline: offline({ paidAt: '1999-01-01T00:00:00.000Z' }), lines: [{ itemId: other.id, qty: 1000, sold }],
    })
    expect(sale.lines).toMatchObject([{ name: 'Savon', total: 300 }])
    expect(sale.number.slice(2, 6)).toBe(new Date().toISOString().slice(0, 4))
    expect(item('Autre').stock).toBe(5000)
  })
})

test('une ancienne base garde ses totaux, ses clôtures et ses avoirs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'caisse-'))
  const old = oldBase(join(dir, 'caisse.db'))
  old.prepare('INSERT INTO settings VALUES (1, ?)').run(JSON.stringify(settings))
  old.exec(`
    INSERT INTO items (id, name, category, barcode, price, tax, unit, sellable, tracked, stock, alertAt, active, sold) VALUES
      (1, 'Savon', 'x', '', 350, 0, 'pièce', 1, 1, 10000, 0, 1, 1), (2, 'Riz', 'x', '', 650, 0, 'kg', 1, 1, 10000, 0, 1, 1);
    INSERT INTO sales (id, requestId, kind, number, label, customer, payment, received, total, paidAt, note, issuer, refundOf) VALUES
      (1, 'a', 'facture', 'F-2026-0001', '', '', 'especes', 2000, 1000, '2026-12-20T10:00:00.000Z', '', '{}', NULL),
      (2, 'b', 'facture', 'F-2026-0002', '', '', 'mobile', 350, 350, '2026-12-20T11:00:00.000Z', '', '{}', NULL),
      (3, 'c', 'avoir', 'A-2026-0001', '', '', 'mobile', -350, -350, '2026-12-20T12:00:00.000Z', 'x', '{}', 2),
      (4, 'd', 'facture', 'F-2026-0003', '', '', 'especes', 700, 700, '2026-12-21T10:00:00.000Z', '', '{}', NULL);
    INSERT INTO sale_lines (id, saleId, name, unit, qty, price, tax, total) VALUES
      (1, 1, 'Savon', 'pièce', 1000, 350, 0, 350), (2, 1, 'Riz', 'kg', 1000, 650, 0, 650), (3, 2, 'Savon', 'pièce', 1000, 350, 0, 350),
      (4, 3, 'Savon', 'pièce', -1000, 350, 0, -350), (5, 4, 'Savon', 'pièce', 2000, 350, 0, 700);
    INSERT INTO stock_moves (itemId, qty, stockAfter, reason, note, saleId, createdAt) VALUES
      (1, -1000, 0, 'vente', '', 1, 'x'), (2, -1000, 0, 'vente', '', 1, 'x'), (1, -2000, 0, 'vente', '', 4, 'x');
    INSERT INTO closings (closedAt, lastSaleId, opening, cash, counted, kept, note, seller) VALUES ('2026-12-20T20:00:00.000Z', 3, 0, 1000, 1000, 200, '', '');`)
  old.close()
  // Ouverte deux fois : la conversion ne se refait pas.
  openDb(join(dir, 'caisse.db')).close()
  db = openDb(join(dir, 'caisse.db'))
  expect(shop.getSales(db, '2026-12-20', '2026-12-21').map((s) => [s.number, s.total, s.received, s.payments, s.refundedBy])).toEqual([
    ['F-2026-0003', 700, 700, [{ method: 'especes', amount: 700 }], null],
    ['A-2026-0001', -350, -350, [{ method: 'mobile', amount: -350 }], null],
    ['F-2026-0002', 350, 350, [{ method: 'mobile', amount: 350 }], 'A-2026-0001'],
    ['F-2026-0001', 1000, 2000, [{ method: 'especes', amount: 1000 }], null],
  ])
  expect(shop.nextClosing(db, 1)).toMatchObject({ opening: 200, cash: 700 })
  expect(() => back(2)).toThrow('déjà annulée')
  back(1, { lines: [{ lineId: 1, qty: 1000 }] })
  expect(item('Savon').stock).toBe(11000)
  expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })
  db.close()
  rmSync(dir, { recursive: true })
})
