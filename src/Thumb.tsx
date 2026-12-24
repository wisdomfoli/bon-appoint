import { ImageIcon } from '@phosphor-icons/react'
import { imageUrl, initials } from './images.ts'

/** Une teinte de fond par catégorie, toujours la même d'un écran à l'autre. */
const hue = (category: string) => [...category].reduce((sum, c) => (sum * 15 + c.charCodeAt(0)) % 997, 0) % 5

export function Thumb({ item }: { item: { image: string; name: string; category: string } }) {
  const src = imageUrl(item)
  const photo = /^(photo-|data:)/.test(item.image)
  return (
    <span className={photo ? 'thumb photo' : 'thumb'} data-hue={hue(item.category)} aria-hidden>
      {src ? <img src={src} alt="" loading="lazy" /> : initials(item.name) || <ImageIcon weight="duotone" />}
    </span>
  )
}
