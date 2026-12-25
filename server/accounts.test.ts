import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { CommerceSummary } from '../shared/types.ts'
import { PASSWORD, startTest } from './essai.ts'

let t: Awaited<ReturnType<typeof startTest>>
beforeEach(async () => {
  // Better Auth écrit chaque refus dans la console.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  t = await startTest()
})
afterEach(async () => {
  vi.useRealTimers()
  await t.stop()
  vi.restoreAllMocks()
})

const token = (email: string) => t.accounts.invite(email).split('#')[1]
const signUp = (email: string, invitation?: unknown, password = PASSWORD) =>
  t.call<{ code: string }>('POST', '/auth/sign-up/email', { name: email, email, password, invitation })
const signIn = (email: string, password = PASSWORD) => t.call<{ code: string }>('POST', '/auth/sign-in/email', { email, password })

test("sans invitation à son adresse, personne ne s'inscrit", async () => {
  const invitation = token('ama@essai.test')
  for (const wrong of [undefined, '', 'x', { $ne: '' }, token('kofi@essai.test')])
    expect(await signUp('ama@essai.test', wrong)).toMatchObject({ status: 403, body: { code: 'INVITATION' } })
  // Une adresse inscrite répond comme une inconnue.
  await t.owner('afi@essai.test')
  expect(await signUp('afi@essai.test', 'x')).toMatchObject({ status: 403, body: { code: 'INVITATION' } })

  vi.useFakeTimers({ now: Date.now() + 8 * 86_400_000, toFake: ['Date'] })
  expect((await signUp('ama@essai.test', invitation)).status).toBe(403)
  expect(t.mails.filter((m) => m.to === 'ama@essai.test')).toEqual([])
})

test("l'adresse doit être confirmée avant la première connexion", async () => {
  expect((await signUp('Ama@Essai.test', token('AMA@essai.test'))).status).toBe(200)
  const first = await signIn('ama@essai.test')
  expect(first).toMatchObject({ status: 403, cookie: '', body: { code: 'EMAIL_NOT_VERIFIED' } })
  // Se connecter renvoie un lien neuf.
  expect(t.mails).toHaveLength(2)
  const verify = t.link('ama@essai.test').replace('/api', '')
  const confirmed = await t.call('GET', verify)
  expect([confirmed.status, confirmed.location]).toEqual([302, '/'])
  expect(confirmed.setCookie).toMatch(/HttpOnly/i)
  expect(confirmed.setCookie).toMatch(/SameSite=Lax/i)
  expect((await t.call('GET', '/commerces', undefined, confirmed.cookie)).status).toBe(200)
  // Le lien ne reconnecte pas une deuxième fois.
  expect((await t.call('GET', verify)).cookie).toBe('')
  expect((await signIn('ama@essai.test', 'autre-mot-de-passe')).status).toBe(401)
  expect((await signIn('ama@essai.test')).status).toBe(200)
})

test('mot de passe oublié : lien à usage unique, et les autres appareils sont déconnectés', async () => {
  const old = await t.owner('ama@essai.test')
  const ask = (email: string) => t.call('POST', '/auth/request-password-reset', { email })
  const [known, unknown] = [await ask('ama@essai.test'), await ask('inconnu@essai.test')]
  expect(unknown.body).toEqual(known.body)
  expect(t.mails.some((m) => m.to === 'inconnu@essai.test')).toBe(false)

  const url = t.link('ama@essai.test')
  expect(url).toMatch(/^\/mot-de-passe#/)
  const reset = (newPassword: string) => t.call<{ code: string }>('POST', '/auth/reset-password', { token: url.split('#')[1], newPassword })
  expect((await reset('court')).body.code).toBe('PASSWORD_TOO_SHORT')
  expect((await reset('nouveau-mot-de-passe')).status).toBe(200)
  expect((await reset('encore-un-autre')).body.code).toBe('INVALID_TOKEN')

  expect((await t.call('GET', '/commerces', undefined, old)).status).toBe(401)
  expect((await signIn('ama@essai.test')).status).toBe(401)
  expect((await signIn('ama@essai.test', 'nouveau-mot-de-passe')).status).toBe(200)
})

test('la déconnexion ferme la session sur le serveur', async () => {
  const cookie = await t.owner('ama@essai.test')
  expect((await t.call('POST', '/auth/sign-out', {}, cookie)).status).toBe(200)
  expect((await t.call('GET', '/commerces', undefined, cookie)).status).toBe(401)
})

test('les essais de mot de passe sont limités, même en changeant les en-têtes ou en redémarrant', async () => {
  await t.owner('ama@essai.test')
  const attempt = (i: number) =>
    t.call('POST', '/auth/sign-in/email', { email: 'ama@essai.test', password: `faux-${i}-faux` }, '', {
      'x-forwarded-for': `10.0.0.${i}`,
      'x-client-ip': `10.0.1.${i}`,
    })
  const statuses = []
  for (let i = 0; i < 11; i++) statuses.push((await attempt(i)).status)
  expect(statuses).toEqual([...Array(10).fill(401), 429])
  await t.restart()
  expect((await signIn('ama@essai.test')).status).toBe(429)
})

test("seules les adresses utiles de Better Auth répondent, et seulement depuis l'application", async () => {
  const cookie = await t.owner('ama@essai.test')
  for (const path of ['/update-user', '/change-email', '/delete-user', '/sign-in/social', '/sign-in/email/', '/list-sessions'])
    expect((await t.call('POST', `/auth${path}`, {}, cookie)).status, path).toBe(404)
  expect((await t.call('GET', '/auth/ok')).status).toBe(200)
  const body = { email: 'ama@essai.test', password: PASSWORD }
  expect((await t.call('POST', '/auth/sign-in/email', body, '', { origin: 'https://ailleurs.example' })).status).toBe(403)
  expect((await t.call('POST', '/auth/sign-in/email', { ...body, password: 'x'.repeat(20_000) })).body).toEqual({ error: 'Requête illisible.' })
  expect((await t.call('POST', '/auth/sign-in/email', body, '', { 'content-type': 'text/plain' })).status).toBe(400)
})

// Chaque adresse de l'API d'un commerce, avec un corps vide : le refus doit venir avant tout le reste.
const ROUTES = [
  'GET /state', 'GET /photos/1', 'POST /login', 'POST /logout', 'POST /sellers', 'PUT /sellers/1/code', 'DELETE /sellers/1',
  'PUT /settings', 'GET /backup', 'POST /items', 'PUT /items/1', 'DELETE /items/1', 'GET /items/1/moves', 'POST /stock',
  'POST /orders', 'DELETE /orders/1', 'GET /sales?from=2026-01-01&to=2026-12-31', 'POST /sales', 'POST /sales/1/refund',
  'GET /closings?from=2026-01-01&to=2026-12-31', 'GET /closings/next', 'POST /closings',
  'POST /customers/1/payments', 'GET /repayments?from=2026-01-01&to=2026-12-31', 'POST /drawers', 'PUT /drawers/1', 'DELETE /drawers/1',
  'GET /devices', 'POST /devices/code', 'DELETE /devices/1',
]

test("chaque adresse d'un commerce est fermée sans connexion et avec le compte d'un autre", async () => {
  const [ama, kofi] = [await t.owner('ama@essai.test'), await t.owner('kofi@essai.test')]
  const { id } = (await t.call<{ id: string }>('POST', '/commerces', {}, ama)).body
  // Ouvert par sa propriétaire : le commerce est déjà en mémoire quand l'autre compte essaie.
  expect((await t.call('GET', `/commerces/${id}/state`, undefined, ama)).status).toBe(200)

  for (const route of [...ROUTES, 'POST /archive', 'POST /restore', 'POST /export', 'GET ', 'POST ']) {
    const [method, path] = route.split(' ')
    const body = method === 'GET' ? undefined : {}
    const target = path ? `/commerces/${id}${path}` : '/commerces'
    expect(await t.call(method, target, body), route).toMatchObject({ status: 401, body: { compte: true } })
    if (path) expect(await t.call(method, target, body, kofi), route).toMatchObject({ status: 404, body: { error: 'Commerce introuvable.' } })
  }
  expect((await t.call('GET', '/commerces', undefined, kofi)).body).toEqual([])
  expect((await t.call<CommerceSummary[]>('GET', '/commerces', undefined, ama)).body).toMatchObject([{ id, erasedAt: null }])
  expect((await t.call('GET', `/commerces/${randomUUID()}/state`, undefined, ama)).status).toBe(404)
})

test('la liste des adresses testées suit celle du serveur', async () => {
  const { createApi } = await import('./app.ts')
  const { openDevices } = await import('./devices.ts')
  const { openDb } = await import('./db.ts')
  type Layer = { route?: { path: string; methods: Record<string, boolean> } }
  const served = (createApi(openDb(':memory:'), 'x', openDevices(openDb(':memory:'))).stack as unknown as Layer[]).flatMap(({ route }) =>
    route ? Object.keys(route.methods).map((m) => `${m.toUpperCase()} ${route.path.replace(':id', '1')}`) : [],
  )
  expect(ROUTES.map((r) => r.split('?')[0]).sort()).toEqual(served.sort())
})
