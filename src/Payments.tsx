import { CreditCardIcon, DeviceMobileIcon, HandCoinsIcon, MoneyIcon } from '@phosphor-icons/react'
import type { Payment } from '../shared/types.ts'
import { PAYMENT_NAMES } from './format.ts'

const ICONS = { especes: MoneyIcon, mobile: DeviceMobileIcon, carte: CreditCardIcon, credit: HandCoinsIcon }

export function PaymentMark({ method }: { method: Payment }) {
  // En attendant les logos des opérateurs, qui sont des marques déposées : leur initiale.
  if (method === 'tmoney' || method === 'flooz')
    return (
      <span className="mark" aria-hidden>
        {PAYMENT_NAMES[method][0]}
      </span>
    )
  const PaymentIcon = ICONS[method]
  return <PaymentIcon aria-hidden />
}

export const PaymentLabel = ({ method }: { method: Payment }) => (
  <>
    <PaymentMark method={method} />
    {PAYMENT_NAMES[method]}
  </>
)
