import { defineConfig } from '@playwright/test'

// Base jetable, effacée à chaque lancement : jamais celle de la vraie caisse.
export const data = 'node_modules/.e2e'
export const port = '4399'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // Large : une machine occupée ailleurs ne doit pas faire échouer un parcours correct.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  // Chrome est déjà sur les machines GitHub : rien à télécharger.
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', locale: 'fr-FR', timezoneId: 'Africa/Lome', actionTimeout: 20_000 },
  webServer: {
    // Écrit pour marcher aussi dans l'invite de commandes Windows. Les messages envoyés se lisent dans le journal.
    command: `node -e "fs.rmSync('${data}', { recursive: true, force: true }); fs.mkdirSync('${data}')" && npm start > "${data}/journal.txt"`,
    url: `http://localhost:${port}/api/auth/ok`,
    timeout: 180_000,
    env: { VITE_WHATSAPP: '22800000000', PORT: port, CAISSE_DATA: data },
  },
})
