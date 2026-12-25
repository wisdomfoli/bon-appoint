import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import express, { type Request, type Response, type Router } from 'express'
import type { CommerceSummary } from '../shared/types.ts'
import { createApi, localOnly, onError } from './app.ts'
import { openDb, type Db } from './db.ts'
import { getSettings, ShopError } from './shop.ts'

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
      ownerId TEXT NOT NULL REFERENCES user
    ) STRICT;
  `)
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
  type Row = { id: string; ownerId: string }
  const rows = () => accounts.prepare('SELECT id, ownerId FROM commerces ORDER BY rowid').all() as Row[]
  const summary = (commerces: Row[]): CommerceSummary[] =>
    commerces.map(({ id }) => {
      const settings = getSettings(find(id).db)
      return { id, name: settings?.name ?? '', type: settings?.type ?? null }
    })
  function create(ownerId: string) {
    const id = randomUUID()
    openDb(fileOf(id)).close()
    accounts.prepare('INSERT INTO commerces VALUES (?, ?, ?)').run(id, new Date().toISOString(), ownerId)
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
  router.use('/:id', (req, res, next) => {
    // Vérifié à chaque appel, et avant que ce numéro venu de l'adresse serve à trouver un fichier.
    if (!accounts.prepare('SELECT 1 FROM commerces WHERE id = ? AND ownerId = ?').get(req.params.id, res.locals.owner))
      throw new ShopError(404, 'Commerce introuvable.')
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
    close() {
      open.forEach(({ db }) => db.close())
      accounts.close()
    },
  }
}
