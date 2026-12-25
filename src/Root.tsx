import { useEffect, useState } from 'react'
import { ForgottenPassword, SignIn, SignUp } from './Account.tsx'
import { commerceId } from './api.ts'
import { App } from './App.tsx'
import { Commerces } from './Commerces.tsx'

export function Root() {
  const [signedOut, setSignedOut] = useState(false)
  useEffect(() => {
    const signOut = () => setSignedOut(true)
    // Lien d'invitation ou de mot de passe collé dans un onglet déjà ouvert sur la même page.
    const reload = () => location.reload()
    window.addEventListener('compte-deconnecte', signOut)
    window.addEventListener('hashchange', reload)
    return () => {
      window.removeEventListener('compte-deconnecte', signOut)
      window.removeEventListener('hashchange', reload)
    }
  }, [])
  if (location.pathname === '/inscription') return <SignUp />
  if (location.pathname === '/mot-de-passe') return <ForgottenPassword />
  if (signedOut) return <SignIn onOpen={() => setSignedOut(false)} />
  return commerceId() ? <App /> : <Commerces />
}
