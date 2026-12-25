import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CommerceSummary, Sale, State } from '../shared/types.ts'
import { openDb } from './db.ts'
import { startTest } from './essai.ts'
import { getSettings } from './shop.ts'

let t: Awaited<ReturnType<typeof startTest>>
let account: string
beforeEach(async () => {
  t = await startTest()
  account = await t.owner('ama@essai.test')
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await t.stop()
})
const call = <T = { error: string }>(method: string, path: string, body?: unknown, cookie = '') =>
  t.call<T>(method, `/commerces${path}`, body, `${account}; ${cookie}`)
async function create(name: string, more = {}) {
  const { id } = (await call<{ id: string }>('POST', '')).body
  const settings = {
    type: 'boutique', name, address: '', phone: '', taxId: '', logo: '', currency: 'XOF', timeZone: 'Africa/Lome', defaultTax: 0, footer: '', ...more,
  }
  expect((await call('PUT', `/${id}/settings`, { settings, examples: true })).status).toBe(200)
  return id
}
const state = async (id: string) => (await call<State>('GET', `/${id}/state`)).body
const sell = async (id: string) => {
  const item = (await state(id)).items.find((i) => i.name === 'Savon')!
  const body = { requestId: randomUUID(), label: '', customer: '', payment: 'carte', received: 0, lines: [{ itemId: item.id, qty: 1000 }], allowShortage: false }
  return (await call<Sale>('POST', `/${id}/sales`, body)).body
}

test('deux commerces ouverts ensemble ne se mélangent pas', async () => {
  const [a, b] = [await create('Boutique A'), await create('Boutique B')]
  const before = await state(b)
  const sale = await sell(a)
  await call('DELETE', `/${a}/items/${(await state(a)).items.find((i) => !i.sold)!.id}`)

  expect(await state(b)).toEqual(before)
  expect((await state(a)).items).toHaveLength(before.items.length - 1)
  // Chacun numérote ses factures.
  expect([sale.number, (await sell(b)).number, (await sell(b)).number].map((n) => n.slice(-4))).toEqual(['0001', '0001', '0002'])
  expect((await call('POST', `/${a}/sales/2/refund`, { requestId: randomUUID(), note: 'x', restock: true })).status).toBe(404)
})

test("le code d'un vendeur n'ouvre que son commerce", async () => {
  const [a, b] = [await create('A'), await create('B')]
  const inA = (await call('POST', `/${a}/sellers`, { name: 'Afi', code: '1234', role: 'gerant' })).setCookie
  await call('POST', `/${b}/sellers`, { name: 'Afi', code: '1234', role: 'gerant' })
  expect(inA).toContain(`Path=/api/commerces/${a};`)
  const cookie = inA.split(';')[0]
  expect((await call('GET', `/${a}/closings/next`, undefined, cookie)).status).toBe(200)
  expect((await call('GET', `/${b}/closings/next`, undefined, cookie)).status).toBe(401)
})

test('un commerce inconnu est introuvable, et aucun fichier ne se crée', async () => {
  for (const id of [randomUUID(), '..%2Fcomptes', 'comptes']) {
    const res = await call(`GET`, `/${id}/state`)
    expect(res, id).toMatchObject({ status: 404, body: { error: 'Commerce introuvable.' } })
  }
  expect((await call('GET', '')).body).toEqual([])
})

test('les commerces sont retrouvés après un redémarrage', async () => {
  const a = await create('Resto', { type: 'restaurant' })
  const { id: b } = (await call<{ id: string }>('POST', '')).body
  await t.restart()
  expect((await call<CommerceSummary[]>('GET', '')).body).toEqual([
    { id: a, name: 'Resto', type: 'restaurant' },
    { id: b, name: '', type: null },
  ])
})

test('la sauvegarde du jour copie chaque base, et un commerce ajouté ensuite', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const [a, lost] = [await create('A'), await create('Perdu')]
  // Fermé puis perdu : la base n'est plus en mémoire.
  await t.restart()
  for (const end of ['', '-wal', '-shm']) rmSync(join(t.dir, 'commerces', `${lost}.db${end}`), { force: true })
  // Un fichier perdu se signale, au lieu d'être remplacé par une base vide.
  expect((await call('GET', `/${lost}/state`)).status).toBe(500)
  expect(existsSync(join(t.dir, 'commerces', `${lost}.db`))).toBe(false)
  t.commerces.backup('2026-12-25')
  const b = await create('B')
  t.commerces.backup('2026-12-25')
  const day = join(t.dir, 'sauvegardes', '2026-12-25')
  expect(readdirSync(join(day, 'commerces')).sort()).toEqual([`${a}.db`, `${b}.db`].sort())
  const copy = openDb(join(day, 'commerces', `${b}.db`))
  expect(getSettings(copy)?.name).toBe('B')
  copy.close()
  expect(existsSync(join(day, 'comptes.db'))).toBe(true)
})

test('le jour et l’année suivent le fuseau horaire du commerce', async () => {
  const [lome, douala] = [await create('Lomé'), await create('Douala', { timeZone: 'Africa/Douala' })]
  vi.useFakeTimers({ now: new Date('2026-12-31T23:30:00Z'), toFake: ['Date'] })
  expect((await sell(lome)).number).toBe('F-2026-0001')
  expect((await sell(douala)).number).toBe('F-2027-0001')
  const count = async (id: string, day: string) => (await call<Sale[]>('GET', `/${id}/sales?from=${day}&to=${day}`)).body.length
  expect([await count(lome, '2026-12-31'), await count(lome, '2027-01-01')]).toEqual([1, 0])
  expect([await count(douala, '2026-12-31'), await count(douala, '2027-01-01')]).toEqual([0, 1])
  const settings = { ...(await state(lome)).settings, timeZone: 'Lune/Mer' }
  expect((await call('PUT', `/${lome}/settings`, { settings, examples: false })).status).toBe(400)
})
