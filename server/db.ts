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
      image TEXT NOT NULL DEFAULT '',
      barcode TEXT NOT NULL,
      price INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      unit TEXT NOT NULL,
      sellable INTEGER NOT NULL,
      tracked INTEGER NOT NULL,
      stock INTEGER NOT NULL DEFAULT 0,
      alertAt INTEGER NOT NULL,
      active INTEGER NOT NULL,
      sold INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data BLOB NOT NULL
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
      createdAt TEXT NOT NULL,
      discount TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE TABLE IF NOT EXISTS order_lines (
      orderId INTEGER NOT NULL REFERENCES orders ON DELETE CASCADE,
      itemId INTEGER NOT NULL REFERENCES items,
      qty INTEGER NOT NULL CHECK (qty > 0),
      discount TEXT NOT NULL DEFAULT '',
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
      refundOf INTEGER UNIQUE REFERENCES sales,
      seller TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sale_lines (
      id INTEGER PRIMARY KEY,
      saleId INTEGER NOT NULL REFERENCES sales,
      name TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty INTEGER NOT NULL,
      price INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL,
      discount INTEGER NOT NULL DEFAULT 0,
      share INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sellers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('vendeur', 'gerant')),
      hash TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY,
      sellerId INTEGER NOT NULL,
      expiresAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS closings (
      id INTEGER PRIMARY KEY,
      closedAt TEXT NOT NULL,
      lastSaleId INTEGER NOT NULL,
      opening INTEGER NOT NULL,
      cash INTEGER NOT NULL,
      counted INTEGER NOT NULL,
      kept INTEGER NOT NULL,
      note TEXT NOT NULL,
      seller TEXT NOT NULL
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
    CREATE INDEX IF NOT EXISTS sales_paid ON sales (paidAt);
  `)
  // Bases créées par une version plus ancienne.
  const missing = (column: string, table = 'items') =>
    !db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column)
  for (const [table, column, type] of [
    ['orders', 'discount', "TEXT NOT NULL DEFAULT ''"],
    ['order_lines', 'discount', "TEXT NOT NULL DEFAULT ''"],
    ['sales', 'seller', "TEXT NOT NULL DEFAULT ''"],
    ['sale_lines', 'discount', 'INTEGER NOT NULL DEFAULT 0'],
    ['sale_lines', 'share', 'INTEGER NOT NULL DEFAULT 0'],
  ])
    if (missing(column, table)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  if (missing('image')) db.exec("ALTER TABLE items ADD COLUMN image TEXT NOT NULL DEFAULT ''")
  if (missing('sold'))
    transaction(db, () =>
      db.exec(`ALTER TABLE items ADD COLUMN sold INTEGER NOT NULL DEFAULT 0;
        UPDATE items SET sold = 1 WHERE name IN (SELECT name FROM sale_lines)
          OR id IN (SELECT itemId FROM stock_moves WHERE saleId IS NOT NULL)`),
    )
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
