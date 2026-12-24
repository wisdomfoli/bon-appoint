import { CheckIcon, CircleNotchIcon } from '@phosphor-icons/react'
import type { ComponentProps } from 'react'

type Props = ComponentProps<'button'> & { busy: boolean; done?: boolean }

/** Bouton d'enregistrement : il tourne et se bloque pendant l'envoi, puis montre une coche. */
export function BusyButton({ busy, done, disabled, children, ...props }: Props) {
  return (
    <button {...props} disabled={busy || disabled} aria-busy={busy}>
      {busy ? <CircleNotchIcon weight="bold" className="spin" aria-hidden /> : done && <CheckIcon weight="bold" aria-hidden />}
      <span aria-live="polite">{done ? 'Enregistré' : children}</span>
    </button>
  )
}
