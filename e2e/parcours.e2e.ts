import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test('du premier lancement à l’avoir', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('radio', { name: 'Boutique' }).check()
  await page.getByLabel('Nom du commerce').fill('Boutique Essai')
  await page.getByLabel('Ajouter un logo').setInputFiles('src/images/pain.webp')
  await expect(page.getByAltText('Votre logo')).toBeVisible()
  await page.getByLabel("Ajouter des articles d'exemple").check()
  await page.getByRole('button', { name: 'Ouvrir la caisse' }).click()

  const help = page.getByRole('dialog', { name: 'Comment ça marche' })
  await help.getByText('Suivre le stock').click()
  await expect(help.getByText('ce qui est cassé')).toBeVisible()
  await help.getByRole('button', { name: "J'ai compris" }).click()
  await expect(help).toBeHidden()

  // Vider demande un accord.
  const savon = page.getByRole('region', { name: 'Articles' }).getByRole('button', { name: /Savon/ })
  const stock = Number((await savon.innerText()).match(/Reste (\d+)/)![1])
  const ticket = page.getByRole('complementary', { name: 'Commande en cours' })
  await savon.click()
  await ticket.getByRole('button', { name: 'Vider' }).click()
  const confirm = page.getByRole('dialog', { name: /Vider la commande/ })
  await page.keyboard.press('Enter')
  await expect(confirm).toBeHidden()
  await expect(ticket.getByRole('listitem')).toHaveCount(1)
  await ticket.getByRole('button', { name: 'Vider' }).click()
  await confirm.getByRole('button', { name: 'Vider' }).click()
  await expect(ticket.getByRole('listitem')).toHaveCount(0)

  // Mise en attente, reprise, encaissement.
  await savon.click()
  await savon.click()
  await ticket.getByLabel('Nom du client').fill('Ama')
  await ticket.getByRole('button', { name: 'Mettre en attente' }).click()
  await expect(page.getByRole('status').getByText('Commande gardée.')).toBeVisible()
  await page.getByRole('button', { name: /^Ama/ }).click()
  await ticket.getByRole('button', { name: 'Encaisser' }).click()
  await page.getByLabel('Montant reçu').fill('5000')
  await page.getByRole('button', { name: 'Valider le paiement' }).click()

  const invoice = page.getByRole('dialog', { name: /Facture F-\d{4}-0001/ })
  await expect(invoice.getByText('Paiement enregistré')).toBeVisible()
  const logo = invoice.locator('header img')
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await invoice.getByRole('button', { name: 'Vente suivante' }).click()
  await expect(savon).toContainText(`Reste ${stock - 2}`)

  // Annulation avec retour en stock.
  await page.getByRole('button', { name: 'Ventes' }).click()
  await page.getByRole('button', { name: /F-\d{4}-0001/ }).click()
  await page.getByRole('button', { name: 'Annuler cette facture' }).click()
  await page.getByLabel('Raison').fill('Essai')
  await page.getByRole('button', { name: "Créer l'avoir" }).click()
  await page.getByRole('dialog', { name: /Avoir A-\d{4}-0001/ }).getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('button', { name: 'Caisse' }).click()
  await expect(savon).toContainText(`Reste ${stock}`)

  // Réglages : le bouton tourne pendant l'envoi, puis confirme.
  await page.getByRole('button', { name: 'Réglages' }).click()
  await page.route('**/api/settings', async (route) => {
    await new Promise((ok) => setTimeout(ok, 500))
    await route.continue()
  })
  await page.getByLabel('Téléphone').fill('90 00 00 00')
  const save = page.getByRole('button', { name: 'Enregistrer les réglages' })
  await save.click()
  await expect(save).toBeDisabled()
  await expect(save).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('button', { name: 'Enregistré', exact: true })).toBeEnabled()
  await expect(save).toBeEnabled()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Télécharger une sauvegarde' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^caisse-.*\.db$/)
  expect(readFileSync(await download.path()).subarray(0, 15).toString()).toBe('SQLite format 3')
})
