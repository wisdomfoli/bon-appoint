import { apiUrl } from './api.ts'

const files = import.meta.glob<string>('./images/*.webp', { eager: true, import: 'default', query: '?url' })

/** Images livrées avec la caisse, et les mots qui les font choisir. La première règle qui correspond gagne. */
const RULES: [key: string, label: string, words: RegExp][] = [
  ['riz-poulet', 'Riz au poulet', /riz.*poulet|poulet.*riz/],
  ['riz-poisson', 'Riz au poisson', /riz.*poisson|poisson.*riz|thieb/],
  ['poulet-grille', 'Poulet grillé', /poulet (grille|roti|braise|frit)/],
  ['spaghetti', 'Spaghetti', /spaghetti|\bpates\b|macaroni|nouille/],
  ['burger', 'Burger', /burger/],
  ['pizza', 'Pizza', /pizza/],
  ['salade', 'Salade', /salade/],
  ['frites', 'Frites', /frite|aloco/],
  ['soupe', 'Soupe', /soupe|bouillon/],
  ['cafe-moulu', 'Café moulu', /cafe (moulu|en grain)/],
  ['cafe', 'Café', /\bcafes?\b|expresso|cappuccino/],
  ['the', 'Thé', /\bthes?\b|infusion/],
  ['bissap', 'Bissap', /bissap|hibiscus/],
  ['jus', 'Jus', /\bjus\b/],
  ['soda', 'Soda', /soda|canette|limonade/],
  ['biere', 'Bière', /biere/],
  ['gateau', 'Gâteau', /gateau|cake|tarte/],
  ['glace', 'Glace', /\bglaces?\b|sorbet/],
  ['shampoing', 'Shampoing', /shamp/],
  ['soin', 'Soin', /\bsoins?\b|serum|creme/],
  ['savon', 'Savon', /savon/],
  ['lessive', 'Lessive', /lessive|detergent/],
  ['eau', 'Eau', /\beaux?\b/],
  ['riz', 'Riz', /\briz\b/],
  ['poulet', 'Poulet', /poulet/],
  ['poisson', 'Poisson', /poisson/],
  ['tomate', 'Tomate', /tomate/],
  ['huile', 'Huile', /huile/],
  ['sucre', 'Sucre', /\bsucres?\b/],
  ['oeufs', 'Œufs', /\boeufs?\b/],
  ['pain', 'Pain', /\bpains?\b|baguette/],
  ['cahier', 'Cahier', /cahier|carnet|stylo|crayon/],
  ['t-shirt', 'Vêtement', /shirt|chemise|polo|vetement/],
  ['chaussures', 'Chaussures', /chaussure|sandale|baskets/],
  ['telephone', 'Téléphone', /telephone|chargeur|smartphone/],
  ['ampoule', 'Ampoule', /ampoule|lampe/],
  ['coloration', 'Coloration', /coloration|teinture|meches/],
  ['barbe', 'Barbe', /barbe|rasage/],
  ['coupe', 'Coupe', /coupe/],
  ['seche-cheveux', 'Brushing', /brushing|sechage/],
  ['couture', 'Couture', /coutur|retouche|ourlet/],
  ['repassage', 'Repassage', /repassage|pressing/],
  ['ordinateur', 'Ordinateur', /ordinateur|informatique/],
  ['reparation', 'Réparation', /main-d|reparation|depannage|installation/],
  ['carton', 'Colis', /colis|carton|livraison/],
]

const url = (key: string) => files[`./images/${key}.webp`]
export const IMAGES = RULES.map(([key, label]) => ({ key, label, url: url(key) }))

export function guessImage(name: string): string | undefined {
  const plain = name.toLocaleLowerCase('fr').replaceAll('œ', 'oe').normalize('NFD').replace(/\p{M}/gu, '')
  return RULES.find(([, , words]) => words.test(plain))?.[0]
}

/** La photo de l'utilisateur ou l'image choisie, sinon celle que le nom évoque. */
export function imageUrl({ image, name }: { image: string; name: string }): string | undefined {
  if (image.startsWith('data:')) return image
  if (image.startsWith('photo-')) return apiUrl(`/photos/${image.slice(6)}`)
  return url(image) ?? url(guessImage(name) ?? '')
}

/** « Pot de fleurs » donne PF, « Bureau » donne BU. */
export function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? []
  const long = words.filter((w) => w.length > 2)
  const [first, second] = long.length ? long : words
  return (second ? first[0] + second[0] : (first ?? '').slice(0, 2)).toLocaleUpperCase('fr')
}

/** Réduit une photo avant l'envoi : une photo de téléphone pèse plusieurs mégaoctets. */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 400 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  // Le JPEG n'a pas de transparence : sans ce fond, elle deviendrait noire.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.82)
}
