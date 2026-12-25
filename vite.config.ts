import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

/** Ajoute à dist/ le fichier qui garde l'application sur l'appareil, avec la liste de tout ce qu'il doit garder. */
const offline: Plugin = {
  name: 'hors-connexion',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => f !== 'index.html').map((f) => `/${f}`)
    const source = readFileSync('src/sw.js', 'utf8').replace('const FILES = []', `const FILES = ${JSON.stringify(files)}`)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source })
  },
}

export default defineConfig({ plugins: [react(), offline] })
