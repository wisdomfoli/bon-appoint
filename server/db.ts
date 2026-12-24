import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

export function openDb(path: string): Db {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      barcode TEXT NOT NULL,
      price INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      unit TEXT NOT NULL,
      sellable INTEGER NOT NULL,
      tracked INTEGER NOT NULL,
      stock INTEGER NOT NULL DEFAULT 0,
      alertAt INTEGER NOT NULL,
      active INTEGER NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS items_barcode ON items (barcode) WHERE barcode <> '' AND active = 1;
    CREATE TABLE IF NOT EXISTS recipes (
      itemId INTEGER NOT NULL REFERENCES items,
      ingredientId INTEGER NOT NULL REFERENCES items,
      qty INTEGER NOT NULL CHECK (qty > 0),
      PRIMARY KEY (itemId, ingredientId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL,
      createdAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS order_lines (
      orderId INTEGER NOT NULL REFERENCES orders ON DELETE CASCADE,
      itemId INTEGER NOT NULL REFERENCES items,
      qty INTEGER NOT NULL CHECK (qty > 0),
      PRIMARY KEY (orderId, itemId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY,
      requestId TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('facture', 'avoir')),
      number TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      customer TEXT NOT NULL,
      payment TEXT NOT NULL,
      received INTEGER NOT NULL,
      total INTEGER NOT NULL,
      paidAt TEXT NOT NULL,
      note TEXT NOT NULL,
      issuer TEXT NOT NULL,
      refundOf INTEGER UNIQUE REFERENCES sales
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sale_lines (
      id INTEGER PRIMARY KEY,
      saleId INTEGER NOT NULL REFERENCES sales,
      name TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty INTEGER NOT NULL,
      price INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS stock_moves (
      id INTEGER PRIMARY KEY,
      itemId INTEGER NOT NULL REFERENCES items,
      qty INTEGER NOT NULL,
      stockAfter INTEGER NOT NULL,
      reason TEXT NOT NULL,
      note TEXT NOT NULL,
      saleId INTEGER REFERENCES sales,
      createdAt TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS stock_moves_item ON stock_moves (itemId, id);
    CREATE INDEX IF NOT EXISTS sale_lines_sale ON sale_lines (saleId);
  `)
  return db
}

export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
