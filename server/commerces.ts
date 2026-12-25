import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import express, { type Request, type RequestHandler, type Response, type Router } from 'express'
import { z } from 'zod'
import type { CommerceSummary } from '../shared/types.ts'
import { createApi, localOnly, onError, sendCopy } from './app.ts'
import { openDb, type Db } from './db.ts'
import { openDevices } from './devices.ts'
import { copyTill, type Inventory } from './reprise.ts'
import { getSettings, ShopError, todayTotal } from './shop.ts'

const MAX_PER_ACCOUNT = 20
const KEPT_AFTER_ARCHIVE = 30 * 86_400_000
// Les navigateurs ne gardent pas un cookie plus longtemps. Il est renouvelé à l'usage.
const DEVICE_COOKIE = { httpOnly: true, sameSite: 'strict', path: '/api/commerces', maxAge: 400 * 86_400_000 } as const

const password = z.string({ error: 'Donnez votre mot de passe.' }).min(1, 'Donnez votre mot de passe.').max(128)
const linkBody = z.object({
  code: z.string().max(20),
  name: z.string().trim().min(1, "Donnez un nom à l'appareil.").max(40),
})

/** Dix essais en cinq minutes par clé, comptés avant la vérification : des essais simultanés comptent aussi. */
// shortcut: compteur en mémoire, remis à zéro au redémarrage, à mettre en base s'il y a un jour plusieurs serveurs
function createLimit() {
  const tries = new Map<string, { count: number; until: number }>()
  return {
    take(key: string) {
      tries.forEach(({ until }, k) => until <= Date.now() && tries.delete(k))
      const entry = tries.get(key) ?? { count: 0, until: Date.now() + 300_000 }
      if (entry.count >= 10) throw new ShopError(429, "Trop d'essais. Attendez quelques minutes.")
      tries.set(key, { ...entry, count: entry.count + 1 })
    },
    clear: (key: string) => void tries.delete(key),
  }
}

type Accounts = {
  /** Numéro du compte connecté, ou null. */
  owner: (req: Request, res: Response) => Promise<string | null>
  confirm: (req: Request, password: string) => Promise<boolean>
  signOut: (req: Request, res: Response) => Promise<void>
}

/** Une base par commerce : aucune requête ne peut mélanger les ventes de deux commerces. */
export function openCommerces(dir: string, users: Accounts) {
  const files = join(dir, 'commerces')
  mkdirSync(files, { recursive: true })
  const accounts = new DatabaseSync(join(dir, 'comptes.db'))
  accounts.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 2000;
    CREATE TABLE IF NOT EXISTS commerces (
      id TEXT PRIMARY KEY,
      createdAt TEXT NOT NULL,
      ownerId TEXT NOT NULL REFERENCES user,
      archivedAt TEXT
    ) STRICT;
  `)
  if (!accounts.prepare("SELECT 1 FROM pragma_table_info('commerces') WHERE name = 'archivedAt'").get())
    accounts.exec('ALTER TABLE commerces ADD COLUMN archivedAt TEXT')
  const devices = openDevices(accounts)
  const fileOf = (id: string) => join(files, `${id}.db`)

  // shortcut: chaque base ouverte le reste, à fermer après un temps sans visite quand il y aura des centaines de commerces
  const open = new Map<string, { db: Db; api: Router }>()
  function find(id: string) {
    const known = open.get(id)
    if (known) return known
    // SQLite créerait une base vide à la place d'un fichier perdu.
    if (!existsSync(fileOf(id))) throw new Error(`Base du commerce absente : ${fileOf(id)}`)
    const db = openDb(fileOf(id))
    const commerce = { db, api: createApi(db, id, devices) }
    open.set(id, commerce)
    return commerce
  }
  type Row = { id: string; ownerId: string; archivedAt: string | null }
  const rows = () => accounts.prepare('SELECT id, ownerId, archivedAt FROM commerces ORDER BY rowid').all() as Row[]
  const erasedAt = ({ archivedAt }: Row) => archivedAt && new Date(Date.parse(archivedAt) + KEPT_AFTER_ARCHIVE).toISOString()
  const summary = (commerces: Row[]): CommerceSummary[] =>
    commerces.map((c) => {
      const { db } = find(c.id)
      const { name = '', type = null, currency = 'XOF' } = getSettings(db) ?? {}
      return { id: c.id, name, type, currency, today: todayTotal(db), erasedAt: erasedAt(c) }
    })
  const removeFiles = (id: string) => ['', '-wal', '-shm'].forEach((suffix) => rmSync(fileOf(id) + suffix, { force: true }))
  function create(ownerId: string, fill = (file: string) => openDb(file).close()) {
    if (rows().filter((c) => c.ownerId === ownerId).length >= MAX_PER_ACCOUNT)
      throw new ShopError(409, `Un compte peut avoir ${MAX_PER_ACCOUNT} commerces au plus, archivés compris.`)
    const id = randomUUID()
    try {
      fill(fileOf(id))
    } catch (err) {
      removeFiles(id)
      throw err
    }
    accounts.prepare('INSERT INTO commerces (id, createdAt, ownerId) VALUES (?, ?, ?)').run(id, new Date().toISOString(), ownerId)
    return id
  }

  // Chaque vente a un numéro d'envoi unique : deux bases qui ont la même première vente sont la même caisse.
  const firstSale = (db: Db) => db.prepare('SELECT requestId FROM sales ORDER BY id LIMIT 1').get()?.requestId

  const deviceToken = (req: Request) => req.headers.cookie?.match(/(?:^|; )appareil=([0-9a-f]{64})/)?.[1] ?? ''
  const [linkTries, passwordTries] = [createLimit(), createLimit()]
  const json = express.json({ limit: '10kb' })
  async function confirm(req: Request, res: Response, given: unknown) {
    const value = password.parse(given)
    passwordTries.take(res.locals.owner)
    if (!(await users.confirm(req, value))) throw new ShopError(403, 'Mot de passe faux.')
    passwordTries.clear(res.locals.owner)
  }
  const confirmed: RequestHandler = async (req, res, next) => {
    await confirm(req, res, req.body?.password)
    next()
  }

  const router = express.Router()
  router.use(localOnly)
  // Le seul appel possible sans compte ni appareil : échanger un code contre l'accès à un commerce.
  router.post('/appareil', json, async (req, res) => {
    linkTries.take(req.ip ?? '')
    const { code, name } = linkBody.parse(req.body)
    const { commerceId, token } = devices.link(code, name)
    const previous = devices.find(deviceToken(req))
    if (previous) devices.remove(previous.commerceId, previous.id)
    // Sinon le vendeur garderait sur cet appareil l'accès à tout le compte.
    await users.signOut(req, res)
    res.cookie('appareil', token, DEVICE_COOKIE).status(201).json({ id: commerceId })
  })

  router.use(async (req, res, next) => {
    res.locals.owner = await users.owner(req, res)
    res.locals.linked = devices.find(deviceToken(req))
    next()
  })
  const signedOut = (res: Response) => res.status(401).json({ error: 'Connectez-vous à votre compte.', compte: true })
  const account: RequestHandler = (_req, res, next) => {
    if (res.locals.owner) next()
    // La page d'accueil d'un appareil autorisé est sa caisse.
    else if (res.locals.linked) res.status(401).json({ error: "Cet appareil n'ouvre que sa caisse.", commerce: res.locals.linked.commerceId })
    else signedOut(res)
  }
  router.get('/', account, (_req, res) => void res.json(summary(rows().filter((c) => c.ownerId === res.locals.owner))))
  router.post('/', account, (_req, res) => void res.status(201).json({ id: create(res.locals.owner) }))

  // Vérifié à chaque appel, et avant que ce numéro venu de l'adresse serve à trouver un fichier.
  router.use('/:id', (req, res, next) => {
    const { owner, linked } = res.locals
    const commerce = accounts.prepare('SELECT id, ownerId, archivedAt FROM commerces WHERE id = ?').get(req.params.id)
    if (owner && commerce?.ownerId === owner) {
      res.locals.confirm = (given: unknown) => confirm(req, res, given)
    } else if (commerce && linked?.commerceId === req.params.id) {
      res.locals.device = linked.id
      if (devices.seen(linked)) res.cookie('appareil', deviceToken(req), DEVICE_COOKIE)
    } else if (owner || linked) throw new ShopError(404, 'Commerce introuvable.')
    else if (deviceToken(req)) return void res.status(401).json({ error: "Cet appareil n'est plus autorisé.", appareil: true })
    else return void signedOut(res)
    res.locals.commerce = commerce
    next()
  })
  router.post(['/:id/archive', '/:id/restore', '/:id/export'], json, (_req, res, next) => {
    if (res.locals.device) throw new ShopError(403, 'Réservé au propriétaire.')
    next()
  })
  router.post('/:id/archive', confirmed, (_req, res) => {
    accounts.prepare('UPDATE commerces SET archivedAt = ? WHERE id = ? AND archivedAt IS NULL').run(new Date().toISOString(), res.locals.commerce.id)
    res.json({})
  })
  router.post('/:id/restore', (req, res) => {
    accounts.prepare('UPDATE commerces SET archivedAt = NULL WHERE id = ?').run(req.params.id)
    res.json({})
  })
  // Pour le propriétaire : sans code vendeur, et encore possible une fois le commerce archivé.
  router.post('/:id/export', confirmed, (_req, res, next) => sendCopy(find(res.locals.commerce.id).db, res, next))
  router.use('/:id', (req, res, next) => {
    if (res.locals.commerce.archivedAt) throw new ShopError(410, 'Ce commerce est archivé. Rétablissez-le depuis « Mes commerces ».')
    find(req.params.id).api(req, res, next)
  })
  router.use(onError)

  return {
    router,
    /** Commerces de tous les comptes, pour les commandes du terminal. */
    list: () => summary(rows()),
    db: (id: string) => find(id).db,
    /** Ajoute au compte la copie d'une base existante, et donne ce qu'elle contient. */
    importFile(source: string, ownerId: string) {
      let counts!: Inventory
      const id = create(ownerId, (file) => {
        counts = copyTill(source, file)
        const copy = openDb(file)
        const first = firstSale(copy)
        copy.close()
        const twin = first && rows().some((c) => c.ownerId === ownerId && !c.archivedAt && firstSale(find(c.id).db) === first)
        if (twin) throw new ShopError(409, "Cette caisse est déjà dans ce compte. Archivez-la d'abord pour l'importer de nouveau.")
      })
      return { id, counts }
    },
    /** Copie du jour de chaque base. Une base en panne n'empêche pas de copier les autres. */
    backup(day: string) {
      const target = join(dir, 'sauvegardes', day)
      mkdirSync(join(target, 'commerces'), { recursive: true })
      const copy = (file: string, db: () => Db) => {
        if (existsSync(file)) return
        try {
          db().prepare('VACUUM INTO ?').run(file)
        } catch (err) {
          console.error(`Sauvegarde impossible : ${file}`, err)
        }
      }
      copy(join(target, 'comptes.db'), () => accounts)
      for (const { id } of rows()) copy(join(target, 'commerces', `${id}.db`), () => find(id).db)
    },
    /** Efface les commerces archivés depuis plus de 30 jours. Les copies déjà faites dans `sauvegardes` restent. */
    eraseExpired() {
      const now = new Date().toISOString()
      for (const c of rows()) {
        const end = erasedAt(c)
        if (!end || end > now) continue
        accounts.prepare('DELETE FROM commerces WHERE id = ?').run(c.id)
        open.get(c.id)?.db.close()
        open.delete(c.id)
        removeFiles(c.id)
      }
    },
    close() {
      open.forEach(({ db }) => db.close())
      accounts.close()
    },
  }
}
