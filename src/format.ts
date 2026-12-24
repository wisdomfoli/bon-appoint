import type { BusinessType, Currency, Item, Payment } from '../shared/types.ts'

const decimals = (currency: Currency) =>
  new Intl.NumberFormat('fr', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2

/** Nombre de plus petites unités dans une unité de devise : 1 pour le franc CFA, 100 pour l'euro. */
export const moneyFactor = (currency: Currency) => 10 ** decimals(currency)

export const money = (amount: number, currency: Currency) =>
  // L'espace fine d'Intl se voit à peine sur un ticket : espace insécable normale.
  new Intl.NumberFormat('fr', { style: 'currency', currency }).format(amount / moneyFactor(currency)).replaceAll('\u202f', '\u00a0')

export const qty = (milli: number) => (milli / 1000).toLocaleString('fr', { maximumFractionDigits: 3 })
export const qtyUnit = (milli: number, unit: string) => (unit === 'pièce' ? qty(milli) : `${qty(milli)} ${unit}`)
export const percent = (rate: number) => `${(rate / 100).toLocaleString('fr')} %`

/** Lit une saisie française (« 1 250,5 ») et la convertit en entier. null si ce n'est pas un nombre positif. */
export function parse(text: FormDataEntryValue | null, factor: number): number | null {
  const clean = String(text ?? '').replace(/\s/g, '').replace(',', '.')
  const n = Number(clean)
  return clean && Number.isFinite(n) && n >= 0 ? Math.round(n * factor) : null
}
export const input = (value: number, factor: number) => String(value / factor).replace('.', ',')

export const dateTime = (iso: string) => new Date(iso).toLocaleString('fr', { dateStyle: 'short', timeStyle: 'short' })
export const time = (iso: string) => new Date(iso).toLocaleTimeString('fr', { timeStyle: 'short' })

/** Quantité encore vendable ; pour un plat, le nombre de portions que permettent les ingrédients. */
export function available(item: Item, items: Item[]): number | null {
  if (item.recipe.length)
    return Math.min(
      ...item.recipe.map((r) => {
        const stock = items.find((i) => i.id === r.ingredientId)?.stock ?? 0
        return Math.floor(stock / r.qty) * 1000
      }),
    )
  return item.tracked ? item.stock : null
}

export const PAYMENT_NAMES: Record<Payment, string> = { especes: 'Espèces', mobile: 'Mobile money', carte: 'Carte' }

export const WORDS: Record<BusinessType, { name: string; about: string; label: string; hold: string; open: string }> = {
  boutique: {
    name: 'Boutique',
    about: 'Vente au comptoir, code-barres, chaque article vendu sort du stock.',
    label: 'Nom du client',
    hold: 'Mettre en attente',
    open: 'En attente',
  },
  restaurant: {
    name: 'Restaurant',
    about: 'Tables ouvertes, et chaque plat vendu retire ses ingrédients du stock.',
    label: 'Table ou nom',
    hold: 'Garder la table ouverte',
    open: 'Tables ouvertes',
  },
  services: {
    name: 'Services',
    about: 'Salon, atelier, réparation : prestations sans stock et produits en stock.',
    label: 'Client ou dossier',
    hold: 'Garder le dossier ouvert',
    open: 'Dossiers en cours',
  },
}
