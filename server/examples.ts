import type { ItemInput, Settings } from '../shared/types.ts'

type Example = Omit<ItemInput, 'recipe'> & { stock: number; uses: [ingredient: string, qty: number][] }

/** Articles d'exemple. Prix : [francs CFA, centimes pour les autres devises]. */
export function examples({ type, currency, defaultTax }: Settings): Example[] {
  const cfa = currency === 'XOF' || currency === 'XAF'
  const item = (
    category: string,
    name: string,
    price: [number, number],
    stock: number | null,
    alertAt = 0,
    unit = 'pièce',
    uses: Example['uses'] = [],
  ): Example => ({
    name, category, unit, alertAt, uses,
    image: '',
    barcode: '',
    price: price[cfa ? 0 : 1],
    cost: null,
    tax: defaultTax,
    sellable: category !== 'Ingrédients',
    tracked: stock !== null,
    active: true,
    stock: stock ?? 0,
  })
  const free: [number, number] = [0, 0]

  if (type === 'restaurant')
    return [
      item('Ingrédients', 'Riz', free, 20000, 5000, 'kg'),
      item('Ingrédients', 'Poulet', free, 12000, 4000, 'kg'),
      item('Ingrédients', 'Poisson', free, 8000, 3000, 'kg'),
      item('Ingrédients', 'Tomate', free, 6000, 2000, 'kg'),
      item('Plats', 'Riz au poulet', [2500, 1200], null, 0, 'pièce', [['Riz', 200], ['Poulet', 250], ['Tomate', 80]]),
      item('Plats', 'Riz au poisson', [3000, 1350], null, 0, 'pièce', [['Riz', 200], ['Poisson', 250], ['Tomate', 80]]),
      item('Plats', 'Poulet grillé', [3500, 1400], null, 0, 'pièce', [['Poulet', 350]]),
      item('Boissons', 'Eau 50 cl', [500, 200], 48000, 12000),
      item('Boissons', 'Jus de bissap', [700, 350], 20000, 6000),
      item('Boissons', 'Café', [500, 180], null),
    ]
  if (type === 'services')
    return [
      item('Prestations', 'Coupe', [3000, 2200], null),
      item('Prestations', 'Coupe et barbe', [4500, 3200], null),
      item('Prestations', 'Coloration', [12000, 5500], null),
      item('Prestations', "Main-d'œuvre", [5000, 4000], null, 0, 'heure'),
      item('Produits', 'Shampoing 250 ml', [3500, 1200], 15000, 5000),
      item('Produits', 'Huile de soin', [4000, 1500], 8000, 3000),
    ]
  return [
    item('Épicerie', 'Riz', [650, 220], 50000, 10000, 'kg'),
    item('Épicerie', 'Huile 1 L', [1200, 390], 24000, 6000),
    item('Épicerie', 'Sucre 1 kg', [750, 180], 30000, 8000),
    item('Épicerie', 'Café moulu 250 g', [1800, 420], 12000, 4000),
    item('Boissons', 'Eau 1,5 L', [500, 90], 60000, 12000),
    item('Boissons', 'Jus de mangue', [800, 250], 5000, 6000),
    item('Hygiène', 'Savon', [350, 150], 40000, 10000),
    item('Hygiène', 'Lessive 1 kg', [1500, 480], 14000, 5000),
  ]
}
