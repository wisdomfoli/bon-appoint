import type { Shortage } from '../shared/types.ts'

export class ApiError extends Error {
  shortages?: Shortage[]
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null)
  const data = await res?.json().catch(() => null)
  if (res?.ok && data) return data as T
  // Session finie (caisse redémarrée, code changé) : l'application affiche l'écran du code.
  if (res?.status === 401) window.dispatchEvent(new Event('caisse-verrouillee'))
  const err = new ApiError(data?.error ?? 'La caisse ne répond pas. Vérifiez que le programme est lancé, puis réessayez.')
  err.shortages = data?.shortages
  throw err
}

export const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
