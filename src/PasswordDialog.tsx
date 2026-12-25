import { useState, type ReactNode } from 'react'
import { message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'

/** `run` rend un message à afficher pour rester dans la fenêtre. Sans message, elle se ferme. */
type Action = { label: ReactNode; danger?: boolean; run: (password: string) => Promise<string | void> }
type Props = { title: string; text: string; actions: Action[]; onClose: () => void }

/** Demande le mot de passe du compte avant une action sensible. Entrée lance la première action. */
export function PasswordDialog({ title, text, actions, onClose }: Props) {
  const [busy, setBusy] = useState(-1)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  async function send(index: number, password: string) {
    setBusy(index)
    setError('')
    setDone('')
    try {
      const said = await actions[index].run(password)
      if (!said) return onClose()
      setDone(said)
    } catch (err) {
      setError(message(err))
    }
    setBusy(-1)
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="form confirm"
        onSubmit={(e) => {
          e.preventDefault()
          const { submitter } = e.nativeEvent as SubmitEvent
          void send(Number((submitter as HTMLButtonElement | null)?.value ?? 0), String(new FormData(e.currentTarget).get('password')))
        }}
      >
        <p>{text}</p>
        <label>
          Mot de passe de votre compte
          <input name="password" type="password" data-focus required maxLength={128} autoComplete="current-password" />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {done && <p role="status">{done}</p>}
        <div className="actions">
          {actions.map(({ label, danger }, i) => (
            <BusyButton
              key={i}
              value={i}
              className={danger ? 'primary danger' : actions.length === 1 ? 'primary' : undefined}
              busy={busy === i}
              disabled={busy >= 0}
            >
              {label}
            </BusyButton>
          ))}
        </div>
      </form>
    </Dialog>
  )
}
