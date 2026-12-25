import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { Db } from './db.ts'
import { ShopError } from './shop.ts'

const CODE_LIFE = 10 * 60_000
const SEEN_EVERY = 3_600_000
// Sans voyelle ni lettre qui ressemble à un chiffre : le code se recopie sans erreur et ne forme aucun mot.
const LETTERS = 'BCDFGHJKMNPQRSTVWXZ'
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

type Row = { id: number; commerceId: string; name: string; seenAt: string }
export type Devices = ReturnType<typeof openDevices>

/** Appareils autorisés, chacun pour un seul commerce. La base ne garde que l'empreinte des codes et des clés. */
export function openDevices(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      commerceId TEXT NOT NULL REFERENCES commerces ON DELETE CASCADE,
      name TEXT NOT NULL,
      hash TEXT NOT NULL UNIQUE,
      seenAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS device_codes (
      commerceId TEXT PRIMARY KEY REFERENCES commerces ON DELETE CASCADE,
      hash TEXT NOT NULL,
      expiresAt TEXT NOT NULL
    ) STRICT;
  `)
  const now = () => new Date().toISOString()
  return {
    /** Code à taper sur l'appareil. Il remplace le précédent du même commerce. */
    newCode(commerceId: string) {
      const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
      const expiresAt = new Date(Date.now() + CODE_LIFE).toISOString()
      db.prepare('INSERT OR REPLACE INTO device_codes VALUES (?, ?, ?)').run(commerceId, sha256(code), expiresAt)
      return { code, expiresAt }
    },
    /** Échange un code contre une clé, gardée par l'appareil. */
    link(code: string, name: string) {
      const used = db
        .prepare('DELETE FROM device_codes WHERE hash = ? AND expiresAt > ? RETURNING commerceId')
        .get(sha256(code.toUpperCase().replace(/[^A-Z]/g, '')), now()) as { commerceId: string } | undefined
      if (!used) throw new ShopError(403, "Ce code est faux ou n'est plus valable. Demandez-en un autre.")
      const token = randomBytes(32).toString('hex')
      db.prepare('INSERT INTO devices (commerceId, name, hash, seenAt) VALUES (?, ?, ?, ?)').run(used.commerceId, name, sha256(token), now())
      return { commerceId: used.commerceId, token }
    },
    find: (token: string) =>
      db.prepare('SELECT id, commerceId, name, seenAt FROM devices WHERE hash = ?').get(sha256(token)) as Row | undefined,
    /** Note le passage de l'appareil, une fois par heure au plus. Vrai quand c'est noté. */
    seen({ id, seenAt }: Row) {
      if (Date.now() - Date.parse(seenAt) < SEEN_EVERY) return false
      db.prepare('UPDATE devices SET seenAt = ? WHERE id = ?').run(now(), id)
      return true
    },
    list: (commerceId: string) =>
      db.prepare('SELECT id, name, seenAt FROM devices WHERE commerceId = ? ORDER BY id').all(commerceId) as Omit<Row, 'commerceId'>[],
    remove(commerceId: string, id: number) {
      if (!db.prepare('DELETE FROM devices WHERE id = ? AND commerceId = ?').run(id, commerceId).changes)
        throw new ShopError(404, 'Appareil introuvable.')
    },
  }
}
