import { expect, test } from 'vitest'
import { COLORS, contrast, mix, paper, readable } from './theme.ts'

test('toute couleur reste lisible sur le fond et sur sa teinte pâle, en clair comme en sombre', () => {
  for (const color of [...COLORS.map(([, hex]) => hex), '#ffff00', '#ffffff', '#000000', '#ff0000', '#16181d', '#7f7f7f'])
    for (const dark of [false, true]) {
      const accent = readable(color, dark)
      expect(contrast(accent, paper(dark)), `${color} ${dark}`).toBeGreaterThanOrEqual(4.5)
      // Même mélange que --accent-soft dans style.css.
      expect(contrast(accent, mix(paper(dark), accent, dark ? 0.16 : 0.08)), `${color} ${dark}, teinte pâle`).toBeGreaterThanOrEqual(4.5)
    }
})

test('les couleurs proposées ne changent pas sur fond clair', () => {
  for (const [, hex] of COLORS) expect(readable(hex, false)).toBe(hex)
})
