import { expect, test } from 'vitest'
import type { Sale } from '../shared/types.ts'
import { bestSellers, salesCsv } from './export.ts'
import { periodOf } from './format.ts'

const line = (name: string, qty: number, total: number) => ({ name, unit: 'pièce', qty, price: 0, tax: 1800, discount: 0, share: 0, total })
const sale = (more: Partial<Sale>) =>
  ({
    id: 1, kind: 'facture', number: 'F-2026-0001', label: '', customer: '', seller: '', payment: 'carte', received: 0, total: 0,
    paidAt: '2026-12-24T10:05:00', note: '', refundOf: null, refundedBy: null, lines: [], issuer: { currency: 'EUR' }, ...more,
  }) as Sale

test('le fichier Excel sépare la TVA et neutralise les formules', () => {
  const lines = [{ ...line('Savon', 1000, 1180), share: 20, discount: 100 }]
  const [head, row] = salesCsv([sale({ customer: '=1+1;"x"', total: 1180, lines })]).split('\r\n')
  expect(head.startsWith('\ufeffNuméro;')).toBe(true)
  expect(row).toBe('F-2026-0001;Facture;24/12/2026;10:05;"\'=1+1;""x""";"";Carte;1,2;10;1,8;11,8')
})

test('le classement déduit les avoirs', () => {
  const sales = [sale({ lines: [line('Riz', 2000, 1300), line('Savon', 1000, 350)] }), sale({ lines: [line('Savon', -1000, -350)] })]
  expect(bestSellers(sales)).toEqual([{ name: 'Riz', unit: 'pièce', qty: 2000, total: 1300 }])
})

test('la semaine va du lundi au dimanche, le mois du premier au dernier jour', () => {
  expect(periodOf('jour', '2026-12-24')).toEqual({ from: '2026-12-24', to: '2026-12-24' })
  expect(periodOf('semaine', '2026-12-27')).toEqual({ from: '2026-12-21', to: '2026-12-27' })
  expect(periodOf('semaine', '2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  expect(periodOf('mois', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
})
