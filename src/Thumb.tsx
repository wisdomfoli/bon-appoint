import { ImageIcon } from '@phosphor-icons/react'
import { imageUrl, initials } from './images.ts'

export function Thumb({ item }: { item: { image: string; name: string } }) {
  const src = imageUrl(item)
  const photo = /^(photo-|data:)/.test(item.image)
  return (
    <span className={photo ? 'thumb photo' : 'thumb'} aria-hidden>
      {src ? <img src={src} alt="" loading="lazy" /> : initials(item.name) || <ImageIcon />}
    </span>
  )
}
