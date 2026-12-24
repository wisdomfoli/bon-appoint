// Montants : entiers dans la plus petite unité de la devise (centime, ou franc CFA).
// Quantités : entiers en millièmes d'unité (1500 = 1,5 kg).
// Taux de taxe : entiers en centièmes de pour cent (1800 = 18 %).

export const BUSINESS_TYPES = ['boutique', 'restaurant', 'services'] as const
export const CURRENCIES = ['XOF', 'XAF', 'EUR', 'CAD', 'CHF', 'MAD'] as const
export const PAYMENTS = ['especes', 'mobile', 'carte'] as const
export const STOCK_ACTIONS = ['reception', 'perte', 'inventaire'] as const

export type BusinessType = (typeof BUSINESS_TYPES)[number]
export type Currency = (typeof CURRENCIES)[number]
export type Payment = (typeof PAYMENTS)[number]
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
export type OpenOrder = { id: number; label: string; createdAt: string; lines: LineInput[] }
export type State = { settings: Settings | null; items: Item[]; orders: OpenOrder[] }

export type SaleLine = { name: string; unit: string; qty: number; price: number; tax: number; total: number }

export type Sale = {
  id: number
  kind: 'facture' | 'avoir'
  number: string
  label: string
  customer: string
  payment: Payment
  received: number
  total: number
  paidAt: string
  note: string
  issuer: Settings
  refundOf: string | null
  refundedBy: string | null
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

export type Shortage = { name: string; unit: string; stock: number; needed: number }
