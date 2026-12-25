import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, StatementSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { getMigrations } from 'better-auth/db/migration'
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node'
import express, { type Request, type Response } from 'express'
import { localOnly, onError } from './app.ts'

export type Mail = { to: string; subject: string; text: string }

// Tout ce que Better Auth sait faire d'autre reste fermé.
const ROUTES = [
  'POST /sign-up/email',
  'POST /sign-in/email',
  'POST /sign-out',
  'GET /verify-email',
  'POST /request-password-reset',
  'POST /reset-password',
  'GET /ok',
]
const DAY = 86_400

// shortcut: Better Auth s'en sert pour savoir si une requête renvoie des lignes, à retirer quand Node 22.16 sera le minimum
if (!StatementSync.prototype.columns)
  StatementSync.prototype.columns = function () {
    return /^\s*(select|with|pragma)\b|\breturning\b/i.test(this.sourceSQL) ? [{} as never] : []
  }

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** Clé qui signe les cookies et les liens. Hors des sauvegardes : sans elle, une base copiée n'ouvre aucune session. */
function secretKey(dir: string) {
  const file = join(dir, 'secret.key')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 })
  return readFileSync(file, 'utf8')
}

/** Comptes des propriétaires. `origin` est l'adresse du site, sans barre à la fin. */
export async function openAccounts(dir: string, origin: string, sendMail: (mail: Mail) => void) {
  mkdirSync(dir, { recursive: true })
  const connect = () => {
    const db = new DatabaseSync(join(dir, 'comptes.db'))
    // L'attente sert quand la commande d'invitation écrit pendant que le site tourne.
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 2000;')
    return db
  }
  // Better Auth garde une transaction ouverte pendant une inscription : nos écritures passent par une autre connexion.
  const [db, authDb] = [connect(), connect()]
  db.exec(`CREATE TABLE IF NOT EXISTS invitations (
    email TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    expiresAt TEXT NOT NULL
  ) STRICT`)

  const auth = betterAuth({
    appName: 'Bon Appoint',
    baseURL: origin,
    basePath: '/api/auth',
    trustedOrigins: [origin, origin.replace('localhost', '127.0.0.1')],
    secret: secretKey(dir),
    database: authDb,
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) =>
        sendMail({
          to: user.email,
          subject: 'Changer votre mot de passe',
          text: `Pour choisir un nouveau mot de passe, ouvrez ce lien dans l'heure :\n\n${origin}/mot-de-passe#${token}\n\nVous n'avez rien demandé ? Ignorez ce message, votre mot de passe ne change pas.`,
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: DAY,
      sendVerificationEmail: async ({ user, url }) =>
        sendMail({
          to: user.email,
          subject: 'Confirmez votre adresse',
          text: `Pour ouvrir votre compte Bon Appoint, ouvrez ce lien dans les 24 heures :\n\n${url}`,
        }),
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    rateLimit: {
      enabled: true,
      // En base : redémarrer le serveur ne remet pas les compteurs à zéro.
      storage: 'database',
      customRules: {
        '/sign-in/email': { window: 300, max: 10 },
        '/sign-up/email': { window: 300, max: 10 },
        '/request-password-reset': { window: 900, max: 5 },
        '/reset-password': { window: 300, max: 10 },
      },
    },
    advanced: { cookiePrefix: 'bon-appoint', ipAddress: { ipAddressHeaders: ['x-client-ip'] } },
    hooks: {
      // Avant toute recherche en base : la réponse ne dit pas si l'adresse a déjà un compte.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-up/email') return
        const { email, invitation } = ctx.body ?? {}
        const invited =
          typeof email === 'string' &&
          typeof invitation === 'string' &&
          db
            .prepare('SELECT 1 FROM invitations WHERE email = ? AND hash = ? AND expiresAt > ?')
            .get(email.toLowerCase(), sha256(invitation), new Date().toISOString())
        if (!invited) throw new APIError('FORBIDDEN', { code: 'INVITATION', message: 'Invitation refusée.' })
      }),
    },
  })
  await (await getMigrations(auth.options)).runMigrations()

  const router = express.Router()
  router.use(localOnly, express.json({ limit: '10kb' }), (req, res, next) => {
    if (!ROUTES.includes(`${req.method} ${req.path}`)) return void res.status(404).json({ error: 'Adresse inconnue.' })
    if (req.method === 'POST' && !req.body) return void res.status(400).json({ error: 'Requête illisible.' })
    // Écrase ce que le visiteur aurait envoyé, sinon il changerait d'adresse à chaque essai.
    req.headers['x-client-ip'] = req.ip
    next()
  })
  router.use(toNodeHandler(auth))
  router.use(onError)

  return {
    router,
    /** Numéro du compte connecté, ou null. Prolonge aussi le cookie d'une session encore active. */
    async owner(req: Request, res: Response): Promise<string | null> {
      const { headers, response } = await auth.api.getSession({ headers: fromNodeHeaders(req.headers), returnHeaders: true })
      for (const cookie of headers.getSetCookie()) res.append('Set-Cookie', cookie)
      return response?.user.id ?? null
    },
    /** Vérifie le mot de passe du compte connecté. L'appelant limite le nombre d'essais. */
    async confirm(req: Request, password: string): Promise<boolean> {
      try {
        return (await auth.api.verifyPassword({ body: { password }, headers: fromNodeHeaders(req.headers) })).status
      } catch (err) {
        if (err instanceof APIError && err.body?.code === 'INVALID_PASSWORD') return false
        throw err
      }
    },
    /** Ferme la session de ce navigateur, ici et sur le serveur. */
    async signOut(req: Request, res: Response) {
      const { headers } = await auth.api.signOut({ headers: fromNodeHeaders(req.headers), returnHeaders: true })
      for (const cookie of headers.getSetCookie()) res.append('Set-Cookie', cookie)
    },
    /** Numéro d'un compte dont l'adresse est confirmée, ou null. */
    find(email: string): string | null {
      const user = db.prepare('SELECT id FROM user WHERE email = ? AND emailVerified = 1').get(email.toLowerCase())
      return (user?.id as string) ?? null
    },
    /** Donne le lien d'inscription, valable 7 jours et pour cette adresse seulement. Une nouvelle invitation remplace la précédente. */
    invite(email: string): string {
      const token = randomBytes(24).toString('base64url')
      const expiresAt = new Date(Date.now() + 7 * DAY * 1000).toISOString()
      db.prepare('INSERT OR REPLACE INTO invitations VALUES (?, ?, ?)').run(email.toLowerCase(), sha256(token), expiresAt)
      return `${origin}/inscription#${token}`
    },
    close() {
      db.close()
      authDb.close()
    },
  }
}
