import { expect, test, vi } from 'vitest'
import { examples } from '../server/examples.ts'
import { BUSINESS_TYPES } from '../shared/types.ts'
import { guessImage, IMAGES, imageUrl, initials } from './images.ts'

test('chaque image annoncée existe', () => {
  expect(IMAGES.filter((i) => !i.url)).toEqual([])
})

test("le nom d'un article suffit à lui trouver une image", () => {
  expect(guessImage('Riz au poulet')).toBe('riz-poulet')
  expect(guessImage('Riz')).toBe('riz')
  expect(guessImage('Café moulu 250 g')).toBe('cafe-moulu')
  expect(guessImage('Œufs (x6)')).toBe('oeufs')
  expect(guessImage('Huile de soin')).toBe('soin')
  expect(guessImage('Bureau')).toBeUndefined()
})

test("les articles d'exemple ont tous une image", () => {
  for (const type of BUSINESS_TYPES)
    for (const item of examples({ type, name: '', address: '', phone: '', taxId: '', logo: '', currency: 'XOF', timeZone: 'UTC', defaultTax: 0, footer: '' }))
      expect(imageUrl(item), item.name).toBeTruthy()
})

test("le choix de l'utilisateur passe avant le nom", () => {
  expect(imageUrl({ image: 'pizza', name: 'Riz' })).toContain('pizza')
  expect(imageUrl({ image: 'inconnue', name: 'Riz' })).toContain('riz')
  vi.stubGlobal('location', { pathname: '/commerces/3f9c' })
  expect(imageUrl({ image: 'photo-12', name: 'Riz' })).toBe('/api/commerces/3f9c/photos/12')
  vi.unstubAllGlobals()
})

test('sans image, un article montre ses initiales', () => {
  expect(initials('Bureau')).toBe('BU')
  expect(initials('Pot de fleurs')).toBe('PF')
  expect(initials("Peinture à l'eau")).toBe('PE')
  expect(initials('  ')).toBe('')
})
