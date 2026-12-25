-- Structure des bases avant les paiements partagés, pour tester leur conversion.
CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT NOT NULL
) STRICT;
CREATE TABLE items (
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
CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data BLOB NOT NULL
) STRICT;
CREATE UNIQUE INDEX items_barcode ON items (barcode) WHERE barcode <> '' AND active = 1;
CREATE TABLE recipes (
  itemId INTEGER NOT NULL REFERENCES items,
  ingredientId INTEGER NOT NULL REFERENCES items,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (itemId, ingredientId)
) STRICT;
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  discount TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE TABLE order_lines (
  orderId INTEGER NOT NULL REFERENCES orders ON DELETE CASCADE,
  itemId INTEGER NOT NULL REFERENCES items,
  qty INTEGER NOT NULL CHECK (qty > 0),
  discount TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (orderId, itemId)
) STRICT;
CREATE TABLE sales (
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
CREATE TABLE sale_lines (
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
CREATE TABLE sellers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('vendeur', 'gerant')),
  hash TEXT NOT NULL
) STRICT;
CREATE TABLE closings (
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
CREATE TABLE stock_moves (
  id INTEGER PRIMARY KEY,
  itemId INTEGER NOT NULL REFERENCES items,
  qty INTEGER NOT NULL,
  stockAfter INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  saleId INTEGER REFERENCES sales,
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX stock_moves_item ON stock_moves (itemId, id);
CREATE INDEX sale_lines_sale ON sale_lines (saleId);
CREATE INDEX sales_paid ON sales (paidAt);
