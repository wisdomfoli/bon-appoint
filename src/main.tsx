import '@fontsource/montserrat/400.css'
import '@fontsource/montserrat/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { commerceId } from './api.ts'
import { App } from './App.tsx'
import { Commerces } from './Commerces.tsx'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {commerceId() ? <App /> : <Commerces />}
  </StrictMode>,
)
