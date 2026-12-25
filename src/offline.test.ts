import { afterEach, expect, test, vi } from 'vitest'
import type { State } from '../shared/types.ts'
import { lastState, rememberState } from './offline.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test("l'état gardé n'a ni les droits du gérant ni les prix d'achat, et se verrouille après 16 heures", () => {
  const kept = new Map<string, string>()
  vi.stubGlobal('location', { pathname: '/commerces/abc' })
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
  vi.useFakeTimers({ now: new Date('2026-12-25T08:00:00Z') })
  rememberState({ me: { id: 1, name: 'Afi', role: 'gerant' }, items: [{ id: 1, name: 'Savon', cost: 200 }] } as State)
  expect(lastState()).toMatchObject({ me: { name: 'Afi', role: 'vendeur' }, items: [{ name: 'Savon', cost: null }] })
  vi.setSystemTime(new Date('2026-12-26T00:00:01Z'))
  expect(lastState()?.me).toBeNull()
  vi.setSystemTime(new Date('2026-12-25T07:00:00Z'))
  expect(lastState()?.me).toBeNull()
  kept.set('etat-abc', JSON.stringify({ me: { id: 1, name: 'Afi', role: 'gerant' }, items: [] }))
  expect(lastState()?.me).toBeNull()
})
