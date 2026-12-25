// Code du gérant oublié : retire tous les vendeurs, la caisse s'ouvre alors sans code. Les ventes ne changent pas.
import { join, resolve } from 'node:path'
import { openDb } from './db.ts'

const db = openDb(join(resolve(process.env.CAISSE_DATA ?? 'data'), 'caisse.db'))
const { changes } = db.prepare('DELETE FROM sellers').run()
db.close()
console.log(`${changes} vendeur(s) retiré(s). Rechargez la caisse, puis recréez les codes dans Réglages.`)
