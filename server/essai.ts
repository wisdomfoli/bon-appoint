// Serveur complet sur un port libre et un dossier jetable, pour les tests.
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { openAccounts, type Mail } from './accounts.ts'
import { openCommerces } from './commerces.ts'

export const PASSWORD = 'mangue-verte-42'

/** Base vide telle que la créait la version d'avant les paiements partagés. */
export function oldBase(file: string) {
  const db = new DatabaseSync(file)
  db.exec(readFileSync(new URL('ancienne-base.sql', import.meta.url), 'utf8'))
  return db
}

export async function startTest() {
  const dir = mkdtempSync(join(tmpdir(), 'commerces-'))
  const mails: Mail[] = []
  const app = express()
  const server = createServer(app)
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const open = async () => {
    const accounts = await openAccounts(dir, origin, (mail) => void mails.push(mail))
    return { accounts, commerces: openCommerces(dir, accounts) }
  }
  let parts = await open()
  app.use('/api/auth', (req, res, next) => parts.accounts.router(req, res, next))
  app.use('/api/commerces', (req, res, next) => parts.commerces.router(req, res, next))
  const closeParts = () => {
    parts.commerces.close()
    parts.accounts.close()
  }

  async function call<T = { error: string }>(method: string, path: string, body?: unknown, cookie = '', headers = {}) {
    const res = await fetch(`${origin}/api${path}`, {
      method,
      redirect: 'manual',
      headers: { 'content-type': 'application/json', origin, cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    const cookies = res.headers.getSetCookie()
    return {
      status: res.status,
      location: res.headers.get('location'),
      setCookie: cookies.join('\n'),
      cookie: cookies.map((c) => c.split(';')[0]).join('; '),
      body: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as T,
    }
  }
  /** Lien reçu dans le dernier message envoyé à cette adresse. */
  const link = (email: string) => {
    const url = mails.findLast((m) => m.to === email)?.text.match(/http\S+/)?.[0]
    if (!url) throw new Error(`Aucun message pour ${email}`)
    return url.replace(origin, '')
  }
  /** Suit tout le chemin : invitation, inscription, confirmation. Donne le cookie du compte. */
  async function owner(email: string) {
    const invitation = parts.accounts.invite(email).split('#')[1]
    await call('POST', '/auth/sign-up/email', { name: email, email, password: PASSWORD, invitation })
    return (await call('GET', link(email).replace('/api', ''))).cookie
  }

  return {
    dir, origin, mails, call, link, owner,
    get accounts() { return parts.accounts },
    get commerces() { return parts.commerces },
    async restart() {
      closeParts()
      parts = await open()
    },
    async stop() {
      server.closeAllConnections()
      await new Promise((ok) => server.close(ok))
      closeParts()
      rmSync(dir, { recursive: true })
    },
  }
}
