import { CircleHalfIcon, MoonIcon, PaletteIcon, SunIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { COLORS, isDark, readable, readLook, saveLook, type Look } from './theme.ts'

const THEMES = [
  ['auto', 'Automatique', CircleHalfIcon],
  ['clair', 'Clair', SunIcon],
  ['sombre', 'Sombre', MoonIcon],
] as const

/** Thème et couleur de l'application, gardés sur cet appareil. */
export function Appearance() {
  const [look, setLook] = useState(readLook)
  const dark = isDark(look)
  const own = !COLORS.some(([, hex]) => hex === look.color)
  function change(part: Partial<Look>) {
    const next = { ...look, ...part }
    saveLook(next)
    setLook(next)
  }
  return (
    <section className="panel">
      <h2>Apparence</h2>
      <p>Le changement est immédiat et ne concerne que cet appareil. Vos factures ne changent pas.</p>
      <div className="form">
        <fieldset className="choices">
          <legend>Thème</legend>
          {THEMES.map(([theme, name, ThemeIcon]) => (
            <label key={theme}>
              <input type="radio" name="theme" checked={look.theme === theme} onChange={() => change({ theme })} />
              <ThemeIcon aria-hidden />
              {name}
            </label>
          ))}
        </fieldset>
        <fieldset className="choices colors">
          <legend>Couleur</legend>
          {COLORS.map(([name, hex]) => (
            <label key={hex}>
              <input type="radio" name="color" checked={look.color === hex} onChange={() => change({ color: hex })} />
              <i style={{ background: readable(hex, dark) }} />
              {name}
            </label>
          ))}
          <label className={own ? 'own' : undefined}>
            <input type="color" value={look.color} onChange={(e) => change({ color: e.target.value })} />
            {own ? <i style={{ background: readable(look.color, dark) }} /> : <PaletteIcon aria-hidden />}
            Autre
          </label>
        </fieldset>
      </div>
    </section>
  )
}
