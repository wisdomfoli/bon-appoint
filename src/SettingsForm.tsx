import { useState } from 'react'
import { BUSINESS_TYPES, CURRENCIES, type Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { input, parse, WORDS } from './format.ts'
import { TYPE_ICONS } from './icons.ts'

const currencyName = new Intl.DisplayNames('fr', { type: 'currency' })

type Props = { settings: Settings | null; locked: boolean; onSaved: () => Promise<void> }

export function SettingsForm({ settings: s, locked, onSaved }: Props) {
  const [status, setStatus] = useState({ text: '', error: false })

  async function save(form: FormData) {
    const defaultTax = parse(form.get('defaultTax'), 100)
    if (defaultTax === null) return setStatus({ text: 'Le taux de TVA doit être un nombre, par exemple 18.', error: true })
    const field = (name: string) => String(form.get(name) ?? '')
    try {
      await api('PUT', '/settings', {
        settings: {
          type: field('type'),
          name: field('name'),
          address: field('address'),
          phone: field('phone'),
          taxId: field('taxId'),
          currency: s && locked ? s.currency : field('currency'),
          defaultTax,
          footer: field('footer'),
        },
        examples: form.has('examples'),
      })
      setStatus({ text: 'Réglages enregistrés.', error: false })
      await onSaved()
    } catch (err) {
      setStatus({ text: message(err), error: true })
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
              <TypeIcon weight="duotone" aria-hidden />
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
      <p className={status.error ? 'error' : 'done'} role="status">
        {status.text}
      </p>
      <button className="primary">{s ? 'Enregistrer les réglages' : 'Ouvrir la caisse'}</button>
    </form>
  )
}
