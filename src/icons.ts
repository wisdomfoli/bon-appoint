import { ForkKnifeIcon, ScissorsIcon, StorefrontIcon, type Icon } from '@phosphor-icons/react'
import type { BusinessType } from '../shared/types.ts'

export const TYPE_ICONS: Record<BusinessType, Icon> = { boutique: StorefrontIcon, restaurant: ForkKnifeIcon, services: ScissorsIcon }
