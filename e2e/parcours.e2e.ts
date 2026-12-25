import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { data, port } from '../playwright.config.ts'

const EMAIL = 'ama@essai.test'
let password = 'mangue-verte-42'

const lastLink = () => readFileSync(`${data}/journal.txt`, 'utf8').match(/http:\/\/localhost:\d+\/\S*(verify-email|mot-de-passe)\S+/g)?.at(-1) ?? ''
async function signIn(page: Page) {
  await page.goto('/')
  await page.getByLabel('Adresse mail').fill(EMAIL)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('heading', { name: 'Mes commerces' })).toBeVisible()
}

test('invitation, inscription, confirmation et mot de passe oublié', async ({ page }) => {
  await page.goto('/inscription')
  await expect(page.getByRole('heading', { name: 'Il faut une invitation' })).toBeVisible()

  const invite = execSync(`npm run -s inviter -- ${EMAIL}`, { env: { ...process.env, PORT: port, CAISSE_DATA: data }, encoding: 'utf8' })
  await page.goto(invite.match(/http\S+/)![0])
  await page.getByLabel('Adresse mail').fill('autre@essai.test')
  await page.getByLabel('Choisissez un mot de passe').fill(password)
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.getByText('envoyée à une autre adresse')).toBeVisible()
  await page.getByLabel('Adresse mail').fill(EMAIL)
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.getByRole('heading', { name: 'Regardez vos messages' })).toBeVisible()
  await expect.poll(lastLink).toContain('verify-email')
  await page.goto(lastLink())
  await expect(page.getByText('Ajoutez votre premier commerce')).toBeVisible()

  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click()
  await page.getByLabel('Adresse mail').fill(EMAIL)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(page.getByText('un lien vient de partir')).toBeVisible()
  await expect.poll(lastLink).toContain('mot-de-passe')
  // Collé dans le même onglet, déjà sur cette page.
  await page.evaluate((url) => location.assign(url), lastLink())
  password = 'ananas-bien-mur-7'
  await page.getByLabel('Choisissez un mot de passe').fill(password)
  await page.getByRole('button', { name: 'Enregistrer ce mot de passe' }).click()
  await page.getByRole('link', { name: 'Se connecter' }).click()

  await page.getByLabel('Adresse mail').fill(EMAIL)
  await page.getByLabel('Mot de passe', { exact: true }).fill('mangue-verte-42')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByText('Adresse ou mot de passe faux.')).toBeVisible()
  await signIn(page)
})

test('du premier lancement à l’avoir', async ({ page }) => {
  await signIn(page)
  await expect(page).toHaveTitle('Bon Appoint')
  await page.getByRole('button', { name: 'Ajouter un commerce' }).click()
  await page.getByRole('radio', { name: 'Boutique' }).check()
  await page.getByLabel('Nom du commerce').fill('Boutique Essai')
  await page.getByLabel('Ajouter un logo').setInputFiles('src/images/pain.webp')
  await expect(page.getByAltText('Votre logo')).toBeVisible()
  await page.getByLabel("Ajouter des articles d'exemple").check()
  await page.getByRole('button', { name: 'Ouvrir la caisse' }).click()

  await expect(page.getByRole('heading', { name: 'Comment ça marche' })).toBeVisible()
  await expect(page.getByText('ce qui est cassé')).toBeVisible()
  await page.getByRole('button', { name: 'Aller à la caisse' }).click()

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
  await expect(page.getByText('Commande vidée.')).toBeVisible()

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
  await expect(page.getByText('Vente enregistrée.')).toBeVisible()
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
  await expect(page.getByText('Facture annulée, avoir créé.')).toBeVisible()
  await page.getByRole('dialog', { name: /Avoir A-\d{4}-0001/ }).getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('button', { name: 'Caisse', exact: true }).click()
  await expect(savon).toContainText(`Reste ${stock}`)

  // Réglages : le bouton tourne pendant l'envoi, puis confirme.
  await page.getByRole('button', { name: 'Réglages' }).click()
  await page.route('**/api/commerces/*/settings', async (route) => {
    await new Promise((ok) => setTimeout(ok, 500))
    await route.continue()
  })
  await page.getByLabel('Téléphone').fill('90 00 00 00')
  const save = page.getByRole('button', { name: 'Enregistrer les réglages' })
  await save.click()
  await expect(save).toBeDisabled()
  await expect(save).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByText('Réglages enregistrés.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Enregistré', exact: true })).toBeEnabled()
  await expect(save).toBeEnabled()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Télécharger une sauvegarde' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^caisse-.*\.db$/)
  expect(readFileSync(await download.path()).subarray(0, 15).toString()).toBe('SQLite format 3')
})

test('remise, clôture et codes vendeurs', async ({ page }) => {
  await signIn(page)
  await page.getByRole('link', { name: 'Boutique Essai' }).click()
  const savon = page.getByRole('region', { name: 'Articles' }).getByRole('button', { name: /Savon/ })
  const ticket = page.getByRole('complementary', { name: 'Commande en cours' })
  await savon.click()
  await savon.click()
  await ticket.getByRole('button', { name: 'Remise sur Savon' }).click()
  await page.getByLabel('Remise (%)').fill('10')
  await page.getByRole('button', { name: 'Appliquer la remise' }).click()
  await expect(page.getByText('Remise appliquée.')).toBeVisible()
  await ticket.getByRole('button', { name: 'Remise sur le total' }).click()
  await page.getByText('Montant', { exact: true }).click()
  await page.getByLabel('Remise (XOF)').fill('30')
  await page.getByRole('button', { name: 'Appliquer la remise' }).click()
  await expect(ticket.getByText('Total 600 F CFA')).toBeVisible()
  await ticket.getByRole('button', { name: 'Encaisser' }).click()
  await page.getByRole('button', { name: 'Valider le paiement' }).click()
  const invoice = page.getByRole('dialog', { name: /Facture F-/ })
  await expect(invoice.getByText('Sous-total')).toBeVisible()
  await invoice.getByRole('button', { name: 'Vente suivante' }).click()

  await page.getByRole('button', { name: 'Ventes' }).click()
  await page.getByRole('button', { name: 'Mois', exact: true }).click()
  await expect(page.getByText('Total du mois')).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter pour Excel' }).click()])
  expect(readFileSync(await file.path(), 'utf8')).toMatch(/Facture;.*;Espèces;100;600;0;600\r\n/)
  await page.getByRole('button', { name: 'Clôturer la caisse' }).click()
  await page.getByLabel('Espèces dans la caisse au départ').fill('1000')
  await page.getByLabel('Espèces comptées').fill('1500')
  await page.getByLabel('Espèces laissées pour la prochaine fois').fill('1000')
  await expect(page.getByText('Il manque 100 F CFA')).toBeVisible()
  await page.getByRole('button', { name: 'Enregistrer la clôture' }).click()
  await expect(page.getByRole('cell', { name: 'Il manque 100 F CFA' })).toBeVisible()
  await expect(page.getByText('500 F CFA retirés')).toBeVisible()

  const add = async (name: string, code: string) => {
    await page.getByRole('button', { name: 'Ajouter un vendeur' }).click()
    await page.getByLabel('Nom', { exact: true }).fill(name)
    await page.getByLabel('Code (4 à 8 chiffres)').fill(code)
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(page.getByRole('button', { name: `Retirer ${name}` })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Réglages' }).click()
  await add('Afi', '1234')
  await add('Koffi', '5678')

  // La commande commencée survit au changement de vendeur.
  await page.getByRole('button', { name: 'Caisse', exact: true }).click()
  await savon.click()
  await page.getByRole('button', { name: 'Afi : verrouiller la caisse' }).click()
  await expect(page.getByRole('heading', { name: 'Boutique Essai' })).toBeVisible()
  await expect(page).toHaveTitle('Boutique Essai | Bon Appoint')
  await page.getByText('Koffi').click()
  await page.getByLabel('Code').fill('1111')
  await page.getByRole('button', { name: 'Ouvrir la caisse' }).click()
  await expect(page.getByText('Code faux.')).toBeVisible()
  await page.getByLabel('Code').fill('5678')
  await page.getByRole('button', { name: 'Ouvrir la caisse' }).click()
  await expect(ticket.getByRole('listitem')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Réglages' })).toBeHidden()
  await expect(page.getByRole('button', { name: /changer de commerce/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'Aide' }).click()
  await expect(page.getByRole('heading', { name: 'Comment ça marche' })).toBeVisible()
  await page.getByRole('button', { name: 'Aller à la caisse' }).click()
  await ticket.getByRole('button', { name: 'Encaisser' }).click()
  await page.getByRole('button', { name: 'Valider le paiement' }).click()
  await expect(page.getByText('Servi par Koffi')).toBeVisible()
  await page.getByRole('button', { name: 'Vente suivante' }).click()
  await page.getByRole('button', { name: 'Ventes' }).click()
  await page.getByRole('button', { name: /^F-\d{4}-0003$/ }).click()
  await expect(page.getByRole('button', { name: 'Imprimer le ticket' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Annuler cette facture' })).toBeHidden()
})

test('un deuxième commerce a ses propres articles et vendeurs', async ({ page }) => {
  await signIn(page)
  // Un ajout abandonné ne laisse pas de commerce vide derrière lui.
  await page.getByRole('button', { name: 'Ajouter un commerce' }).click()
  await expect(page.getByRole('radio', { name: 'Restaurant' })).toBeVisible()
  const unfinished = page.url()
  await page.goto('/')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Ajouter un commerce' }).click()
  await expect(page).toHaveURL(unfinished)

  await page.getByRole('radio', { name: 'Restaurant' }).check()
  await page.getByLabel('Nom du commerce').fill('Resto Essai')
  await page.getByLabel("Ajouter des articles d'exemple").check()
  await page.getByRole('button', { name: 'Ouvrir la caisse' }).click()
  await page.getByRole('button', { name: 'Aller à la caisse' }).click()
  const items = page.getByRole('region', { name: 'Articles' })
  await expect(items.getByRole('heading', { name: 'Resto Essai' })).toBeVisible()
  await expect(items.getByRole('button', { name: /Savon/ })).toHaveCount(0)

  // Changer de commerce prévient si une commande serait perdue.
  const change = page.getByRole('button', { name: 'Resto Essai : changer de commerce' })
  const other = page.getByRole('dialog', { name: 'Changer de commerce' }).getByRole('link', { name: /Boutique Essai/ })
  await items.getByRole('button', { name: /Reste/ }).first().click()
  await change.click()
  await other.click()
  const confirm = page.getByRole('dialog', { name: 'Quitter Resto Essai ?' })
  await confirm.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('complementary').getByRole('listitem')).toHaveCount(1)
  await change.click()
  await other.click()
  await confirm.getByRole('button', { name: 'Quitter' }).click()
  await expect(page.getByRole('heading', { name: 'Boutique Essai' })).toBeVisible()
  await expect(page.getByText('Qui est à la caisse ?')).toBeVisible()
  await page.getByRole('link', { name: 'Mes commerces' }).click()

  // Trois ventes de 700, 600 et 350 F dans la boutique, dont une annulée. Rien dans le resto.
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('link', { name: /Boutique Essai/ })).toContainText('950 F CFA')
  await expect(page.getByRole('link', { name: /Resto Essai/ })).toContainText('0 F CFA')
  await expect(page.getByRole('definition')).toHaveText('950 F CFA')

  // Archiver, télécharger, rétablir.
  await page.getByRole('button', { name: 'Archiver Boutique Essai' }).click()
  const archive = page.getByRole('dialog', { name: 'Archiver Boutique Essai ?' })
  const [copy] = await Promise.all([page.waitForEvent('download'), archive.getByRole('link', { name: 'Télécharger ses données' }).click()])
  expect(readFileSync(await copy.path()).subarray(0, 15).toString()).toBe('SQLite format 3')
  await archive.getByRole('button', { name: 'Archiver' }).click()
  const archived = page.getByRole('region', { name: 'Commerces archivés' })
  await expect(archived.getByText(/Sera effacé le/)).toBeVisible()
  await expect(page.getByRole('definition')).toHaveText('0 F CFA')
  await archived.getByRole('button', { name: 'Rétablir Boutique Essai' }).click()
  await expect(archived).toBeHidden()
  await expect(page.getByRole('link', { name: /Boutique Essai/ })).toBeVisible()

  await page.goto('/commerces/inconnu')
  await expect(page.getByText('Commerce introuvable.')).toBeVisible()
  await page.getByRole('link', { name: 'Mes commerces' }).click()
  await expect(page.getByRole('heading', { name: 'Mes commerces' })).toBeVisible()
})
