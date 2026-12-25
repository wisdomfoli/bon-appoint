// Invite une personne à créer son compte : npm run inviter -- adresse@exemple.com
import { resolve } from 'node:path'
import { z } from 'zod'
import { openAccounts } from './accounts.ts'
import { printMail } from './courrier.ts'

const email = z.email().safeParse(process.argv[2])
if (email.success) {
  const accounts = await openAccounts(resolve(process.env.CAISSE_DATA ?? 'data'), `http://localhost:${process.env.PORT ?? 4300}`, printMail)
  console.log(`Lien d'inscription pour ${email.data}, valable 7 jours :\n${accounts.invite(email.data)}`)
  accounts.close()
} else {
  console.error("Donnez l'adresse mail de la personne : npm run inviter -- adresse@exemple.com")
  process.exitCode = 1
}
