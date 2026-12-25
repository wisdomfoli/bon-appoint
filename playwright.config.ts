import { defineConfig } from '@playwright/test'

// Base jetable, effacée à chaque lancement : jamais celle de la vraie caisse.
const data = 'node_modules/.e2e'
const port = '4399'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // Chrome est déjà sur les machines GitHub : rien à télécharger.
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', locale: 'fr-FR', actionTimeout: 10_000 },
  webServer: {
    // Écrit pour marcher aussi dans l'invite de commandes Windows.
    command: `node -e "fs.rmSync('${data}', { recursive: true, force: true })" && npm start`,
    url: `http://localhost:${port}/api/commerces`,
    env: { PORT: port, CAISSE_DATA: data },
  },
})
