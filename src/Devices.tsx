import { DeviceTabletIcon, TrashIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import type { Device } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { ConfirmDialog, Dialog } from './Dialog.tsx'
import { dayTime, time } from './format.ts'

type Props = { hasSellers: boolean; timeZone: string; refresh: (done?: string) => Promise<void> }

export function Devices({ hasSellers, timeZone, refresh }: Props) {
  const [list, setList] = useState<Device[]>([])
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null)
  const [removing, setRemoving] = useState<Device | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => api<Device[]>('GET', '/devices').then(setList, (err) => setError(message(err))), [])
  useEffect(() => void load(), [load])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  const remove = (device: Device) =>
    run(async () => {
      await api('DELETE', `/devices/${device.id}`)
      await Promise.all([load(), refresh('Appareil retiré.')])
    })

  return (
    <section className="panel">
      <h2>Appareils</h2>
      <p>
        Autorisez le téléphone, la tablette ou l'ordinateur de vos vendeurs. L'appareil n'ouvre que cette caisse, jamais votre
        compte.
        {!hasSellers && ' Sans vendeur enregistré, il peut vendre, mais pas toucher au stock ni aux réglages.'}
      </p>
      {list.length > 0 && (
        <ul className="sellers">
          {list.map((d) => (
            <li key={d.id}>
              <span>
                <b>{d.name}</b> <small>{d.current ? 'Cet appareil' : `Vu le ${dayTime(d.seenAt, timeZone)}`}</small>
              </span>
              <button className="quiet danger" aria-label={`Retirer ${d.name}`} disabled={busy} onClick={() => setRemoving(d)}>
                <TrashIcon aria-hidden /> Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <BusyButton type="button" busy={busy} onClick={() => void run(async () => setCode(await api('POST', '/devices/code')))}>
        <DeviceTabletIcon aria-hidden /> Autoriser un appareil
      </BusyButton>

      {code && (
        <Dialog
          title="Autoriser un appareil"
          onClose={() => {
            setCode(null)
            void load()
          }}
        >
          <ol className="steps">
            <li>
              Sur l'autre appareil, ouvrez <b>{location.host}/appareil</b>
            </li>
            <li>Tapez ce code :</li>
          </ol>
          <p className="code">
            {code.code.slice(0, 4)} {code.code.slice(4)}
          </p>
          <p>Il sert une seule fois, jusqu'à {time(code.expiresAt, timeZone)}.</p>
        </Dialog>
      )}
      {removing && (
        <ConfirmDialog
          title={`Retirer ${removing.name} ?`}
          text={
            removing.current
              ? "C'est l'appareil que vous utilisez : cette caisse va se fermer ici. Il faudra un nouveau code pour l'autoriser."
              : "Il n'ouvrira plus cette caisse. Une commande commencée dessus et pas encore gardée sera perdue."
          }
          action="Retirer"
          onConfirm={() => void remove(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  )
}
