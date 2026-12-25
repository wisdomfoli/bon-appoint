import type { Mail } from './accounts.ts'

// shortcut: les messages s'affichent dans le terminal, à remplacer par un service d'envoi au lot 6
export const printMail = ({ to, subject, text }: Mail) => console.log(`\n--- Message pour ${to}\n${subject}\n\n${text}\n---\n`)
