import type { BusinessType, Currency, Discount, Item, Payment, PaymentPart, Sale } from '../shared/types.ts'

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

// L'heure affichée est celle du commerce, même si on le regarde depuis un autre pays.
export const dateTime = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleString('fr', { timeZone, dateStyle: 'short', timeStyle: 'short' })
export const dayTime = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleString('fr', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
export const time = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString('fr', { timeZone, timeStyle: 'short' })

export const discountText = (d: Discount, currency: Currency) => (d.kind === 'percent' ? percent(d.value) : money(d.value, currency))
/** Écart entre les espèces comptées et attendues. */
export const gap = (amount: number) => (amount < 0 ? 'Il manque' : amount > 0 ? 'En trop' : 'Compte juste')

export const isoDay = (date: Date) => date.toLocaleDateString('sv')
export const PERIODS = { jour: 'Jour', semaine: 'Semaine', mois: 'Mois' }
/** Premier et dernier jour de la période qui contient ce jour. */
export function periodOf(period: keyof typeof PERIODS, day: string): { from: string; to: string } {
  const [y, m, d] = day.split('-').map(Number)
  if (period === 'jour') return { from: day, to: day }
  if (period === 'mois') return { from: isoDay(new Date(y, m - 1, 1)), to: isoDay(new Date(y, m, 0)) }
  const monday = d - ((new Date(y, m - 1, d).getDay() + 6) % 7)
  return { from: isoDay(new Date(y, m - 1, monday)), to: isoDay(new Date(y, m - 1, monday + 6)) }
}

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

export const PAYMENT_NAMES: Record<Payment, string> = {
  especes: 'Espèces', tmoney: 'TMoney', flooz: 'Flooz', mobile: 'Mobile money', carte: 'Carte', credit: 'À crédit',
}
/** Moyens proposés à la caisse. TMoney et Flooz n'existent qu'au Togo. */
export const paymentsIn = (timeZone: string): Payment[] =>
  timeZone === 'Africa/Lome' ? ['especes', 'tmoney', 'flooz', 'carte', 'credit'] : ['especes', 'mobile', 'carte', 'credit']
export const paymentText = (payments: PaymentPart[]) => payments.map((p) => PAYMENT_NAMES[p.method]).join(' + ')

/** Ventes hors TVA moins prix d'achat. `unknown` compte les lignes sans prix d'achat, laissées de côté. */
export function profit(sales: Sale[]) {
  let amount = 0
  let unknown = 0
  for (const l of sales.flatMap((s) => s.lines)) {
    if (l.cost === null) unknown++
    else amount += Math.round((l.total * 10000) / (10000 + l.tax)) - l.cost
  }
  return { amount, unknown }
}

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
    about: 'Salon, atelier, réparation : prestations sans stock et produits en stock.',
    label: 'Client ou dossier',
    hold: 'Garder le dossier ouvert',
    open: 'Dossiers en cours',
  },
}
