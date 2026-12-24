import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import { createApi } from './app.ts'
import { openDb } from './db.ts'

const dir = resolve(process.env.CAISSE_DATA ?? 'data')
const port = Number(process.env.PORT ?? 4300)
const backups = join(dir, 'sauvegardes')
mkdirSync(backups, { recursive: true })
const db = openDb(join(dir, 'caisse.db'))

// shortcut: les copies restent sur le même disque, à dupliquer ailleurs dès que la caisse sert pour de vrai
function backupToday() {
  const file = join(backups, `caisse-${new Date().toLocaleDateString('sv')}.db`)
  if (existsSync(file)) return
  try {
    db.prepare('VACUUM INTO ?').run(file)
  } catch (err) {
    console.error('Sauvegarde du jour impossible :', err)
  }
}
backupToday()
setInterval(backupToday, 3_600_000)

const app = express()
if (process.env.NODE_ENV === 'production') {
  // Servi en http sur localhost : pas de passage forcé en https.
  app.use(helmet({ strictTransportSecurity: false, contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }))
  app.use('/api', createApi(db))
  app.use(express.static('dist'))
} else {
  app.use('/api', createApi(db))
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true } })
  app.use(vite.middlewares)
}

app.listen(port, '127.0.0.1', (err) => {
  if (err) throw err
  console.log(`Caisse ouverte sur http://localhost:${port}`)
})
