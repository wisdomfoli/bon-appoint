import { KeyIcon, TrashIcon, UserPlusIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Seller } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { ConfirmDialog, Dialog } from './Dialog.tsx'

type Props = { sellers: Seller[]; refresh: (done?: string) => Promise<void> }

export function Sellers({ sellers, refresh }: Props) {
  // null : fermé, 'new' : ajout, sinon le vendeur dont on change le code.
  const [editing, setEditing] = useState<Seller | 'new' | null>(null)
  const [removing, setRemoving] = useState<Seller | null>(null)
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
  const save = (form: FormData) => {
    const code = String(form.get('code'))
    if (editing !== 'new') return run(() => api('PUT', `/sellers/${editing!.id}/code`, { code }), 'Code changé.')
    const role = sellers.length ? form.get('role') : 'gerant'
    return run(() => api('POST', '/sellers', { name: form.get('name'), code, role, password: form.get('password') ?? undefined }), 'Vendeur ajouté.')
  }
  const failed = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )

  return (
    <section className="panel">
      <h2>Vendeurs</h2>
      <p>
        {sellers.length
          ? "Chacun ouvre la caisse avec son code, et son nom s'inscrit sur ses ventes. Un vendeur encaisse, fait des remises et clôture la caisse. Seul un gérant annule une facture, touche au stock et aux réglages."
          : 'Sans vendeur, la caisse est ouverte à tous. Ajoutez-vous en premier : vous serez le gérant, et la caisse demandera un code.'}
      </p>
      {sellers.length > 0 && (
        <ul className="sellers">
          {sellers.map((s) => (
            <li key={s.id}>
              <span>
                <b>{s.name}</b> <small>{s.role === 'gerant' ? 'Gérant' : 'Vendeur'}</small>
              </span>
              <button className="quiet" aria-label={`Changer le code de ${s.name}`} onClick={() => setEditing(s)}>
                <KeyIcon aria-hidden /> Code
              </button>
              <button className="quiet danger" aria-label={`Retirer ${s.name}`} disabled={busy} onClick={() => setRemoving(s)}>
                <TrashIcon aria-hidden /> Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
      {!editing && failed}
      <button
        onClick={() => {
          setError('')
          setEditing('new')
        }}
      >
        <UserPlusIcon aria-hidden /> Ajouter un vendeur
      </button>

      {editing && (
        <Dialog title={editing === 'new' ? 'Nouveau vendeur' : `Code de ${editing.name}`} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              void save(new FormData(e.currentTarget))
            }}
          >
            {editing === 'new' && (
              <label>
                Nom
                <input name="name" data-focus required maxLength={40} autoComplete="off" />
              </label>
            )}
            {editing === 'new' &&
              (sellers.length ? (
                <fieldset className="choices two">
                  <legend>Rôle</legend>
                  <label>
                    <input type="radio" name="role" value="vendeur" defaultChecked /> Vendeur
                  </label>
                  <label>
                    <input type="radio" name="role" value="gerant" /> Gérant
                  </label>
                </fieldset>
              ) : (
                <p>Vous serez gérant. Retenez bien ce code : il ouvre les réglages.</p>
              ))}
            <label>
              Code (4 à 8 chiffres)
              <input
                name="code"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                required
                pattern="\d{4,8}"
                title="De 4 à 8 chiffres"
                maxLength={8}
              />
            </label>
            {editing === 'new' && !sellers.length && (
              <label>
                Mot de passe de votre compte
                <input name="password" type="password" required maxLength={128} autoComplete="current-password" />
              </label>
            )}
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
          text={
            sellers.length === 1
              ? 'La caisse ne demandera plus de code. Les ventes déjà faites gardent ce nom.'
              : 'Son code ne marchera plus. Les ventes déjà faites gardent ce nom.'
          }
          action="Retirer"
          onConfirm={() => void run(() => api('DELETE', `/sellers/${removing.id}`), 'Vendeur retiré.')}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  )
}
