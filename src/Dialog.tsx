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
