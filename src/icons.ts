import {
  CreditCardIcon, DeviceMobileIcon, ForkKnifeIcon, MoneyIcon, ScissorsIcon, StorefrontIcon, type Icon,
} from '@phosphor-icons/react'
import type { BusinessType, Payment } from '../shared/types.ts'

export const TYPE_ICONS: Record<BusinessType, Icon> = { boutique: StorefrontIcon, restaurant: ForkKnifeIcon, services: ScissorsIcon }
export const PAYMENT_ICONS: Record<Payment, Icon> = { especes: MoneyIcon, mobile: DeviceMobileIcon, carte: CreditCardIcon }
