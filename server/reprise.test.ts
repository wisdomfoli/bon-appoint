import { randomUUID } from 'node:crypto'
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { localZone } from '../shared/dates.ts'
import type { CommerceSummary, Sale, State } from '../shared/types.ts'
import { PASSWORD, startTest } from './essai.ts'

let t: Awaited<ReturnType<typeof startTest>>
let ama: string
let source: string
beforeEach(async () => {
  t = await startTest()
  ama = await t.owner('ama@essai.test')
  source = join(t.dir, 'caisse.db')
})
afterEach(() => t.stop())

const get = async <T>(path: string, cookie = ama) => (await t.call<T>('GET', `/commerces${path}`, undefined, cookie)).body
const list = () => get<CommerceSummary[]>('')
const idOf = (email: string) => t.accounts.find(email)!

/** Une caisse d'avant les comptes : deux ventes, un avoir, un gérant, sans fuseau ni sessions. */
async function oldTill() {
  const kofi = await t.owner('kofi@essai.test')
  const { id } = (await t.call<{ id: string }>('POST', '/commerces', undefined, kofi)).body
  const send = async <T>(method: string, path: string, body: unknown) => {
    const res = await t.call<T>(method, `/commerces/${id}${path}`, body, kofi)
    expect(res.status, path).toBeLessThan(300)
    return res.body
  }
  const settings = {
    type: 'boutique', name: 'ezazozo', address: '', phone: '', taxId: '', logo: '', currency: 'XOF', timeZone: 'Africa/Lome', defaultTax: 0, footer: '',
  }
  await send('PUT', '/settings', { settings, examples: true })
  const item = (await get<State>(`/${id}/state`, kofi)).items.find((i) => i.name === 'Savon')!
  const sell = (qty: number) =>
    send<Sale>('POST', '/sales', {
      requestId: randomUUID(), label: '', customer: 'Afi', payments: [{ method: 'carte' }], lines: [{ itemId: item.id, qty }], allowShortage: false,
    })
  await sell(1000)
  await send('POST', `/sales/${(await sell(2000)).id}/refund`, { requestId: randomUUID(), note: 'x', restock: true })
  await send('POST', '/sellers', { name: 'Afi', code: '1234', role: 'gerant', password: PASSWORD })
  t.commerces.db(id).prepare('VACUUM INTO ?').run(source)
  const db = new DatabaseSync(source)
  db.exec(`DROP TABLE sessions; ALTER TABLE items DROP COLUMN sold;
    UPDATE settings SET json = json_remove(json, '$.timeZone', '$.logo');
    UPDATE sales SET issuer = json_remove(issuer, '$.timeZone', '$.logo')`)
  db.close()
}

test('une base existante arrive dans le compte avec les mêmes ventes, et reste intacte', async () => {
  await oldTill()
  const before = readFileSync(source)
  const { id, counts } = t.commerces.importFile(source, idOf('AMA@essai.test'))
  expect(counts).toMatchObject({ articles: 8, factures: 2, avoirs: 1, vendeurs: 1 })
  expect(readFileSync(source).equals(before)).toBe(true)

  expect(await list()).toMatchObject([{ id, name: 'ezazozo', today: counts['total net'] }])
  // Le code du gérant marche toujours, et la numérotation continue.
  expect((await get<State>(`/${id}/state`)).items).toEqual([])
  const login = await t.call('POST', `/commerces/${id}/login`, { id: 1, code: '1234' }, ama)
  expect(login.status).toBe(200)
  const boss = `${ama}; ${login.cookie}`
  const state = await get<State>(`/${id}/state`, boss)
  expect(state.settings).toMatchObject({ name: 'ezazozo', timeZone: localZone() })
  const body = {
    requestId: randomUUID(), label: '', customer: '', payments: [{ method: 'carte' }],
    lines: [{ itemId: state.items.find((i) => i.name === 'Savon')!.id, qty: 1000 }], allowShortage: false,
  }
  const sale = (await t.call<Sale>('POST', `/commerces/${id}/sales`, body, boss)).body
  expect(sale.number).toMatch(/^F-\d{4}-0003$/)
  // Le fuseau est écrit dans la base : l'heure des anciennes factures ne changera pas chez un hébergeur.
  const zones = t.commerces.db(id).prepare("SELECT DISTINCT json_extract(issuer, '$.timeZone') AS zone FROM sales").all()
  expect(zones).toEqual([{ zone: localZone() }])
})

test("la même base ne s'importe pas deux fois, sauf après avoir archivé la première", async () => {
  await oldTill()
  const { id } = t.commerces.importFile(source, idOf('ama@essai.test'))
  expect(() => t.commerces.importFile(source, idOf('ama@essai.test'))).toThrow('déjà')
  expect(await list()).toHaveLength(1)
  await t.call('POST', `/commerces/${id}/archive`, { password: PASSWORD }, ama)
  t.commerces.importFile(source, idOf('ama@essai.test'))
  expect(await list()).toHaveLength(2)
})

test('un mauvais fichier est refusé sans rien laisser', async () => {
  const files = () => readdirSync(join(t.dir, 'commerces'))
  const owner = idOf('ama@essai.test')
  const missing = join(t.dir, 'absente.db')
  expect(() => t.commerces.importFile(missing, owner)).toThrow('introuvable')
  expect(readdirSync(t.dir)).not.toContain('absente.db')

  writeFileSync(source, 'ceci n’est pas une base')
  expect(() => t.commerces.importFile(source, owner)).toThrow('pas une base')
  copyFileSync(join(t.dir, 'comptes.db'), source)
  expect(() => t.commerces.importFile(source, owner)).toThrow('pas une base')

  expect(files()).toEqual([])
  expect(await list()).toEqual([])
})

test("un compte inconnu ou dont l'adresse n'est pas confirmée ne reçoit rien", async () => {
  expect(t.accounts.find('personne@essai.test')).toBeNull()
  const email = 'yao@essai.test'
  const invitation = t.accounts.invite(email).split('#')[1]
  await t.call('POST', '/auth/sign-up/email', { name: email, email, password: PASSWORD, invitation })
  expect(t.accounts.find(email)).toBeNull()
})
