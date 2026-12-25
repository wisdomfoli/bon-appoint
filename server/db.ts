import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

const SALES = `(
      id INTEGER PRIMARY KEY,
      requestId TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('facture', 'avoir')),
      number TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      customer TEXT NOT NULL,
      received INTEGER NOT NULL,
      total INTEGER NOT NULL,
      paidAt TEXT NOT NULL,
      note TEXT NOT NULL,
      issuer TEXT NOT NULL,
      refundOf INTEGER REFERENCES sales,
      seller TEXT NOT NULL DEFAULT '',
      offline TEXT NOT NULL DEFAULT ''
    ) STRICT`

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
      sold INTEGER NOT NULL DEFAULT 0,
      cost INTEGER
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
    CREATE TABLE IF NOT EXISTS sales ${SALES};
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
      share INTEGER NOT NULL DEFAULT 0,
      cost INTEGER,
      lineOf INTEGER REFERENCES sale_lines
    ) STRICT;
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS drawers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    -- Une part d'une vente ou d'un avoir, ou, sans vente, le remboursement d'un crédit.
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      saleId INTEGER REFERENCES sales,
      customerId INTEGER REFERENCES customers,
      drawerId INTEGER REFERENCES drawers,
      method TEXT NOT NULL,
      amount INTEGER NOT NULL,
      paidAt TEXT NOT NULL,
      seller TEXT NOT NULL,
      requestId TEXT UNIQUE,
      CHECK (saleId IS NOT NULL OR customerId IS NOT NULL)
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
      lastPaymentId INTEGER NOT NULL,
      opening INTEGER NOT NULL,
      cash INTEGER NOT NULL,
      counted INTEGER NOT NULL,
      kept INTEGER NOT NULL,
      note TEXT NOT NULL,
      seller TEXT NOT NULL,
      drawerId INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS stock_moves (
      id INTEGER PRIMARY KEY,
      itemId INTEGER NOT NULL REFERENCES items,
      qty INTEGER NOT NULL,
      stockAfter INTEGER NOT NULL,
      reason TEXT NOT NULL,
      note TEXT NOT NULL,
      saleId INTEGER REFERENCES sales,
      createdAt TEXT NOT NULL,
      lineId INTEGER REFERENCES sale_lines
    ) STRICT;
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
    ['sale_lines', 'cost', 'INTEGER'],
    ['sale_lines', 'lineOf', 'INTEGER REFERENCES sale_lines'],
    ['stock_moves', 'lineId', 'INTEGER REFERENCES sale_lines'],
    ['closings', 'drawerId', 'INTEGER NOT NULL DEFAULT 1'],
    ['items', 'cost', 'INTEGER'],
  ])
    if (missing(column, table)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  if (missing('image')) db.exec("ALTER TABLE items ADD COLUMN image TEXT NOT NULL DEFAULT ''")
  if (missing('sold'))
    transaction(db, () =>
      db.exec(`ALTER TABLE items ADD COLUMN sold INTEGER NOT NULL DEFAULT 0;
        UPDATE items SET sold = 1 WHERE name IN (SELECT name FROM sale_lines)
          OR id IN (SELECT itemId FROM stock_moves WHERE saleId IS NOT NULL)`),
    )
  if (!missing('lastSaleId', 'closings')) db.exec('ALTER TABLE closings RENAME COLUMN lastSaleId TO lastPaymentId')
  if (!missing('lastSaleId', 'closings')) db.exec('ALTER TABLE closings RENAME COLUMN lastSaleId TO lastPaymentId')
  if (!missing('payment', 'sales')) splitPayments(db)
  db.exec(`
    INSERT INTO drawers (name) SELECT 'Caisse principale' WHERE NOT EXISTS (SELECT 1 FROM drawers);
    CREATE INDEX IF NOT EXISTS stock_moves_item ON stock_moves (itemId, id);
    CREATE INDEX IF NOT EXISTS sale_lines_sale ON sale_lines (saleId);
    CREATE INDEX IF NOT EXISTS sale_lines_of ON sale_lines (lineOf);
    CREATE INDEX IF NOT EXISTS sales_paid ON sales (paidAt);
    CREATE INDEX IF NOT EXISTS sales_refund ON sales (refundOf);
    CREATE INDEX IF NOT EXISTS payments_sale ON payments (saleId);
    CREATE INDEX IF NOT EXISTS payments_customer ON payments (customerId);
  `)
  return db
}

/** Avant, une vente avait un seul moyen de paiement et un seul avoir possible. Chaque paiement garde le numéro de sa vente. */
function splitPayments(db: Db) {
  // SQLite ne retire pas une contrainte UNIQUE : il faut recopier la table, clés étrangères suspendues.
  db.exec('PRAGMA foreign_keys = OFF')
  try {
    transaction(db, () => {
      db.exec(`
        INSERT INTO drawers (name) SELECT 'Caisse principale' WHERE NOT EXISTS (SELECT 1 FROM drawers);
        INSERT INTO payments (id, saleId, drawerId, method, amount, paidAt, seller)
          SELECT id, id, CASE payment WHEN 'especes' THEN 1 END, payment, total, paidAt, seller FROM sales;
        UPDATE sale_lines SET lineOf = (
          SELECT sale_lines.id - (SELECT min(id) FROM sale_lines WHERE saleId = s.id) + (SELECT min(id) FROM sale_lines WHERE saleId = s.refundOf)
          FROM sales s WHERE s.id = sale_lines.saleId AND s.refundOf IS NOT NULL);
        UPDATE stock_moves SET lineId = (
          SELECT CASE count(*) WHEN 1 THEN max(l.id) END FROM sale_lines l JOIN items i ON i.name = l.name
          WHERE l.saleId = stock_moves.saleId AND i.id = stock_moves.itemId AND l.qty = -stock_moves.qty) WHERE reason = 'vente';
        CREATE TABLE sales_new ${SALES};
        INSERT INTO sales_new (id, requestId, kind, number, label, customer, received, total, paidAt, note, issuer, refundOf, seller)
          SELECT id, requestId, kind, number, label, customer, received, total, paidAt, note, issuer, refundOf, seller FROM sales;
        DROP TABLE sales;
        ALTER TABLE sales_new RENAME TO sales;
      `)
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Conversion de la base annulée : des liens seraient cassés.')
    })
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
  }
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
