import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Device, State } from '../shared/types.ts'
import { PASSWORD, startTest } from './essai.ts'

let t: Awaited<ReturnType<typeof startTest>>
let ama: string
let shop: string
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  t = await startTest()
  ama = await t.owner('ama@essai.test')
  shop = await create()
})
afterEach(async () => {
  vi.useRealTimers()
  await t.stop()
  vi.restoreAllMocks()
})

async function create() {
  const { id } = (await t.call<{ id: string }>('POST', '/commerces', {}, ama)).body
  const settings = { type: 'boutique', name: 'Boutique', address: '', phone: '', taxId: '', logo: '', currency: 'XOF', timeZone: 'Africa/Lome', defaultTax: 0, footer: '' }
  await t.call('PUT', `/commerces/${id}/settings`, { settings, examples: true }, ama)
  return `/commerces/${id}`
}
const newCode = async (of = shop, cookie = ama) => (await t.call<{ code: string }>('POST', `${of}/devices/code`, {}, cookie)).body.code
const link = (code: string, cookie = '', headers = {}) =>
  t.call<{ id: string; error: string }>('POST', '/commerces/appareil', { code, name: 'Tablette' }, cookie, headers)
const state = async (cookie: string) => (await t.call<State>('GET', `${shop}/state`, undefined, cookie)).body
const devices = async () => (await t.call<Device[]>('GET', `${shop}/devices`, undefined, ama)).body
const SALES = '/sales?from=2026-01-01&to=2030-12-31'

test('un code relie un appareil à un seul commerce, une seule fois', async () => {
  const other = await create()
  const code = await newCode()
  expect(code).toMatch(/^[A-Z]{8}$/)
  // Tapé comme il est affiché, en minuscules et avec un espace.
  const linked = await link(`${code.slice(0, 4)} ${code.slice(4)}`.toLowerCase())
  expect(linked).toMatchObject({ status: 201, body: { id: shop.split('/')[2] } })
  expect(linked.setCookie).toMatch(/appareil=[0-9a-f]{64}; Max-Age=\d+; Path=\/api\/commerces; .*HttpOnly; SameSite=Strict/)
  expect((await link(code)).status).toBe(403)

  expect((await t.call('GET', `${shop}/state`, undefined, linked.cookie)).status).toBe(200)
  expect((await t.call('GET', `${other}/state`, undefined, linked.cookie)).status).toBe(404)
  // La page d'accueil l'envoie vers sa caisse, sans rien montrer du compte.
  expect(await t.call('GET', '/commerces', undefined, linked.cookie)).toMatchObject({ status: 401, body: { commerce: shop.split('/')[2] } })
  expect((await t.call('POST', '/commerces', {}, linked.cookie)).status).toBe(401)
  for (const action of ['archive', 'restore', 'export'])
    expect((await t.call('POST', `${shop}/${action}`, { password: PASSWORD }, linked.cookie)).status, action).toBe(403)
})

test('un code expire après 10 minutes, et un nouveau remplace le précédent', async () => {
  const [old, code] = [await newCode(), await newCode()]
  expect((await link(old)).status).toBe(403)
  vi.useFakeTimers({ now: Date.now() + 10 * 60_000 + 1000, toFake: ['Date'] })
  expect((await link(code)).status).toBe(403)
  expect((await link(await newCode())).status).toBe(201)
})

test("les essais de code d'appareil sont limités, même en changeant les en-têtes", async () => {
  const code = await newCode()
  const statuses = []
  for (let i = 0; i < 10; i++) statuses.push((await link('BCDFGHJK', '', { 'x-forwarded-for': `10.0.0.${i}` })).status)
  expect(statuses).toEqual(Array(10).fill(403))
  expect((await link(code)).status).toBe(429)
  expect(await devices()).toEqual([])
})

test("relier un appareil y ferme la session du compte, et l'ancien lien", async () => {
  const other = await create()
  const [first, code] = [await link(await newCode()), await newCode(other)]
  const session = (await t.call('POST', '/auth/sign-in/email', { email: 'ama@essai.test', password: PASSWORD })).cookie
  expect((await link(code, `${session}; ${first.cookie}`)).status).toBe(201)
  expect((await t.call('GET', '/commerces', undefined, session)).status).toBe(401)
  expect(await devices()).toEqual([])
  // Les autres sessions du compte restent ouvertes.
  expect((await t.call('GET', '/commerces', undefined, ama)).status).toBe(200)
})

test("un appareil retiré est bloqué à l'appel suivant, même avec un vendeur connecté", async () => {
  const [a, b] = [(await link(await newCode())).cookie, (await link(await newCode())).cookie]
  const boss = (await t.call('POST', `${shop}/sellers`, { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD }, ama)).cookie
  const list = (await t.call<Device[]>('GET', `${shop}/devices`, undefined, `${ama}; ${boss}`)).body
  expect(list).toMatchObject([{ name: 'Tablette', current: false }, { name: 'Tablette', current: false }])
  const { sellers } = await state(a)
  const seller = (await t.call('POST', `${shop}/login`, { id: sellers[0].id, code: '1234' }, a)).cookie
  expect((await t.call('GET', `${shop}/closings/next?drawerId=1`, undefined, `${a}; ${seller}`)).status).toBe(200)

  expect((await t.call('DELETE', `${shop}/devices/${list[0].id}`, undefined, `${b}; ${boss}`)).status).toBe(200)
  for (const path of ['/state', '/closings/next', '/photos/1'])
    expect(await t.call('GET', shop + path, undefined, `${a}; ${seller}`), path).toMatchObject({ status: 401, body: { appareil: true } })
  expect((await t.call('GET', `${shop}/state`, undefined, b)).status).toBe(200)
  // Retirer un appareil d'un autre commerce ne marche pas.
  const other = await create()
  expect((await t.call('DELETE', `${other}/devices/${list[1].id}`, undefined, ama)).status).toBe(404)
  expect((await t.call('GET', `${shop}/state`, undefined, b)).status).toBe(200)
})

test("sans vendeur enregistré, un appareil vend mais n'a jamais les droits d'un gérant", async () => {
  const tablet = (await link(await newCode())).cookie
  const { items, device } = await state(tablet)
  expect(device).toBe(true)
  const item = items.find((i) => i.sellable && !i.recipe.length)!
  const sale = { requestId: randomUUID(), label: '', customer: '', payments: [{ method: 'carte' }], lines: [{ itemId: item.id, qty: 1000 }], allowShortage: true }
  expect((await t.call('POST', `${shop}/sales`, sale, tablet)).status).toBe(200)
  expect((await t.call('GET', shop + SALES, undefined, tablet)).status).toBe(200)
  for (const [method, path] of [
    ['POST', '/sellers'], ['PUT', '/settings'], ['GET', '/backup'], ['POST', '/items'], ['PUT', '/items/1'], ['DELETE', '/items/1'],
    ['POST', '/stock'], ['POST', '/sales/1/refund'], ['GET', '/devices'], ['POST', '/devices/code'], ['DELETE', '/devices/1'],
  ])
    expect((await t.call(method, shop + path, method === 'GET' ? undefined : {}, tablet)).status, path).toBe(403)
})

test('la session du vendeur survit à un redémarrage et finit après 16 heures', async () => {
  await t.call('POST', `${shop}/sellers`, { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD }, ama)
  const [{ id }] = (await state(ama)).sellers
  const seller = (await t.call('POST', `${shop}/login`, { id, code: '1234' }, ama)).cookie
  await t.restart()
  expect((await state(`${ama}; ${seller}`)).me?.name).toBe('Afi')
  vi.useFakeTimers({ now: Date.now() + 16 * 3_600_000 + 1000, toFake: ['Date'] })
  expect((await state(`${ama}; ${seller}`)).me).toBeNull()
})

test('le propriétaire entre dans une caisse verrouillée avec son mot de passe, pas un appareil', async () => {
  const tablet = (await link(await newCode())).cookie
  await t.call('POST', `${shop}/sellers`, { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD }, ama)
  expect((await t.call('POST', `${shop}/login`, { password: 'pas-le-bon-mot' }, ama)).status).toBe(403)
  expect((await t.call('POST', `${shop}/login`, { password: PASSWORD }, tablet)).status).toBe(403)
  const { cookie } = await t.call('POST', `${shop}/login`, { password: PASSWORD }, ama)
  expect((await state(`${ama}; ${cookie}`)).me).toEqual({ id: 0, name: 'Propriétaire', role: 'gerant' })
  // Compte déconnecté sur un appareil relié : cette session ne donne plus rien.
  expect((await state(`${tablet}; ${cookie}`)).me).toBeNull()
})

test('télécharger et archiver demandent le mot de passe, et les essais sont limités', async () => {
  // Sans vendeur, aucun code gérant ne protège la sauvegarde des réglages.
  expect((await t.call('GET', `${shop}/backup`, undefined, ama)).status).toBe(403)
  // Se créer un code gérant pour contourner le mot de passe ne marche pas non plus.
  const boss = { name: 'Afi', code: '1234', role: 'gerant' }
  expect((await t.call('POST', `${shop}/sellers`, boss, ama)).status).toBe(400)
  expect((await t.call('POST', `${shop}/sellers`, { ...boss, password: 'pas-le-bon-mot' }, ama)).status).toBe(403)
  expect((await state(ama)).sellers).toEqual([])
  for (const body of [{}, { password: '' }, { password: { $ne: '' } }])
    expect((await t.call('POST', `${shop}/export`, body, ama)).status).toBe(400)
  expect(await t.call('POST', `${shop}/archive`, { password: 'pas-le-bon-mot' }, ama)).toMatchObject({ status: 403, body: { error: 'Mot de passe faux.' } })
  expect((await t.call('GET', `${shop}/state`, undefined, ama)).status).toBe(200)
  expect((await t.call<string>('POST', `${shop}/export`, { password: PASSWORD }, ama)).body.slice(0, 15)).toBe('SQLite format 3')
  // Envoyés ensemble : le compteur ne se laisse pas dépasser.
  const tries = await Promise.all(Array.from({ length: 12 }, () => t.call('POST', `${shop}/archive`, { password: 'pas-le-bon-mot' }, ama)))
  expect(tries.map((r) => r.status).sort()).toEqual([...Array(10).fill(403), 429, 429])
  expect((await t.call('POST', `${shop}/archive`, { password: PASSWORD }, ama)).status).toBe(429)
})
