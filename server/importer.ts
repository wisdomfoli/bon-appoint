// Reprend la base d'une ancienne caisse dans un compte : npm run importer -- chemin/caisse.db adresse@exemple.com
import { resolve } from 'node:path'
import { openAccounts } from './accounts.ts'
import { openCommerces } from './commerces.ts'
import { printMail } from './courrier.ts'
import { ShopError } from './shop.ts'

const [source, email] = process.argv.slice(2)
const dir = resolve(process.env.CAISSE_DATA ?? 'data')
const accounts = await openAccounts(dir, 'http://localhost', printMail)
const commerces = openCommerces(dir, accounts)
try {
  if (!source || !email) throw new ShopError(400, 'Donnez le fichier et le compte : npm run importer -- chemin/caisse.db adresse@exemple.com')
  const owner = accounts.find(email)
  if (!owner) throw new ShopError(404, `Aucun compte confirmé pour ${email}. Créez-le d'abord : npm run inviter -- ${email}`)
  const { id, counts } = commerces.importFile(resolve(source), owner)
  const { name, currency } = commerces.list().find((c) => c.id === id)!
  console.log(`${name} est dans le compte ${email}. Contenu identique dans l'original et dans la copie :`)
  const digits = new Intl.NumberFormat('fr', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  const shown = { ...counts, 'stock total': counts['stock total'] / 1000, 'total net': `${(counts['total net'] / 10 ** digits).toLocaleString('fr')} ${currency}` }
  for (const [label, value] of Object.entries(shown)) console.log(`  ${label.padEnd(20)} ${value}`)
  console.log("L'original n'a pas changé. Ce que vous y vendez encore n'arrivera pas dans la copie.")
} catch (err) {
  if (!(err instanceof ShopError)) throw err
  console.error(err.message)
  process.exitCode = 1
} finally {
  commerces.close()
  accounts.close()
}
