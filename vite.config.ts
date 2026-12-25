import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// Images et titres de la page d'accueil : inutiles en caisse, elles ne chargent pas les téléphones des vendeurs.
const PUBLIC = /^assets\/((devant|ecran|facture|fond|mots|pieces|stock)-|montserrat-.+-800)/

/** Ajoute à dist/ le fichier qui garde l'application sur l'appareil, avec la liste de tout ce qu'il doit garder. */
const offline: Plugin = {
  name: 'hors-connexion',
  apply: 'build',
  enforce: 'post',
  // La page attend le thème avant de s'afficher : pas d'éclair blanc en sombre.
  transformIndexHtml: { order: 'post', handler: (html) => html.replace('<script type="module"', '<script type="module" blocking="render"') },
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => f !== 'index.html' && !PUBLIC.test(f)).map((f) => `/${f}`)
    const source = readFileSync('src/sw.js', 'utf8').replace('const FILES = []', `const FILES = ${JSON.stringify(files)}`)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source })
  },
}

export default defineConfig({ plugins: [react(), offline] })
