export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** Donne le jour (« 2026-12-31 ») qu'il est à cet instant dans ce fuseau. */
export function dayIn(timeZone: string) {
  const format = new Intl.DateTimeFormat('sv', { timeZone })
  return (iso: string) => format.format(new Date(iso))
}
