import { useEffect, useState } from 'react'
import { ForgottenPassword, LinkDevice, SignIn, SignUp } from './Account.tsx'
import { commerceId } from './api.ts'
import { App } from './App.tsx'
import { Commerces } from './Commerces.tsx'
import { Home } from './Home.tsx'
import { forgetStates } from './offline.ts'

export function Root() {
  const [signedOut, setSignedOut] = useState(false)
  const [removed, setRemoved] = useState(false)
  useEffect(() => {
    const signOut = () => {
      forgetStates()
      setSignedOut(true)
    }
    const remove = () => {
      forgetStates()
      setRemoved(true)
    }
    // Lien d'invitation ou de mot de passe collé dans un onglet déjà ouvert sur la même page. Ailleurs, « # » mène à une partie de la page.
    const reload = () => {
      if (/^\/(inscription|mot-de-passe)$/.test(location.pathname)) location.reload()
    }
    window.addEventListener('compte-deconnecte', signOut)
    window.addEventListener('appareil-retire', remove)
    window.addEventListener('hashchange', reload)
    return () => {
      window.removeEventListener('compte-deconnecte', signOut)
      window.removeEventListener('appareil-retire', remove)
      window.removeEventListener('hashchange', reload)
    }
  }, [])
  if (location.pathname === '/inscription') return <SignUp />
  if (location.pathname === '/mot-de-passe') return <ForgottenPassword />
  if (location.pathname === '/connexion') return <SignIn onOpen={() => location.assign('/')} />
  if (removed || location.pathname === '/appareil') return <LinkDevice removed={removed} />
  // Un lien de confirmation périmé revient ici avec « ?error=… » : la connexion l'explique.
  if (signedOut && !commerceId() && !new URLSearchParams(location.search).has('error')) return <Home />
  if (signedOut) return <SignIn onOpen={() => setSignedOut(false)} />
  return commerceId() ? <App /> : <Commerces />
}
