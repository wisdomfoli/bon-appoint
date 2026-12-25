import type { Currency, State } from '../shared/types.ts'
import { api, ApiError, commerceId, message } from './api.ts'

/** Vente faite sans connexion, gardée sur cet appareil jusqu'à son envoi. `body` est ce qui part au serveur. */
export type Pending = {
  body: { requestId: string; orderId?: number; offline: { ref: string; paidAt: string; seller: string } }
  total: number
  currency: Currency
  error?: string
}

const stateKey = () => `etat-${commerceId()}`
// Une clé par vente : deux onglets ouverts ne peuvent pas effacer la vente de l'autre.
const saleKey = (p: Pending) => `vente-${commerceId()}-${p.body.requestId}`
const keys = (prefix: string) => Object.keys(localStorage).filter((k) => k.startsWith(prefix))

// Aussi long que la session d'un vendeur sur le serveur.
const SESSION = 16 * 3_600_000

/** Dernier état reçu, pour rouvrir la caisse sans connexion. Jamais avec les droits d'un gérant : personne ne vérifie son code. */
export function rememberState(state: State) {
  const me = state.me && { ...state.me, role: 'vendeur' as const }
  const items = state.items.map((i) => ({ ...i, cost: null }))
  try {
    localStorage.setItem(stateKey(), JSON.stringify({ ...state, me, items, savedAt: Date.now() }))
  } catch {
    // Place insuffisante : la caisse marche, mais ne se rouvrira pas sans connexion.
    localStorage.removeItem(stateKey())
  }
}
export function lastState(): State | null {
  const saved: (State & { savedAt: number }) | null = JSON.parse(localStorage.getItem(stateKey()) ?? 'null')
  if (!saved) return null
  // Sans date, ou avec une date à venir, la caisse se verrouille aussi.
  const age = Date.now() - saved.savedAt
  return age >= 0 && age <= SESSION ? saved : { ...saved, me: null }
}
/** Caisses déjà ouvertes sur cet appareil, à proposer quand la liste des commerces ne répond pas. */
export const rememberedShops = () =>
  keys('etat-').flatMap((k) => {
    const { settings } = JSON.parse(localStorage.getItem(k)!) as State
    return settings ? [{ id: k.slice('etat-'.length), name: settings.name }] : []
  })
/** Compte ou appareil déconnecté. Les ventes pas encore envoyées restent. */
export function forgetStates() {
  keys('etat-').forEach((k) => localStorage.removeItem(k))
  void globalThis.caches?.delete('photos')
}

export const pendingSales = (): Pending[] =>
  keys(`vente-${commerceId()}-`)
    .map((k) => JSON.parse(localStorage.getItem(k)!) as Pending)
    .sort((a, b) => a.body.offline.paidAt.localeCompare(b.body.offline.paidAt))

export function keepSale(p: Pending) {
  try {
    localStorage.setItem(saleKey(p), JSON.stringify(p))
  } catch {
    throw new ApiError("Pas de connexion, et cet appareil n'a plus de place. La vente n'est pas enregistrée.")
  }
  // Demande au navigateur de ne pas faire le ménage dans ces données.
  void navigator.storage?.persist?.()
}

let sending: Promise<number> | null = null
/** Envoie les ventes en attente, dans l'ordre. Donne le nombre de ventes enregistrées. */
export function sendPending(): Promise<number> {
  sending ??= send().finally(() => (sending = null))
  return sending
}
async function send() {
  let sent = 0
  for (const p of pendingSales()) {
    try {
      // Le serveur reconnaît une vente déjà reçue : la renvoyer ne la compte pas deux fois.
      await api('POST', '/sales', p.body)
      localStorage.removeItem(saleKey(p))
      sent++
    } catch (err) {
      if (!(err instanceof ApiError) || err.offline || err.status === 401) break
      keepSale({ ...p, error: message(err) })
    }
  }
  return sent
}
