import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import express, { type Router } from 'express'
import type { CommerceSummary } from '../shared/types.ts'
import { createApi, localOnly, onError } from './app.ts'
import { openDb, type Db } from './db.ts'
import { getSettings, ShopError } from './shop.ts'

/** Une base par commerce : aucune requête ne peut mélanger les ventes de deux commerces. */
export function openCommerces(dir: string) {
  const files = join(dir, 'commerces')
  mkdirSync(files, { recursive: true })
  const accounts = new DatabaseSync(join(dir, 'comptes.db'))
  accounts.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS commerces (
      id TEXT PRIMARY KEY,
      createdAt TEXT NOT NULL
    ) STRICT;
  `)
  const fileOf = (id: string) => join(files, `${id}.db`)

  // shortcut: chaque base ouverte le reste, à fermer après un temps sans visite quand il y aura des centaines de commerces
  const open = new Map<string, { db: Db; api: Router }>()
  function find(id: string) {
    const known = open.get(id)
    if (known) return known
    // Le numéro vient de l'adresse : il doit être inscrit avant de servir à trouver un fichier.
    if (!accounts.prepare('SELECT 1 FROM commerces WHERE id = ?').get(id)) throw new ShopError(404, 'Commerce introuvable.')
    // SQLite créerait une base vide à la place d'un fichier perdu.
    if (!existsSync(fileOf(id))) throw new Error(`Base du commerce absente : ${fileOf(id)}`)
    const db = openDb(fileOf(id))
    const commerce = { db, api: createApi(db) }
    open.set(id, commerce)
    return commerce
  }
  const ids = () => (accounts.prepare('SELECT id FROM commerces ORDER BY rowid').all() as { id: string }[]).map((c) => c.id)
  const list = (): CommerceSummary[] =>
    ids().map((id) => {
      const settings = getSettings(find(id).db)
      return { id, name: settings?.name ?? '', type: settings?.type ?? null }
    })
  function create() {
    const id = randomUUID()
    openDb(fileOf(id)).close()
    accounts.prepare('INSERT INTO commerces VALUES (?, ?)').run(id, new Date().toISOString())
    return id
  }

  const router = express.Router()
  router.use(localOnly)
  router.get('/', (_req, res) => void res.json(list()))
  router.post('/', (_req, res) => void res.status(201).json({ id: create() }))
  router.use('/:id', (req, res, next) => find(req.params.id).api(req, res, next))
  router.use(onError)

  return {
    router,
    list,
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
      for (const id of ids()) copy(join(target, 'commerces', `${id}.db`), () => find(id).db)
    },
    close() {
      open.forEach(({ db }) => db.close())
      accounts.close()
    },
  }
}
