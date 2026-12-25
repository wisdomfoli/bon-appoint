import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CommerceSummary, Sale, State } from '../shared/types.ts'
import { openDb } from './db.ts'
import { PASSWORD, startTest } from './essai.ts'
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
  const body = { requestId: randomUUID(), label: '', customer: '', payments: [{ method: 'carte' }], lines: [{ itemId: item.id, qty: 1000 }], allowShortage: false }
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
  const inA = (await call('POST', `/${a}/sellers`, { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD })).setCookie
  await call('POST', `/${b}/sellers`, { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD })
  expect(inA).toContain(`Path=/api/commerces/${a};`)
  const cookie = inA.split(';')[0]
  expect((await call('GET', `/${a}/closings/next?drawerId=1`, undefined, cookie)).status).toBe(200)
  expect((await call('GET', `/${b}/closings/next?drawerId=1`, undefined, cookie)).status).toBe(401)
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
    { id: a, name: 'Resto', type: 'restaurant', currency: 'XOF', today: 0, erasedAt: null },
    { id: b, name: '', type: null, currency: 'XOF', today: 0, erasedAt: null },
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

const list = async () => (await call<CommerceSummary[]>('GET', '')).body
const files = (id: string) => readdirSync(join(t.dir, 'commerces')).filter((f) => f.startsWith(id))

test('le total du jour déduit les avoirs et suit le jour de chaque commerce', async () => {
  const [lome, douala] = [await create('Lomé'), await create('Douala', { timeZone: 'Africa/Douala', currency: 'XAF' })]
  vi.useFakeTimers({ now: new Date('2026-12-24T22:30:00Z'), toFake: ['Date'] })
  const [sale] = [await sell(lome), await sell(douala)]
  const totals = async () => (await list()).map((c) => [c.currency, c.today])
  expect(sale.total).toBeGreaterThan(0)
  expect(await totals()).toEqual([['XOF', sale.total], ['XAF', sale.total]])
  // Il est passé minuit à Douala, pas à Lomé.
  vi.setSystemTime(new Date('2026-12-24T23:30:00Z'))
  expect(await totals()).toEqual([['XOF', sale.total], ['XAF', 0]])
  await call('POST', `/${lome}/sales/${sale.id}/refund`, { requestId: randomUUID(), note: 'x', restock: true })
  expect(await totals()).toEqual([['XOF', 0], ['XAF', 0]])
})

test('un commerce archivé ne vend plus, se rétablit, puis s’efface après 30 jours', async () => {
  const [a, b] = [await create('A'), await create('B')]
  const sale = await sell(a)
  // Une connexion dure 30 jours : elle expire aussi quand l'horloge avance.
  const again = async () => {
    account = (await t.call('POST', '/auth/sign-in/email', { email: 'ama@essai.test', password: PASSWORD })).cookie
  }
  vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z'), toFake: ['Date'] })
  expect((await call('POST', `/${a}/archive`, { password: PASSWORD })).status).toBe(200)
  expect((await list())[0]).toMatchObject({ id: a, name: 'A', erasedAt: '2027-01-24T10:00:00.000Z' })
  expect((await call('GET', `/${a}/state`)).status).toBe(410)
  expect((await call('POST', `/${a}/sales`, {})).status).toBe(410)
  // Archiver une deuxième fois ne repousse pas la date.
  vi.setSystemTime(new Date('2027-01-24T09:59:00Z'))
  await call('POST', `/${a}/archive`, { password: PASSWORD })
  t.commerces.eraseExpired()
  await again()
  expect((await call('POST', `/${a}/restore`, {})).status).toBe(200)
  expect((await list())[0].erasedAt).toBeNull()
  expect((await call<Sale[]>('GET', `/${a}/sales?from=2026-01-01&to=2027-12-31`)).body.map((s) => s.number)).toEqual([sale.number])

  // Un appareil encore autorisé n'empêche pas l'effacement.
  await t.call('POST', '/commerces/appareil', { code: (await call<{ code: string }>('POST', `/${a}/devices/code`, {})).body.code, name: 'x' })
  await call('POST', `/${a}/archive`, { password: PASSWORD })
  vi.setSystemTime(new Date('2027-02-23T09:58:00Z'))
  await again()
  t.commerces.eraseExpired()
  expect(await list()).toHaveLength(2)
  vi.setSystemTime(new Date('2027-02-23T10:00:00Z'))
  t.commerces.eraseExpired()
  expect((await list()).map((c) => c.id)).toEqual([b])
  expect([files(a), files(b).length > 0]).toEqual([[], true])
  expect((await call('POST', `/${a}/restore`, {})).status).toBe(404)
  expect((await call('GET', `/${b}/state`)).status).toBe(200)
})

test('le propriétaire télécharge son commerce, même archivé ou protégé par un code vendeur', async () => {
  const a = await create('A')
  await call('POST', `/${a}/sellers`, { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD })
  await call('POST', `/${a}/archive`, { password: PASSWORD })
  const res = await call<string>('POST', `/${a}/export`, { password: PASSWORD })
  expect([res.status, res.body.slice(0, 15)]).toEqual([200, 'SQLite format 3'])
})

test('un compte a 20 commerces au plus, archivés compris', async () => {
  const { id } = (await call<{ id: string }>('POST', '')).body
  await call('POST', `/${id}/archive`, { password: PASSWORD })
  for (let i = 1; i < 20; i++) expect((await call('POST', '')).status).toBe(201)
  expect((await call('POST', '')).status).toBe(409)
  const other = await t.owner('kofi@essai.test')
  expect((await t.call('POST', '/commerces', {}, other)).status).toBe(201)
})

test('une liste de commerces créée avant l’archivage s’ouvre et garde ses commerces', async () => {
  const a = await create('A')
  const db = new DatabaseSync(join(t.dir, 'comptes.db'))
  db.exec('ALTER TABLE commerces DROP COLUMN archivedAt')
  db.close()
  await t.restart()
  expect((await list()).map((c) => [c.id, c.erasedAt])).toEqual([[a, null]])
})
