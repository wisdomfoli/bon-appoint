import { ImageIcon, TrashIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { localZone } from '../shared/dates.ts'
import { BUSINESS_TYPES, CURRENCIES, type Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { input, parse, WORDS } from './format.ts'
import { TYPE_ICONS } from './icons.ts'
import { imageUrl, shrinkPhoto } from './images.ts'

const zones = (current: string) => [...new Set([current, ...Intl.supportedValuesOf('timeZone')])].sort()
const currencyName = new Intl.DisplayNames('fr', { type: 'currency' })

type Props = { settings: Settings | null; locked: boolean; onSaved: () => Promise<void> }

export function SettingsForm({ settings: s, locked, onSaved }: Props) {
  const [error, setError] = useState('')
  const [logo, setLogo] = useState(s?.logo ?? '')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(false), 2000)
    return () => clearTimeout(timer)
  }, [done])

  async function pickLogo(file: File | undefined) {
    if (!file) return
    try {
      setLogo(await shrinkPhoto(file))
      setError('')
    } catch {
      setError("Ce logo n'est pas lisible. Essayez un fichier JPEG ou PNG.")
    }
  }

  async function save(form: FormData) {
    const defaultTax = parse(form.get('defaultTax'), 100)
    if (defaultTax === null) return setError('Le taux de TVA doit être un nombre, par exemple 18.')
    const field = (name: string) => String(form.get(name) ?? '')
    setBusy(true)
    setDone(false)
    setError('')
    try {
      const saved = await api<Settings>('PUT', '/settings', {
        settings: {
          type: field('type'),
          name: field('name'),
          address: field('address'),
          phone: field('phone'),
          taxId: field('taxId'),
          logo,
          currency: s && locked ? s.currency : field('currency'),
          // Au premier réglage, celui de l'appareil : inutile de poser la question.
          timeZone: s ? field('timeZone') : localZone(),
          defaultTax,
          footer: field('footer'),
        },
        examples: form.has('examples'),
      })
      setLogo(saved.logo)
      await onSaved()
      setDone(true)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        void save(new FormData(e.currentTarget))
      }}
    >
      <fieldset className="types">
        <legend>Type de commerce</legend>
        {BUSINESS_TYPES.map((type) => {
          const TypeIcon = TYPE_ICONS[type]
          return (
            <label key={type}>
              <input type="radio" name="type" value={type} required defaultChecked={s?.type === type} />
              <TypeIcon weight="light" aria-hidden />
              <b>{WORDS[type].name}</b>
              <span>{WORDS[type].about}</span>
            </label>
          )
        })}
      </fieldset>
      <label>
        Nom du commerce
        <input name="name" required maxLength={80} defaultValue={s?.name} autoComplete="organization" />
      </label>
      <fieldset>
        <legend>Logo (facultatif)</legend>
        <div className="picture">
          <span className="thumb own">{logo ? <img src={imageUrl({ image: logo, name: '' })} alt="Votre logo" /> : <ImageIcon aria-hidden />}</span>
          <div className="actions">
            <label className="file">
              <ImageIcon aria-hidden /> {logo ? 'Changer le logo' : 'Ajouter un logo'}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  void pickLogo(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            {logo && (
              <button type="button" className="quiet danger" onClick={() => setLogo('')}>
                <TrashIcon aria-hidden /> Retirer
              </button>
            )}
          </div>
          <small>Il s'affiche dans le menu et s'imprime sur les factures.</small>
        </div>
      </fieldset>
      <div className="row">
        <label>
          Devise
          <select name="currency" defaultValue={s?.currency ?? 'XOF'} disabled={locked}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {currencyName.of(c)}
              </option>
            ))}
          </select>
          {locked && <small>Elle ne change plus une fois les prix saisis.</small>}
        </label>
        <label>
          TVA par défaut (%)
          <input name="defaultTax" required inputMode="decimal" defaultValue={input(s?.defaultTax ?? 0, 100)} />
          <small>Les prix sont saisis taxe comprise. Mettez 0 si vous n'êtes pas assujetti.</small>
        </label>
      </div>
      {s && (
        <label>
          Fuseau horaire
          <select name="timeZone" defaultValue={s.timeZone}>
            {zones(s.timeZone).map((z) => (
              <option key={z} value={z}>
                {z.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          <small>Il décide du jour où une vente est comptée. Choisissez la ville la plus proche.</small>
        </label>
      )}
      <details open={!!s}>
        <summary>Ce qui s'imprime sur les factures</summary>
        <div className="form">
          <label>
            Adresse
            <input name="address" maxLength={200} defaultValue={s?.address} autoComplete="street-address" />
          </label>
          <div className="row">
            <label>
              Téléphone
              <input name="phone" type="tel" maxLength={40} defaultValue={s?.phone} autoComplete="tel" />
            </label>
            <label>
              Numéro fiscal (NIF, SIRET…)
              <input name="taxId" maxLength={60} defaultValue={s?.taxId} />
            </label>
          </div>
          <label>
            Message en bas des factures
            <input name="footer" maxLength={300} defaultValue={s?.footer ?? 'Merci de votre visite.'} />
          </label>
        </div>
      </details>
      {!s && (
        <label className="check">
          <input type="checkbox" name="examples" />
          Ajouter des articles d'exemple, pour essayer
        </label>
      )}
      <p className="error" role="alert">
        {error}
      </p>
      <BusyButton className="primary" busy={busy} done={done}>
        {s ? 'Enregistrer les réglages' : 'Ouvrir la caisse'}
      </BusyButton>
    </form>
  )
}
