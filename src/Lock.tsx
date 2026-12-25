import { CheckIcon, KeyIcon, StorefrontIcon, UserIcon } from '@phosphor-icons/react'
import { useRef, useState, type MouseEvent } from 'react'
import type { Seller, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { WORDS } from './format.ts'
import { TYPE_ICONS } from './icons.ts'
import { imageUrl } from './images.ts'
import { PasswordDialog } from './PasswordDialog.tsx'
import { Showcase } from './Showcase.tsx'

type Props = {
  settings: Settings
  sellers: Seller[]
  device: boolean
  onOpen: () => Promise<void>
  onLeave: (e: MouseEvent<HTMLAnchorElement>) => void
}

/** Écran affiché tant qu'aucun vendeur n'a donné son code. La commande en cours reste en attente derrière. */
export function Lock({ settings, sellers, device, onOpen, onLeave }: Props) {
  const [id, setId] = useState(sellers.length === 1 ? sellers[0].id : 0)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [asOwner, setAsOwner] = useState(false)
  const [error, setError] = useState('')
  const codeInput = useRef<HTMLInputElement>(null)
  const ShopIcon = TYPE_ICONS[settings.type]

  async function open() {
    setBusy(true)
    setError('')
    try {
      await api('POST', '/login', { id, code })
      await onOpen()
    } catch (err) {
      setCode('')
      setError(message(err))
      setBusy(false)
    }
  }
  return (
    <>
      <main className="lock">
        <Showcase type={settings.type} />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            void open()
          }}
        >
          <header>
            <span className={settings.logo ? 'logo own' : 'logo'}>
              {settings.logo ? <img src={imageUrl({ image: settings.logo, name: '' })} alt="" /> : <ShopIcon aria-hidden />}
            </span>
            <h1>{settings.name}</h1>
            <p>{[WORDS[settings.type].name, settings.address].filter(Boolean).join(', ')}</p>
          </header>
          <fieldset className="choices two cashiers">
            <legend>Qui est à la caisse ?</legend>
            {sellers.map((s) => (
              <label key={s.id}>
                <input
                  type="radio"
                  name="seller"
                  required
                  checked={id === s.id}
                  onChange={() => setId(s.id)}
                  // Au doigt ou à la souris seulement : les flèches du clavier passent d'un vendeur à l'autre.
                  onClick={(e) => e.detail > 0 && codeInput.current?.focus()}
                />
                {id === s.id ? <CheckIcon weight="bold" aria-hidden /> : <UserIcon aria-hidden />}
                <span>{s.name}</span>
              </label>
            ))}
          </fieldset>
          <label>
            Code
            <input
              ref={codeInput}
              className="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              required
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <BusyButton className="primary" busy={busy}>
            Ouvrir la caisse
          </BusyButton>
          <footer>
            {device ? (
              <a href="/connexion" onClick={onLeave}>
                <KeyIcon aria-hidden />
                Propriétaire ? Se connecter
              </a>
            ) : (
              <>
                <button type="button" className="link" onClick={() => setAsOwner(true)}>
                  <KeyIcon aria-hidden />
                  Entrer comme propriétaire
                </button>
                <a href="/" onClick={onLeave}>
                  <StorefrontIcon aria-hidden />
                  Mes commerces
                </a>
              </>
            )}
          </footer>
        </form>
      </main>
      {asOwner && (
        <PasswordDialog
          title="Entrer comme propriétaire"
          text="Vous aurez les droits d'un gérant. Vos ventes porteront le nom « Propriétaire »."
          actions={[
            {
              label: 'Ouvrir la caisse',
              run: async (password) => {
                await api('POST', '/login', { password })
                await onOpen()
              },
            },
          ]}
          onClose={() => setAsOwner(false)}
        />
      )}
    </>
  )
}
