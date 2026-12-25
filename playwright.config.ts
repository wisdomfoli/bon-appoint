import { defineConfig } from '@playwright/test'

// Base jetable, effacée à chaque lancement : jamais celle de la vraie caisse.
export const data = 'node_modules/.e2e'
export const port = '4399'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // Chrome est déjà sur les machines GitHub : rien à télécharger.
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', locale: 'fr-FR', actionTimeout: 10_000 },
  webServer: {
    // Écrit pour marcher aussi dans l'invite de commandes Windows. Les messages envoyés se lisent dans le journal.
    command: `node -e "fs.rmSync('${data}', { recursive: true, force: true }); fs.mkdirSync('${data}')" && npm start > "${data}/journal.txt"`,
    url: `http://localhost:${port}/api/auth/ok`,
    env: { PORT: port, CAISSE_DATA: data },
  },
})
