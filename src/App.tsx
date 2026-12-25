import { ArrowsClockwiseIcon, ChartBarIcon, CheckCircleIcon, DownloadSimpleIcon, GearSixIcon, PackageIcon, PaletteIcon, QuestionIcon, ShoppingCartIcon, StorefrontIcon, WifiSlashIcon, type Icon } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import type { CartLine, Discount, State } from '../shared/types.ts'
import welcome from './accueil.webp'
import { api, ApiError, apiUrl, commerceId, exportCommerce, message } from './api.ts'
import { Appearance } from './Appearance.tsx'
import { Devices } from './Devices.tsx'
import { ConfirmDialog } from './Dialog.tsx'
import { Drawers } from './Drawers.tsx'
import { Help } from './Help.tsx'
import { TYPE_ICONS } from './icons.ts'
import { imageUrl } from './images.ts'
import { Lock } from './Lock.tsx'
import { lastState, pendingSales, rememberState, sendPending } from './offline.ts'
import { PasswordDialog } from './PasswordDialog.tsx'
import { Sales } from './Sales.tsx'
import { Sellers } from './Sellers.tsx'
import { SettingsForm } from './SettingsForm.tsx'
import { SwitchDialog } from './SwitchDialog.tsx'
import { Stock } from './Stock.tsx'
import { Till } from './Till.tsx'

type Tab = 'caisse' | 'stock' | 'ventes' | 'reglages' | 'apparence' | 'aide'
const TABS: Record<Tab, [name: string, icon: Icon]> = {
  caisse: ['Caisse', ShoppingCartIcon],
  stock: ['Stock', PackageIcon],
  ventes: ['Ventes', ChartBarIcon],
  reglages: ['Réglages', GearSixIcon],
  apparence: ['Apparence', PaletteIcon],
  aide: ['Aide', QuestionIcon],
}

export type Cart = { orderId?: number; label: string; lines: CartLine[]; discount?: Discount | null; dirty: boolean }
export const EMPTY_CART: Cart = { label: '', lines: [], dirty: false }

/** Confirmation brève. En popover, relancé à chaque message : elle passe devant une fenêtre ouverte. */
function Toast({ notice }: { notice: { text: string } | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!notice) return
    ref.current!.hidePopover()
    ref.current!.showPopover()
  }, [notice])
  return (
    <div ref={ref} popover="manual" className="notice" role="status">
      {notice && (
        <p>
          <CheckCircleIcon weight="fill" aria-hidden /> {notice.text}
        </p>
      )}
    </div>
  )
}

/** Vrai si le serveur a reçu une nouvelle version depuis l'ouverture de cette page. */
async function isOutdated() {
  const page = await fetch('/').then((res) => (res.ok ? res.text() : ''), () => '')
  const files = [...document.querySelectorAll('head :is([src^="/assets/"], [href^="/assets/"])')]
  return page.includes('id="root"') && files.some((f) => !page.includes(f.getAttribute('src') ?? f.getAttribute('href')!))
}

export function App() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('caisse')
  const [cart, setCart] = useState(EMPTY_CART)
  const [leaving, setLeaving] = useState('')
  const [switching, setSwitching] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const [offline, setOffline] = useState(false)
  const [pending, setPending] = useState(pendingSales)
  const [outdated, setOutdated] = useState(false)

  /** Relit les données. `done` confirme à l'écran ce qui vient d'être enregistré. */
  const refresh = useCallback(async (done?: string) => {
    if (done) setNotice({ text: done })
    try {
      let next = await api<State>('GET', '/state')
      const locked = next.sellers.length > 0 && !next.me
      const sent = !locked && pendingSales().length ? await sendPending() : 0
      if (sent) {
        setNotice({ text: sent > 1 ? `${sent} ventes envoyées.` : 'Vente envoyée.' })
        next = await api<State>('GET', '/state')
      }
      rememberState(next)
      setOffline(false)
      setState(next)
      // Un article supprimé quitte la commande en cours : son numéro peut resservir pour un autre.
      setCart((c) => {
        if (locked) return c
        const lines = c.lines.filter((l) => next.items.some((i) => i.id === l.itemId))
        return lines.length === c.lines.length ? c : { ...c, lines }
      })
      setError('')
    } catch (err) {
      const known = err instanceof ApiError && err.offline ? lastState() : null
      setOffline(!!known)
      setState((s) => s ?? known)
      setError(known ? '' : message(err))
    }
    setPending(pendingSales())
  }, [])
  useEffect(() => {
    void refresh()
    const lock = () => void refresh()
    // Un autre appareil a pu vendre entre-temps.
    const again = () => {
      if (document.visibilityState !== 'visible') return
      void refresh()
      void isOutdated().then(setOutdated)
    }
    const timer = setInterval(again, 30_000)
    window.addEventListener('caisse-verrouillee', lock)
    window.addEventListener('online', lock)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      window.removeEventListener('caisse-verrouillee', lock)
      window.removeEventListener('online', lock)
      document.removeEventListener('visibilitychange', again)
    }
  }, [refresh])
  useEffect(() => {
    const timer = setTimeout(() => setNotice(null), 2500)
    return () => clearTimeout(timer)
  }, [notice])

  const shop = state?.settings?.name
  useEffect(() => {
    if (shop) document.title = `${shop} | Bon Appoint`
  }, [shop])

  // Chaque écran s'ouvre en haut, même quand on quitte le bas d'une longue page.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  if (!state)
    return error ? (
      <main className="page">
        <p className="error" role="alert">
          {error}
        </p>
        <div className="actions">
          <button onClick={() => refresh()}>Réessayer</button>
          <a className="button" href="/">
            Mes commerces
          </a>
        </div>
      </main>
    ) : null

  const { settings, items, orders, customers, drawers, sellers, me, device } = state
  if (!settings)
    return (
      <main className="setup">
        <img src={welcome} alt="" />
        <div>
          <h1>Quel commerce tenez-vous ?</h1>
          <p>Bon Appoint s'adapte à votre réponse. Vous pourrez la changer dans les réglages.</p>
          <SettingsForm
            settings={null}
            locked={false}
            onSaved={async () => {
              await refresh()
              setTab('aide')
            }}
          />
        </div>
      </main>
    )

  // Ouvrir un autre commerce recharge la page : une commande en cours serait perdue.
  const unsaved = cart.dirty && cart.lines.length > 0
  const leave = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!unsaved) return
    e.preventDefault()
    setSwitching(false)
    setLeaving(e.currentTarget.href)
  }
  const leaveDialog = leaving && (
    <ConfirmDialog
      title={`Quitter ${settings.name} ?`}
      text="La commande en cours n'est pas encore gardée. Elle sera perdue."
      action="Quitter"
      onConfirm={() => location.assign(leaving)}
      onClose={() => setLeaving('')}
    />
  )

  if (sellers.length && !me)
    return (
      <>
        <Lock {...{ settings, sellers, device }} onOpen={refresh} onLeave={leave} />
        {leaveDialog}
      </>
    )

  const isManager = me ? me.role === 'gerant' : !device
  const tabs = Object.entries(TABS).filter(([key]) => (isManager ? key !== 'apparence' : key !== 'stock' && key !== 'reglages'))
  const shown = tabs.some(([key]) => key === tab) ? tab : 'caisse'
  const ShopIcon = TYPE_ICONS[settings.type]
  const sign = (
    <>
      <span className={settings.logo ? 'logo own' : 'logo'}>
        {settings.logo ? <img src={imageUrl({ image: settings.logo, name: '' })} alt="" /> : <ShopIcon aria-hidden />}
      </span>
      <b>{settings.name}</b>
    </>
  )
  return (
    <div className="app">
      <nav className="rail" aria-label="Écrans">
        {isManager && !device ? (
          <button className="shop" title="Changer de commerce" aria-label={`${settings.name} : changer de commerce`} onClick={() => setSwitching(true)}>
            {sign}
          </button>
        ) : (
          <div className="shop">{sign}</div>
        )}
        {tabs.map(([key, [name, TabIcon]]) => (
          <button key={key} aria-current={shown === key ? 'page' : undefined} onClick={() => setTab(key as Tab)}>
            <TabIcon weight={shown === key ? 'fill' : 'regular'} aria-hidden />
            {name}
          </button>
        ))}
      </nav>
      <Toast notice={notice} />
      {outdated && (
        <p className="offline" role="status">
          <ArrowsClockwiseIcon aria-hidden />
          {unsaved ? (
            <span>Nouvelle version prête. Terminez d'abord la commande en cours.</span>
          ) : (
            <>
              <span>Nouvelle version prête.</span>
              <button className="quiet" onClick={() => location.reload()}>
                Mettre à jour
              </button>
            </>
          )}
        </p>
      )}
      {(offline || pending.length > 0) && (
        <p className="offline" role="status">
          <WifiSlashIcon aria-hidden />
          <span>
            {offline && 'Pas de connexion. Vous pouvez continuer à encaisser.'}
            {pending.length > 0 && ` ${pending.length} ${pending.length > 1 ? 'ventes' : 'vente'} à envoyer.`}
          </span>
          {pending.find((p) => p.error) && <span className="low">{pending.find((p) => p.error)!.error}</span>}
          <button className="quiet" onClick={() => refresh()}>
            Réessayer
          </button>
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {shown === 'caisse' && <Till {...{ settings, items, orders, customers, drawers, cart, setCart, refresh, me, isManager }} onSwitch={device ? undefined : () => setSwitching(true)} />}
      {shown === 'stock' && <Stock {...{ settings, items, refresh }} />}
      {shown === 'ventes' && <Sales {...{ settings, customers, drawers, refresh, isManager }} />}
      {shown === 'reglages' && (
        <main className="page narrow">
          <header className="head">
            <h1>Réglages</h1>
            {!device && (
              <button onClick={() => setSwitching(true)}>
                <StorefrontIcon aria-hidden /> Changer de commerce
              </button>
            )}
          </header>
          <Appearance />
          <SettingsForm settings={settings} locked={items.length > 0} onSaved={() => refresh('Réglages enregistrés.')} />
          <Sellers {...{ sellers, refresh }} />
          <Drawers {...{ drawers, refresh }} />
          <Devices hasSellers={sellers.length > 0} timeZone={settings.timeZone} refresh={refresh} />
          <section className="panel">
            <h2>Sauvegarde</h2>
            <p>
              Un seul fichier contient vos articles, vos ventes et vos réglages. Gardez-en une copie ailleurs que sur cet
              ordinateur, en lieu sûr : il contient aussi les noms de vos clients.
            </p>
            {me ? (
              <a className="button" href={apiUrl('/backup')} download>
                <DownloadSimpleIcon aria-hidden /> Télécharger une sauvegarde
              </a>
            ) : (
              <button onClick={() => setSaving(true)}>
                <DownloadSimpleIcon aria-hidden /> Télécharger une sauvegarde
              </button>
            )}
          </section>
        </main>
      )}
      {shown === 'apparence' && (
        <main className="page narrow">
          <Appearance />
        </main>
      )}
      {switching && <SwitchDialog onLeave={leave} onClose={() => setSwitching(false)} />}
      {leaveDialog}
      {saving && (
        <PasswordDialog
          title="Télécharger une sauvegarde"
          text="Le fichier contient toutes vos ventes et les noms de vos clients."
          actions={[{ label: 'Télécharger', run: (password) => exportCommerce(commerceId()!, password) }]}
          onClose={() => setSaving(false)}
        />
      )}
      {shown === 'aide' && <Help type={settings.type} device={device} onStart={() => setTab('caisse')} />}
    </div>
  )
}
