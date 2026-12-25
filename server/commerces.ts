import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import express, { type Request, type Response, type Router } from 'express'
import type { CommerceSummary } from '../shared/types.ts'
import { createApi, localOnly, onError, sendCopy } from './app.ts'
import { openDb, type Db } from './db.ts'
import { getSettings, ShopError, todayTotal } from './shop.ts'

const MAX_PER_ACCOUNT = 20
const KEPT_AFTER_ARCHIVE = 30 * 86_400_000

/**
 * Une base par commerce : aucune requête ne peut mélanger les ventes de deux commerces.
 * `owner` donne le numéro du compte connecté, ou null.
 */
export function openCommerces(dir: string, owner: (req: Request, res: Response) => Promise<string | null>) {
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
  const fileOf = (id: string) => join(files, `${id}.db`)

  // shortcut: chaque base ouverte le reste, à fermer après un temps sans visite quand il y aura des centaines de commerces
  const open = new Map<string, { db: Db; api: Router }>()
  function find(id: string) {
    const known = open.get(id)
    if (known) return known
    // SQLite créerait une base vide à la place d'un fichier perdu.
    if (!existsSync(fileOf(id))) throw new Error(`Base du commerce absente : ${fileOf(id)}`)
    const db = openDb(fileOf(id))
    const commerce = { db, api: createApi(db) }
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
  function create(ownerId: string) {
    if (rows().filter((c) => c.ownerId === ownerId).length >= MAX_PER_ACCOUNT)
      throw new ShopError(409, `Un compte peut avoir ${MAX_PER_ACCOUNT} commerces au plus, archivés compris.`)
    const id = randomUUID()
    openDb(fileOf(id)).close()
    accounts.prepare('INSERT INTO commerces (id, createdAt, ownerId) VALUES (?, ?, ?)').run(id, new Date().toISOString(), ownerId)
    return id
  }

  const router = express.Router()
  router.use(localOnly, async (req, res, next) => {
    res.locals.owner = await owner(req, res)
    if (res.locals.owner) next()
    else res.status(401).json({ error: 'Connectez-vous à votre compte.', compte: true })
  })
  router.get('/', (_req, res) => void res.json(summary(rows().filter((c) => c.ownerId === res.locals.owner))))
  router.post('/', (_req, res) => void res.status(201).json({ id: create(res.locals.owner) }))
  // Vérifié à chaque appel, et avant que ce numéro venu de l'adresse serve à trouver un fichier.
  router.use('/:id', (req, res, next) => {
    res.locals.commerce = accounts
      .prepare('SELECT archivedAt FROM commerces WHERE id = ? AND ownerId = ?')
      .get(req.params.id, res.locals.owner)
    if (!res.locals.commerce) throw new ShopError(404, 'Commerce introuvable.')
    next()
  })
  router.post('/:id/archive', (req, res) => {
    accounts.prepare('UPDATE commerces SET archivedAt = ? WHERE id = ? AND archivedAt IS NULL').run(new Date().toISOString(), req.params.id)
    res.json({})
  })
  router.post('/:id/restore', (req, res) => {
    accounts.prepare('UPDATE commerces SET archivedAt = NULL WHERE id = ?').run(req.params.id)
    res.json({})
  })
  // Pour le propriétaire : sans code vendeur, et encore possible une fois le commerce archivé.
  router.get('/:id/export', (req, res, next) => sendCopy(find(req.params.id).db, res, next))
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
        for (const suffix of ['', '-wal', '-shm']) rmSync(fileOf(c.id) + suffix, { force: true })
      }
    },
    close() {
      open.forEach(({ db }) => db.close())
      accounts.close()
    },
  }
}
