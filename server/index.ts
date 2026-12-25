import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import { createApi, localOnly } from './app.ts'
import { openDb } from './db.ts'

const production = process.argv.includes('--production')
if (production) process.env.NODE_ENV = 'production'

const dir = resolve(process.env.CAISSE_DATA ?? 'data')
const port = Number(process.env.PORT ?? 4300)
const backups = join(dir, 'sauvegardes')
mkdirSync(backups, { recursive: true })
const db = openDb(join(dir, 'caisse.db'))

// shortcut: ces copies restent sur le même disque ; pour une copie ailleurs, bouton « Télécharger une sauvegarde » des Réglages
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
const server = createServer(app)
if (production) {
  // Servi en http sur localhost : pas de passage forcé en https.
  app.use(helmet({ strictTransportSecurity: false, contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }))
  app.use('/api', createApi(db))
  app.use(express.static('dist'))
} else {
  app.use('/api', createApi(db))
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({
    server: {
      middlewareMode: true,
      // Sans ce serveur, Vite ouvre son WebSocket sur toutes les interfaces réseau.
      ws: { server },
      // Vite sert tout le dossier du projet : la base de la caisse doit rester illisible.
      fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '*.db', '*.db-*'] },
    },
  })
  app.use(localOnly, vite.middlewares)
}

server.listen(port, '127.0.0.1', () => {
  const url = `http://localhost:${port}`
  console.log(`Bon Appoint est ouvert sur ${url}`)
  if (process.argv.includes('--ouvrir')) {
    const opener = { darwin: 'open', win32: 'explorer' }[process.platform as string] ?? 'xdg-open'
    spawn(opener, [url], { stdio: 'ignore' }).on('error', () => {})
  }
})
