// Code du gérant oublié : retire tous les vendeurs d'un commerce, qui s'ouvre alors sans code. Ses ventes ne changent pas.
import { resolve } from 'node:path'
import { openAccounts } from './accounts.ts'
import { openCommerces } from './commerces.ts'
import { printMail } from './courrier.ts'

const dir = resolve(process.env.CAISSE_DATA ?? 'data')
const accounts = await openAccounts(dir, 'http://localhost', printMail)
const commerces = openCommerces(dir, accounts.owner)
const wanted = process.argv[2]
const found = commerces.list().filter((c) => !wanted || c.id === wanted || c.name === wanted)
if (found.length === 1) {
  const { changes } = commerces.db(found[0].id).prepare('DELETE FROM sellers').run()
  console.log(`${found[0].name} : ${changes} vendeur(s) retiré(s). Rechargez la caisse, puis recréez les codes dans Réglages.`)
} else {
  console.error('Précisez un seul commerce, par son nom ou son numéro : npm run codes:effacer -- "Nom du commerce"')
  for (const c of commerces.list()) console.error(`  ${c.name || '(sans nom)'}  ${c.id}`)
  process.exitCode = 1
}
commerces.close()
accounts.close()
