import { StorefrontIcon } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { account, commerces, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { Showcase } from './Showcase.tsx'

const token = () => location.hash.slice(1)

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="lock">
      <Showcase type="tous" />
      <div className="form">
        <header>
          <span className="logo">
            <StorefrontIcon aria-hidden />
          </span>
          <p className="brand">Bon Appoint</p>
          <p>Vos ventes, votre stock et vos factures, pour tous vos commerces.</p>
        </header>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  )
}

/** Formulaire envoyé au serveur : il bloque le bouton pendant l'envoi et affiche le refus. */
function Form({ action, onSend, children }: { action: string; onSend: (form: FormData) => Promise<void>; children: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(form: FormData) {
    setBusy(true)
    setError('')
    try {
      await onSend(form)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(new FormData(e.currentTarget))
      }}
    >
      {children}
      <p className="error" role="alert">
        {error}
      </p>
      <BusyButton className="primary" busy={busy}>
        {action}
      </BusyButton>
    </form>
  )
}

const Email = () => (
  <label>
    Adresse mail
    <input name="email" type="email" required autoComplete="username" />
  </label>
)

function Password({ create }: { create?: boolean }) {
  const [shown, setShown] = useState(false)
  return (
    <>
      <label>
        {create ? 'Choisissez un mot de passe' : 'Mot de passe'}
        <input
          name="password"
          type={shown ? 'text' : 'password'}
          required
          minLength={create ? 10 : undefined}
          maxLength={128}
          autoComplete={create ? 'new-password' : 'current-password'}
        />
        {create && <small>10 caractères au moins. Quelques mots à la suite se retiennent bien.</small>}
      </label>
      <label className="check">
        <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
        Afficher le mot de passe
      </label>
    </>
  )
}

export function SignIn({ onOpen }: { onOpen: () => void }) {
  // Better Auth ajoute « ?error=… » quand un lien de confirmation n'est plus bon.
  const badLink = new URLSearchParams(location.search).has('error')
  return (
    <Page title="Connexion">
      {badLink && <p>Ce lien de confirmation n'est plus valable. Connectez-vous pour en recevoir un autre.</p>}
      <Form
        action="Se connecter"
        onSend={async (form) => {
          await account('/sign-in/email', { email: form.get('email'), password: form.get('password') })
          onOpen()
        }}
      >
        <Email />
        <Password />
      </Form>
      <a href="/mot-de-passe">Mot de passe oublié ?</a>
      <a href="/appareil">Vendeur ? Relier cet appareil à une caisse</a>
    </Page>
  )
}

export function LinkDevice({ removed }: { removed: boolean }) {
  return (
    <Page title="Relier cet appareil">
      {removed && (
        <p>
          <b>Cet appareil n'est plus autorisé.</b>
        </p>
      )}
      <p>
        Le code se trouve dans Réglages, «&nbsp;Autoriser un appareil&nbsp;». Cet appareil n'ouvrira que cette caisse. Si un compte y est
        connecté, il sera déconnecté.
      </p>
      <Form
        action="Relier cet appareil"
        onSend={async (form) => {
          const { id } = await commerces<{ id: string }>('POST', '/appareil', { code: form.get('code'), name: form.get('name') })
          location.assign(`/commerces/${id}`)
        }}
      >
        <label>
          Code de l'appareil
          <input name="code" className="code" required maxLength={12} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </label>
        <label>
          Nom de l'appareil
          <input name="name" required maxLength={40} autoComplete="off" placeholder="Tablette du comptoir" />
        </label>
      </Form>
      <a href="/connexion">Propriétaire ? Se connecter</a>
    </Page>
  )
}

export function SignUp() {
  const [sent, setSent] = useState('')
  if (sent)
    return (
      <Page title="Regardez vos messages">
        <p>
          Un lien vient de partir à <b>{sent}</b>. Ouvrez-le dans les 24 heures pour confirmer votre adresse et entrer.
        </p>
        <p>
          Rien reçu, ou déjà un compte ? <a href="/">Connectez-vous</a> : si l'adresse reste à confirmer, un nouveau lien part.
        </p>
      </Page>
    )
  if (!token())
    return (
      <Page title="Il faut une invitation">
        <p>Bon Appoint s'ouvre sur invitation pour l'instant. Ouvrez le lien complet que vous avez reçu.</p>
        <a href="/">J'ai déjà un compte</a>
      </Page>
    )
  return (
    <Page title="Créer votre compte">
      <Form
        action="Créer mon compte"
        onSend={async (form) => {
          const email = String(form.get('email'))
          await account('/sign-up/email', { name: email, email, password: form.get('password'), invitation: token() })
          setSent(email)
        }}
      >
        <Email />
        <Password create />
      </Form>
      <a href="/">J'ai déjà un compte</a>
    </Page>
  )
}

export function ForgottenPassword() {
  const [done, setDone] = useState('')
  if (done)
    return (
      <Page title={token() ? 'Mot de passe changé' : 'Regardez vos messages'}>
        <p>{done}</p>
        <a className="button" href="/">
          Se connecter
        </a>
      </Page>
    )
  if (token())
    return (
      <Page title="Nouveau mot de passe">
        <Form
          action="Enregistrer ce mot de passe"
          onSend={async (form) => {
            await account('/reset-password', { token: token(), newPassword: form.get('password') })
            setDone('Vos autres appareils sont déconnectés. Connectez-vous avec le nouveau mot de passe.')
          }}
        >
          <Password create />
        </Form>
        <a href="/mot-de-passe">Demander un autre lien</a>
      </Page>
    )
  return (
    <Page title="Mot de passe oublié">
      <p>Donnez l'adresse de votre compte. Vous recevrez un lien pour choisir un nouveau mot de passe.</p>
      <Form
        action="Envoyer le lien"
        onSend={async (form) => {
          await account('/request-password-reset', { email: form.get('email') })
          setDone(`Si ${String(form.get('email'))} a un compte, un lien vient de partir. Il est valable une heure.`)
        }}
      >
        <Email />
      </Form>
      <a href="/">Revenir à la connexion</a>
    </Page>
  )
}
