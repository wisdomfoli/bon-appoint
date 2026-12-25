import { CreditCardIcon, DeviceMobileIcon, HandCoinsIcon, MoneyIcon } from '@phosphor-icons/react'
import type { Payment } from '../shared/types.ts'
import { PAYMENT_NAMES } from './format.ts'
import flooz from './logos/flooz.webp'
import tmoney from './logos/tmoney.webp'

// Marques déposées des opérateurs : TMoney s'appelle maintenant Mixx by Yas, Flooz est le service de Moov Money.
const LOGOS = { tmoney, flooz }
const ICONS = { especes: MoneyIcon, mobile: DeviceMobileIcon, carte: CreditCardIcon, credit: HandCoinsIcon }

export function PaymentMark({ method }: { method: Payment }) {
  if (method === 'tmoney' || method === 'flooz') return <img className="mark" src={LOGOS[method]} alt="" />
  const PaymentIcon = ICONS[method]
  return <PaymentIcon aria-hidden />
}

export const PaymentLabel = ({ method }: { method: Payment }) => (
  <>
    <PaymentMark method={method} />
    {PAYMENT_NAMES[method]}
  </>
)
