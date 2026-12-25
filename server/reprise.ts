import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { localZone } from '../shared/dates.ts'
import { openDb, type Db } from './db.ts'
import { getSettings, ShopError } from './shop.ts'

const NOT_A_TILL = "Ce fichier n'est pas une base Bon Appoint configurée. Si vous l'avez copié à la main, prenez plutôt une sauvegarde."

function isTill(db: Db) {
  try {
    return db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' && !!getSettings(db)
  } catch {
    return false
  }
}

/** Ce qui doit être identique avant et après. Les bases les plus anciennes n'ont ni photos, ni vendeurs, ni clôtures. */
function inventory(db: Db) {
  const value = (table: string, what = 'count(*)', where = '1') =>
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
      ? Number(db.prepare(`SELECT coalesce(${what}, 0) AS n FROM ${table} WHERE ${where}`).get()!.n)
      : 0
  return {
    articles: value('items'),
    'stock total': value('items', 'sum(stock)'),
    'mouvements de stock': value('stock_moves'),
    factures: value('sales', 'count(*)', "kind = 'facture'"),
    avoirs: value('sales', 'count(*)', "kind = 'avoir'"),
    'lignes de facture': value('sale_lines'),
    'total net': value('sales', 'sum(total)'),
    'commandes ouvertes': value('orders'),
    clôtures: value('closings'),
    vendeurs: value('sellers'),
    photos: value('photos'),
  }
}
export type Inventory = ReturnType<typeof inventory>

/** Copie une base existante, ouverte en lecture seule, vers `target`, puis la met à la version actuelle. */
export function copyTill(source: string, target: string): Inventory {
  // Même en lecture seule, le message de SQLite pour un fichier absent n'aide personne.
  if (!existsSync(source)) throw new ShopError(400, `Fichier introuvable : ${source}`)
  const old = new DatabaseSync(source, { readOnly: true })
  let before: Inventory
  try {
    if (!isTill(old)) throw new ShopError(400, NOT_A_TILL)
    before = inventory(old)
    old.prepare('VACUUM INTO ?').run(target)
  } finally {
    old.close()
  }
  const db = openDb(target)
  try {
    if (JSON.stringify(inventory(db)) !== JSON.stringify(before))
      throw new ShopError(409, "La copie diffère de l'original : une vente a sans doute eu lieu pendant la copie. Arrêtez l'ancienne caisse et recommencez.")
    // Sans fuseau écrit, l'heure des anciennes factures suivrait celui de l'hébergeur.
    for (const [table, column] of [['settings', 'json'], ['sales', 'issuer']])
      db.prepare(
        `UPDATE ${table} SET ${column} = json_set(${column}, '$.timeZone', ?) WHERE json_extract(${column}, '$.timeZone') IS NULL`,
      ).run(localZone())
    db.exec('DELETE FROM sessions')
  } finally {
    db.close()
  }
  return before
}
