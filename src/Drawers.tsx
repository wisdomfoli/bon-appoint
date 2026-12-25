import { PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Drawer } from '../shared/types.ts'
import { api, commerceId, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { ConfirmDialog, Dialog } from './Dialog.tsx'

/** Tiroir utilisé sur cet appareil. Le champ n'apparaît que s'il y a un choix à faire. */
export function useDrawer(drawers: Drawer[]) {
  const key = `tiroir-${commerceId()}`
  const [chosen, setChosen] = useState(() => Number(localStorage.getItem(key)))
  const drawerId = (drawers.length === 1 ? drawers[0] : drawers.find((d) => d.id === chosen))?.id
  const field = drawers.length > 1 && (
    <label>
      Tiroir-caisse
      <select
        required
        value={drawerId ?? ''}
        onChange={(e) => {
          localStorage.setItem(key, e.target.value)
          setChosen(Number(e.target.value))
        }}
      >
        <option value="" disabled>
          Choisir
        </option>
        {drawers.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  )
  return { drawerId, field }
}

export function Drawers({ drawers, refresh }: { drawers: Drawer[]; refresh: (done?: string) => Promise<void> }) {
  const [editing, setEditing] = useState<Drawer | 'new' | null>(null)
  const [removing, setRemoving] = useState<Drawer | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError('')
    try {
      await action()
      await refresh(done)
      setEditing(null)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  const failed = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )

  return (
    <section className="panel">
      <h2>Tiroirs-caisses</h2>
      <p>Un tiroir par endroit où l'on encaisse des espèces. Chacun se compte et se clôture à part.</p>
      <ul className="sellers">
        {drawers.map((d) => (
          <li key={d.id}>
            <span>
              <b>{d.name}</b>
            </span>
            <button className="quiet" aria-label={`Renommer ${d.name}`} onClick={() => setEditing(d)}>
              <PencilSimpleIcon aria-hidden /> Renommer
            </button>
            {drawers.length > 1 && (
              <button className="quiet danger" aria-label={`Retirer ${d.name}`} disabled={busy} onClick={() => setRemoving(d)}>
                <TrashIcon aria-hidden /> Retirer
              </button>
            )}
          </li>
        ))}
      </ul>
      {!editing && failed}
      <button onClick={() => setEditing('new')}>
        <PlusIcon aria-hidden /> Ajouter un tiroir
      </button>
      {editing && (
        <Dialog
          title={editing === 'new' ? 'Nouveau tiroir' : 'Renommer le tiroir'}
          onClose={() => {
            setEditing(null)
            setError('')
          }}
        >
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              const name = new FormData(e.currentTarget).get('name')
              void run(
                () => (editing === 'new' ? api('POST', '/drawers', { name }) : api('PUT', `/drawers/${editing.id}`, { name })),
                editing === 'new' ? 'Tiroir ajouté.' : 'Tiroir renommé.',
              )
            }}
          >
            <label>
              Nom
              <input
                name="name"
                required
                data-focus
                maxLength={40}
                placeholder="Terrasse"
                defaultValue={editing === 'new' ? '' : editing.name}
              />
            </label>
            {failed}
            <BusyButton className="primary" busy={busy}>
              Enregistrer
            </BusyButton>
          </form>
        </Dialog>
      )}
      {removing && (
        <ConfirmDialog
          title={`Retirer ${removing.name} ?`}
          text="Ses clôtures restent dans l'historique. Il doit être clôturé et vide."
          action="Retirer"
          onConfirm={() => void run(() => api('DELETE', `/drawers/${removing.id}`), 'Tiroir retiré.')}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  )
}
