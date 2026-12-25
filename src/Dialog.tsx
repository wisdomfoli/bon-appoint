import { XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, type ReactNode } from 'react'

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    // Sans champ désigné, le navigateur entourerait la croix de fermeture.
    ;(dialog.querySelector<HTMLElement>('[data-focus]') ?? dialog).focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        // React fait remonter l'événement : la fenêtre du dessous se fermerait aussi.
        e.stopPropagation()
        onClose()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" className="round" aria-label="Fermer" onClick={onClose}>
          <XIcon weight="bold" aria-hidden />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export type Question = { title: string; text: ReactNode; extra?: ReactNode; action: string; onConfirm: () => void }

/** Demande un accord avant une perte. Le bouton sûr a le focus : Entrée n'efface rien par accident. */
export function ConfirmDialog({ title, text, extra, action, onConfirm, onClose }: Question & { onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="confirm">
        <p>{text}</p>
        {extra}
        <div className="actions">
          <button data-focus onClick={onClose}>
            Annuler
          </button>
          <button
            className="primary danger"
            onClick={() => {
              onClose()
              onConfirm()
            }}
          >
            {action}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
