import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CommerceSummary, Sale, State } from '../shared/types.ts'
import { openCommerces } from './commerces.ts'
import { openDb } from './db.ts'
import { getSettings } from './shop.ts'

let dir: string
let commerces: ReturnType<typeof openCommerces>
let server: Server
let base: string

async function start() {
  commerces = openCommerces(dir)
  const app = express().use('/api/commerces', commerces.router)
  await new Promise<void>((ok) => (server = app.listen(0, '127.0.0.1', () => ok())))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/commerces`
}
async function stop() {
  await new Promise((ok) => server.close(ok))
  commerces.close()
}
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'commerces-'))
  await start()
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await stop()
  rmSync(dir, { recursive: true })
})

async function call<T = { error: string }>(method: string, path: string, body?: unknown, cookie = '') {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, cookie: res.headers.get('set-cookie') ?? '', body: (await res.json()) as T }
}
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
  const inA = (await call('POST', `/${a}/sellers`, { name: 'Afi', code: '1234', role: 'gerant' })).cookie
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
  await stop()
  await start()
  expect((await call<CommerceSummary[]>('GET', '')).body).toEqual([
    { id: a, name: 'Resto', type: 'restaurant' },
    { id: b, name: '', type: null },
  ])
})

test('la sauvegarde du jour copie chaque base, et un commerce ajouté ensuite', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const [a, lost] = [await create('A'), await create('Perdu')]
  await stop()
  rmSync(join(dir, 'commerces', `${lost}.db`))
  await start()
  // Un fichier perdu se signale, au lieu d'être remplacé par une base vide.
  expect((await call('GET', `/${lost}/state`)).status).toBe(500)
  expect(existsSync(join(dir, 'commerces', `${lost}.db`))).toBe(false)
  commerces.backup('2026-12-25')
  const b = await create('B')
  commerces.backup('2026-12-25')
  const day = join(dir, 'sauvegardes', '2026-12-25')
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
