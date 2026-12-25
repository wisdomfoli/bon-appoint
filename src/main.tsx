import '@fontsource/montserrat/400.css'
import '@fontsource/montserrat/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './Root.tsx'
import './style.css'

// Rouvre l'application sans connexion. En développement, il servirait d'anciens fichiers.
if (import.meta.env.PROD) void navigator.serviceWorker?.register('/sw.js')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
