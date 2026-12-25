import { PlusIcon, SignOutIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import type { CommerceSummary } from '../shared/types.ts'
import { account, api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { WORDS } from './format.ts'
import { TYPE_ICONS } from './icons.ts'

export function Commerces() {
  const [list, setList] = useState<CommerceSummary[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setList(await api<CommerceSummary[]>('GET', ''))
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }, [])
  useEffect(() => void load(), [load])

  async function add() {
    setBusy(true)
    try {
      // Un ajout abandonné avant les réglages est repris, au lieu d'en créer un autre.
      const { id } = list?.find((c) => !c.type) ?? (await api<{ id: string }>('POST', ''))
      location.assign(`/commerces/${id}`)
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  async function signOut() {
    try {
      await account('/sign-out')
      location.assign('/')
    } catch (err) {
      setError(message(err))
    }
  }

  return (
    <main className="commerces">
      <header className="head">
        <h1>Mes commerces</h1>
        {list && (
          <button className="quiet" onClick={() => void signOut()}>
            <SignOutIcon aria-hidden /> Se déconnecter
          </button>
        )}
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!list && error && <button onClick={() => void load()}>Réessayer</button>}
      {list && (
        <>
          {!list.some((c) => c.type) && <p>Ajoutez votre premier commerce : une boutique, un restaurant ou un service.</p>}
          <ul>
            {list.map(({ id, name, type }) => {
              if (!type) return null
              const TypeIcon = TYPE_ICONS[type]
              return (
                <li key={id}>
                  <a href={`/commerces/${id}`}>
                    <TypeIcon aria-hidden />
                    <span>
                      <b>{name}</b>
                      {WORDS[type].name}
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
          <BusyButton className="primary" type="button" busy={busy} onClick={() => void add()}>
            <PlusIcon aria-hidden /> Ajouter un commerce
          </BusyButton>
        </>
      )}
    </main>
  )
}
