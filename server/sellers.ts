import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Role, Seller } from '../shared/types.ts'
import { transaction, type Db } from './db.ts'
import { ShopError } from './shop.ts'

const hash = (code: string, salt = randomBytes(16)) => `${salt.toString('hex')}:${scryptSync(code, salt, 32).toString('hex')}`

export const getSellers = (db: Db) => db.prepare('SELECT id, name, role FROM sellers ORDER BY name').all() as Seller[]

function checkName(db: Db, name: string) {
  const same = (s: Seller) => s.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr')
  if (getSellers(db).some(same)) throw new ShopError(409, `« ${name} » existe déjà.`)
}

/** Le premier inscrit est forcément gérant : sinon plus personne ne pourrait ouvrir les réglages. */
export function addSeller(db: Db, name: string, code: string, role: Role): number {
  checkName(db, name)
  const first = !getSellers(db).length
  const { lastInsertRowid } = db
    .prepare('INSERT INTO sellers (name, role, hash) VALUES (?, ?, ?)')
    .run(name, first ? 'gerant' : role, hash(code))
  return Number(lastInsertRowid)
}

export function changeCode(db: Db, id: number, code: string) {
  if (!db.prepare('UPDATE sellers SET hash = ? WHERE id = ?').run(hash(code), id).changes)
    throw new ShopError(404, 'Vendeur introuvable.')
}

export function removeSeller(db: Db, id: number) {
  transaction(db, () => {
    db.prepare('DELETE FROM sellers WHERE id = ?').run(id)
    const left = getSellers(db)
    if (left.length && !left.some((s) => s.role === 'gerant'))
      throw new ShopError(409, 'Il faut garder au moins un gérant tant qu’il reste des vendeurs.')
  })
}

/** Sessions en mémoire : redémarrer la caisse redemande le code. */
export function createSessions(db: Db) {
  const open = new Map<string, number>()
  const failures = new Map<number, { count: number; until: number }>()

  const start = (id: number) => {
    const token = randomBytes(32).toString('hex')
    open.set(token, id)
    return token
  }
  return {
    start,
    find: (token: string) => getSellers(db).find((s) => s.id === open.get(token)) ?? null,
    stop: (token: string) => void open.delete(token),
    stopAll: (id: number) => open.forEach((seller, token) => seller === id && open.delete(token)),
    login(id: number, code: string) {
      const failed = failures.get(id) ?? { count: 0, until: 0 }
      if (failed.until > Date.now()) throw new ShopError(429, 'Trop de codes faux. Attendez une minute.')
      const row = db.prepare('SELECT hash FROM sellers WHERE id = ?').get(id) as { hash: string } | undefined
      const known = row?.hash ?? hash('')
      const given = hash(code, Buffer.from(known.split(':')[0], 'hex'))
      if (!row || !timingSafeEqual(Buffer.from(known), Buffer.from(given))) {
        const count = failed.count + 1
        failures.set(id, count >= 5 ? { count: 0, until: Date.now() + 60_000 } : { count, until: 0 })
        throw new ShopError(403, 'Code faux.')
      }
      failures.delete(id)
      return start(id)
    },
  }
}
