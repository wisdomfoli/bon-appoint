import type { Shortage } from '../shared/types.ts'
import { download } from './export.ts'

export class ApiError extends Error {
  shortages?: Shortage[]
  status?: number
  /** Aucune réponse du serveur : coupure, ou serveur arrêté. */
  offline?: boolean
}

/** Le commerce ouvert vient de l'adresse de la page : /commerces/3f9c… Vide sur « Mes commerces ». */
export const commerceId = () => location.pathname.match(/^\/commerces\/([\w-]+)/)?.[1]
export const apiUrl = (path: string) => `/api/commerces/${commerceId()}${path}`

/** Appel au commerce ouvert. */
export const api = <T>(method: string, path: string, body?: unknown) => request<T>(method, apiUrl(path), body)
/** Appel à la liste des commerces du compte. */
export const commerces = <T>(method: string, path = '', body?: unknown) => request<T>(method, `/api/commerces${path}`, body)
/** Télécharge toutes les données d'un commerce, avec le mot de passe du compte. */
export async function exportCommerce(id: string, password: string) {
  const res = await send('POST', `/api/commerces/${id}/export`, { password })
  const name = res.headers.get('content-disposition')?.match(/filename="?([^";]+)/)?.[1] ?? 'caisse.db'
  download(name, await res.blob())
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const data = await (await send(method, url, body)).json().catch(() => null)
  if (!data) throw new ApiError(SILENT)
  return data as T
}

async function send(method: string, url: string, body?: unknown): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Un réseau très lent ne doit pas bloquer la vente. Une photo peut prendre plus de temps.
    signal: /\/(sales|state)$/.test(url) ? AbortSignal.timeout(10_000) : undefined,
  }).catch(() => null)
  if (res?.ok) return res
  const data = await res?.json().catch(() => null)
  // La page d'accueil d'un appareil autorisé est sa caisse.
  if (data?.commerce) location.replace(`/commerces/${data.commerce}`)
  // Compte déconnecté : page de connexion. Appareil retiré : page du code d'appareil. Session du vendeur finie : écran du code.
  else if (res?.status === 401)
    window.dispatchEvent(new Event(data?.compte ? 'compte-deconnecte' : data?.appareil ? 'appareil-retire' : 'caisse-verrouillee'))
  const err = new ApiError(data?.error ?? SILENT)
  err.shortages = data?.shortages
  err.status = res?.status
  // Un hébergeur dont le serveur est arrêté répond lui-même par une page 502, 503 ou 504.
  err.offline = !res || (!data && res.status >= 502 && res.status <= 504)
  throw err
}

const SILENT = 'La caisse ne répond pas. Vérifiez la connexion, puis réessayez.'
const REFUSALS: Record<string, string> = {
  INVITATION: 'Cette invitation a expiré, ou elle a été envoyée à une autre adresse.',
  INVALID_EMAIL: 'Cette adresse mail est incomplète.',
  INVALID_EMAIL_OR_PASSWORD: 'Adresse ou mot de passe faux.',
  EMAIL_NOT_VERIFIED: "Confirmez d'abord votre adresse : un nouveau lien vient de vous être envoyé.",
  PASSWORD_TOO_SHORT: 'Le mot de passe doit avoir au moins 10 caractères.',
  PASSWORD_TOO_LONG: 'Le mot de passe ne peut pas dépasser 128 caractères.',
  INVALID_TOKEN: "Ce lien a déjà servi ou n'est plus valable. Demandez-en un autre.",
}

/** Appel à Better Auth, qui répond en anglais avec un code. */
export async function account(path: string, body: unknown = {}) {
  const res = await fetch(`/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null)
  if (res?.ok) return
  if (res?.status === 429) throw new ApiError("Trop d'essais. Attendez quelques minutes.")
  const data = await res?.json().catch(() => null)
  throw new ApiError(REFUSALS[data?.code] ?? (res ? "L'opération a échoué. Réessayez." : SILENT))
}

export const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
