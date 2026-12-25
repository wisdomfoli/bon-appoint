import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import { openAccounts } from './accounts.ts'
import { localOnly } from './app.ts'
import { openCommerces } from './commerces.ts'
import { printMail } from './courrier.ts'

const production = process.argv.includes('--production')
if (production) process.env.NODE_ENV = 'production'

const dir = resolve(process.env.CAISSE_DATA ?? 'data')
const port = Number(process.env.PORT ?? 4300)
const accounts = await openAccounts(dir, `http://localhost:${port}`, printMail)
const commerces = openCommerces(dir, accounts)

// shortcut: ces copies restent sur le même disque, à remplacer par une copie chez un autre fournisseur au lot 6
const upkeep = () => {
  commerces.backup(new Date().toLocaleDateString('sv'))
  commerces.eraseExpired()
}
upkeep()
setInterval(upkeep, 3_600_000)

const app = express()
const server = createServer(app)
if (production) {
  // Servi en http sur localhost : pas de passage forcé en https.
  app.use(helmet({ strictTransportSecurity: false, contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }))
  app.use('/api/auth', accounts.router)
  app.use('/api/commerces', commerces.router)
  app.use(express.static('dist'))
  app.get(['/commerces/:id', '/inscription', '/mot-de-passe', '/appareil', '/connexion'], (_req, res) => res.sendFile('index.html', { root: 'dist' }))
} else {
  app.use('/api/auth', accounts.router)
  app.use('/api/commerces', commerces.router)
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
