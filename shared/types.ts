// Montants : entiers dans la plus petite unité de la devise (centime, ou franc CFA).
// Quantités : entiers en millièmes d'unité (1500 = 1,5 kg).
// Taux de taxe : entiers en centièmes de pour cent (1800 = 18 %).

export const BUSINESS_TYPES = ['boutique', 'restaurant', 'services'] as const
export const CURRENCIES = ['XOF', 'XAF', 'EUR', 'CAD', 'CHF', 'MAD'] as const
/** « mobile » : un autre opérateur, ou une vente d'avant le choix de l'opérateur. */
export const PAYMENTS = ['especes', 'tmoney', 'flooz', 'mobile', 'carte', 'credit'] as const
export const STOCK_ACTIONS = ['reception', 'perte', 'inventaire'] as const

export type BusinessType = (typeof BUSINESS_TYPES)[number]
export type Currency = (typeof CURRENCIES)[number]
export type Payment = (typeof PAYMENTS)[number]
export type PaymentPart = { method: Payment; amount: number }
/** Sans montant, cette part prend tout ce qui reste à payer. Des espèces données en trop sont rendues. */
export type PaymentInput = { method: Payment; amount?: number }
export type StockAction = (typeof STOCK_ACTIONS)[number]

export type Settings = {
  type: BusinessType
  name: string
  address: string
  phone: string
  taxId: string
  /** « photo-12 », ou vide. À l'envoi, un nouveau logo arrive en « data:image/jpeg ». */
  logo: string
  currency: Currency
  /** « Africa/Lome » : décide du jour d'une vente et de l'année d'une facture. */
  timeZone: string
  defaultTax: number
  footer: string
}

export type RecipeLine = { ingredientId: number; qty: number }

export type ItemInput = {
  name: string
  category: string
  /**
   * Clé d'une image livrée avec la caisse, ou « photo-12 » pour une photo de l'utilisateur.
   * Vide : image choisie d'après le nom. À l'envoi, une nouvelle photo arrive en « data:image/jpeg ».
   */
  image: string
  barcode: string
  price: number
  /** Prix d'achat d'une unité. Vide s'il est inconnu, ou caché à un vendeur. */
  cost: number | null
  tax: number
  unit: string
  sellable: boolean
  tracked: boolean
  alertAt: number
  active: boolean
  recipe: RecipeLine[]
}

export type Item = ItemInput & { id: number; stock: number; sold: boolean }

export type LineInput = { itemId: number; qty: number }
/** `value` : centièmes de pour cent, ou plus petite unité de la devise. */
export type Discount = { kind: 'percent' | 'amount'; value: number }
export type CartLine = LineInput & { discount?: Discount | null }
export type OpenOrder = { id: number; label: string; createdAt: string; lines: CartLine[]; discount?: Discount | null }

export const ROLES = ['vendeur', 'gerant'] as const
export type Role = (typeof ROLES)[number]
export type Seller = { id: number; name: string; role: Role }
/** Sans vendeur enregistré, la caisse est ouverte à tous. Avec, `me` est vide tant que personne n'a donné son code. */
export type State = {
  settings: Settings | null
  items: Item[]
  orders: OpenOrder[]
  sellers: Seller[]
  me: Seller | null
  customers: Customer[]
  drawers: Drawer[]
  /** Ouvert par un appareil autorisé, sans le compte du propriétaire. */
  device: boolean
}
/** `owed` : ce que le client doit encore. */
export type Customer = { id: number; name: string; owed: number }
export type Drawer = { id: number; name: string }
export type Device = { id: number; name: string; seenAt: string; current: boolean }

/** `total` est le montant payé : prix × quantité, moins la remise de la ligne et sa part de la remise sur le total. */
export type SaleLine = {
  id: number
  name: string
  unit: string
  qty: number
  price: number
  tax: number
  discount: number
  share: number
  total: number
  /** Quantité déjà rendue par le client. */
  returned: number
  /** Coût d'achat de la ligne au jour de la vente. Vide s'il est inconnu, ou caché à un vendeur. */
  cost: number | null
}

export type Sale = {
  id: number
  kind: 'facture' | 'avoir'
  number: string
  label: string
  customer: string
  payments: PaymentPart[]
  /** Total payé, plus la monnaie rendue. */
  received: number
  total: number
  paidAt: string
  note: string
  seller: string
  issuer: Settings
  refundOf: string | null
  /** Numéros des avoirs, séparés par une virgule. */
  refundedBy: string | null
  /** Référence du ticket provisoire, si la vente a été faite sans connexion. */
  offline: string
  lines: SaleLine[]
}

export type StockMove = {
  id: number
  qty: number
  stockAfter: number
  reason: StockAction | 'vente' | 'retour'
  note: string
  saleNumber: string | null
  createdAt: string
}

/** Ce que la caisse attend depuis la dernière clôture. */
export type NextClosing = { previousId: number; since: string | null; lastPaymentId: number; opening: number; cash: number }
export type Closing = {
  id: number
  closedAt: string
  opening: number
  cash: number
  counted: number
  kept: number
  note: string
  seller: string
  drawer: string
}

/** Un client rembourse tout ou partie de son crédit. */
export type Repayment = PaymentPart & { id: number; customer: string; paidAt: string; seller: string }

/** `type` est vide tant que le commerce n'est pas réglé. */
export type CommerceSummary = {
  id: string
  name: string
  type: BusinessType | null
  currency: Currency
  /** Ventes du jour, avoirs déduits. Le jour est celui du commerce. */
  today: number
  /** Date d'effacement d'un commerce archivé. */
  erasedAt: string | null
}

export type Shortage = { name: string; unit: string; stock: number; needed: number }
