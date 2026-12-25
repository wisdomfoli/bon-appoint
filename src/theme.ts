export type Look = { theme: 'auto' | 'clair' | 'sombre'; color: string }

export const COLORS = [
  ['Vert', '#0f5f49'],
  ['Turquoise', '#0b6b74'],
  ['Bleu', '#1f5fbf'],
  ['Violet', '#6b3fa0'],
  ['Prune', '#8d2b5c'],
  ['Brique', '#a5452a'],
  ['Ocre', '#86600f'],
  ['Anthracite', '#3b414c'],
] as const

const KEY = 'apparence'
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/** Mélange deux couleurs : 0 garde la première, 1 donne la seconde. */
export const mix = (from: string, to: string, part: number) => toHex(channels(from).map((c, i) => c + (channels(to)[i] - c) * part))

/** Contraste entre deux couleurs, de 1 à 21, selon WCAG. */
export function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, b] = channels(hex).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
  }
  return Math.max(light(a), light(b)) / Math.min(light(a), light(b))
}

/** Fonds clair et sombre : les mêmes que --paper dans style.css. */
export const paper = (dark: boolean) => (dark ? '#16181d' : '#ffffff')

/** Fonce ou éclaircit la couleur choisie, juste assez pour qu'elle se lise sur le fond et porte le texte des boutons. */
export function readable(color: string, dark: boolean) {
  const max = Math.max(...channels(color), 1)
  // En sombre, on pousse d'abord la couleur à sa pleine intensité : la mêler tout de suite au blanc la ternirait.
  const steps = dark ? [toHex(channels(color).map((c) => (c * 255) / max)), '#ffffff'] : ['#000000']
  let result = color
  for (const step of steps) {
    const from = result
    for (let part = 0; part <= 1; part += 0.02) {
      result = mix(from, step, part)
      if (contrast(result, paper(dark)) >= (dark ? 6.5 : 5.5)) return result
    }
  }
  return result
}

export const isDark = ({ theme }: Look) => theme === 'sombre' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)

export function readLook(): Look {
  const look: Look = { theme: 'clair', color: COLORS[0][1] }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Look>
    if (saved.theme === 'auto' || saved.theme === 'sombre') look.theme = saved.theme
    if (/^#[0-9a-f]{6}$/.test(saved.color ?? '')) look.color = saved.color!
  } catch {
    // Réglage illisible : on garde celui de départ.
  }
  return look
}

export function applyLook(look = readLook()) {
  const dark = isDark(look)
  const root = document.documentElement
  root.dataset.theme = dark ? 'sombre' : 'clair'
  root.style.setProperty('--accent', readable(look.color, dark))
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', paper(dark))
}

export function saveLook(look: Look) {
  localStorage.setItem(KEY, JSON.stringify(look))
  applyLook(look)
}
