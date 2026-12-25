import { ArchiveIcon, ArrowCounterClockwiseIcon, DownloadSimpleIcon, PlusIcon, SignOutIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import type { CommerceSummary, Currency } from '../shared/types.ts'
import { account, commerces, exportCommerce, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { money, WORDS } from './format.ts'
import { TYPE_ICONS } from './icons.ts'
import { forgetStates, rememberedShops } from './offline.ts'
import { PasswordDialog } from './PasswordDialog.tsx'

const day = (iso: string | number) => new Date(iso).toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' })

/** Commerces en service, avec leurs ventes du jour. */
export function CommerceList({ list, current, onOpen, onArchive }: {
  list: CommerceSummary[]
  current?: string
  onOpen?: (e: MouseEvent<HTMLAnchorElement>) => void
  onArchive?: (commerce: CommerceSummary) => void
}) {
  return (
    <ul className="shops">
      {list.map((c) => {
        if (!c.type || c.erasedAt) return null
        const TypeIcon = TYPE_ICONS[c.type]
        return (
          <li key={c.id}>
            <a href={`/commerces/${c.id}`} onClick={onOpen} aria-current={c.id === current ? 'page' : undefined}>
              <TypeIcon aria-hidden />
              <span>
                <b>{c.name}</b>
                {WORDS[c.type].name}
              </span>
              <span className="today">{money(c.today, c.currency)}</span>
            </a>
            {onArchive && (
              <button className="round" aria-label={`Archiver ${c.name}`} title="Archiver" onClick={() => onArchive(c)}>
                <ArchiveIcon aria-hidden />
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function Commerces() {
  const [list, setList] = useState<CommerceSummary[] | null>(null)
  const [archiving, setArchiving] = useState<CommerceSummary | null>(null)
  const [exporting, setExporting] = useState<CommerceSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setList(await commerces<CommerceSummary[]>('GET'))
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }, [])
  useEffect(() => {
    void load()
    // Un autre appareil a pu vendre entre-temps.
    const again = () => void (document.visibilityState === 'visible' && load())
    const timer = setInterval(again, 30_000)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [load])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  const add = () =>
    run(async () => {
      // Un ajout abandonné avant les réglages est repris, au lieu d'en créer un autre.
      const { id } = list?.find((c) => !c.type && !c.erasedAt) ?? (await commerces<{ id: string }>('POST'))
      location.assign(`/commerces/${id}`)
    })
  const signOut = () =>
    run(async () => {
      await account('/sign-out')
      forgetStates()
      location.assign('/')
    })
  const restore = (id: string) =>
    run(async () => {
      await commerces('POST', `/${id}/restore`)
      await load()
    })

  const active = list?.filter((c) => c.type && !c.erasedAt) ?? []
  const archived = list?.filter((c) => c.erasedAt) ?? []
  const totals = new Map<Currency, number>()
  for (const c of active) totals.set(c.currency, (totals.get(c.currency) ?? 0) + c.today)

  // Rien tant qu'on ne sait pas si un compte est ouvert : un visiteur verrait passer « Mes commerces ».
  if (!list && !error) return null
  return (
    <main className="commerces">
      <header className="head">
        <h1>Mes commerces</h1>
        {list && (
          <button className="quiet" disabled={busy} onClick={() => void signOut()}>
            <SignOutIcon aria-hidden /> Se déconnecter
          </button>
        )}
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!list && error && (
        <div className="actions">
          <button onClick={() => void load()}>Réessayer</button>
          {rememberedShops().map((c) => (
            <a key={c.id} className="button" href={`/commerces/${c.id}`}>
              Ouvrir {c.name}
            </a>
          ))}
        </div>
      )}
      {list && (
        <>
          {active.length ? (
            <dl className="takings">
              <dt>Ventes d'aujourd'hui</dt>
              {[...totals].map(([currency, total]) => (
                <dd key={currency}>{money(total, currency)}</dd>
              ))}
            </dl>
          ) : (
            <p>Ajoutez {archived.length ? 'un' : 'votre premier'} commerce : une boutique, un restaurant ou un service.</p>
          )}
          <CommerceList list={list} onArchive={setArchiving} />
          <BusyButton className="primary" type="button" busy={busy} onClick={() => void add()}>
            <PlusIcon aria-hidden /> Ajouter un commerce
          </BusyButton>
          {archived.length > 0 && (
            <section aria-label="Commerces archivés">
              <h2>Archivés</h2>
              <ul className="archived">
                {archived.map((c) => (
                  <li key={c.id}>
                    <p>
                      <b>{c.name || 'Commerce sans nom'}</b>
                      Sera effacé le {day(c.erasedAt!)}
                    </p>
                    <div className="actions">
                      <button disabled={busy} aria-label={`Rétablir ${c.name}`} onClick={() => void restore(c.id)}>
                        <ArrowCounterClockwiseIcon aria-hidden /> Rétablir
                      </button>
                      <button aria-label={`Télécharger les données de ${c.name}`} onClick={() => setExporting(c)}>
                        <DownloadSimpleIcon aria-hidden /> Télécharger ses données
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {archiving && (
        <PasswordDialog
          title={`Archiver ${archiving.name} ?`}
          text={`Sa caisse se ferme tout de suite. Vous pouvez le rétablir jusqu'au ${day(Date.now() + 30 * 86_400_000)}. Ensuite, ses articles, ses ventes et ses factures sont effacés. Gardez-en une copie : la loi peut vous demander vos factures pendant plusieurs années.`}
          actions={[
            {
              label: 'Télécharger',
              run: async (password) => {
                await exportCommerce(archiving.id, password)
                return 'Copie téléchargée. Vous pouvez archiver.'
              },
            },
            {
              label: 'Archiver',
              danger: true,
              run: async (password) => {
                await commerces('POST', `/${archiving.id}/archive`, { password })
                await load()
              },
            },
          ]}
          onClose={() => setArchiving(null)}
        />
      )}
      {exporting && (
        <PasswordDialog
          title={`Données de ${exporting.name}`}
          text="Le fichier contient toutes ses ventes et les noms de ses clients."
          actions={[{ label: 'Télécharger', run: (password) => exportCommerce(exporting.id, password) }]}
          onClose={() => setExporting(null)}
        />
      )}
    </main>
  )
}
