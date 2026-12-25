import { useEffect, useState, type MouseEvent } from 'react'
import type { CommerceSummary } from '../shared/types.ts'
import { commerceId, commerces, message } from './api.ts'
import { CommerceList } from './Commerces.tsx'
import { Dialog } from './Dialog.tsx'

type Props = { onLeave: (e: MouseEvent<HTMLAnchorElement>) => void; onClose: () => void }

export function SwitchDialog({ onLeave, onClose }: Props) {
  const [list, setList] = useState<CommerceSummary[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    commerces<CommerceSummary[]>('GET').then(setList, (err) => setError(message(err)))
  }, [])
  return (
    <Dialog title="Changer de commerce" onClose={onClose}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <CommerceList
        list={list}
        current={commerceId()}
        onOpen={(e) => {
          if (e.currentTarget.getAttribute('aria-current')) {
            e.preventDefault()
            onClose()
          } else onLeave(e)
        }}
      />
      <a className="button" href="/" onClick={onLeave}>
        Mes commerces
      </a>
    </Dialog>
  )
}
