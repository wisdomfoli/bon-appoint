import { CameraIcon, CaretDownIcon, CaretUpIcon, MagicWandIcon, MagnifyingGlassPlusIcon, TrashIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { Item, ItemInput, Settings, StockMove } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { ConfirmDialog, Dialog } from './Dialog.tsx'
import { dateTime, input, moneyFactor, parse, qtyUnit } from './format.ts'
import { IMAGES, imageUrl, shrinkPhoto } from './images.ts'
import { Thumb } from './Thumb.tsx'

const REASONS: Record<StockMove['reason'], string> = {
  vente: 'Vente', retour: 'Retour', reception: 'Réception', perte: 'Perte', inventaire: 'Inventaire',
}

type Props = { settings: Settings; items: Item[]; item: Item | null; refresh: (done?: string) => Promise<void>; onClose: () => void }

export function ItemDialog({ settings, items, item, refresh, onClose }: Props) {
  const factor = moneyFactor(settings.currency)
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? '')
  const [image, setImage] = useState(item?.image ?? '')
  const [sellable, setSellable] = useState(item?.sellable ?? true)
  const [tracked, setTracked] = useState(item?.tracked ?? settings.type === 'boutique')
  const [recipe, setRecipe] = useState(
    (item?.recipe ?? []).map((r) => ({ ingredientId: r.ingredientId, qty: input(r.qty, 1000) })),
  )
  const [moves, setMoves] = useState<StockMove[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [allImages, setAllImages] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const hasRecipe = recipe.length > 0
  const ingredients = items.filter((i) => i.active && i.tracked && !i.recipe.length && i.id !== item?.id)

  const itemId = item?.id
  useEffect(() => {
    if (itemId) api<StockMove[]>('GET', `/items/${itemId}/moves`).then(setMoves, (err) => setError(message(err)))
  }, [itemId])

  async function save(form: FormData, active: boolean) {
    const field = (name: string) => String(form.get(name) ?? '')
    const price = sellable ? parse(form.get('price'), factor) : (item?.price ?? 0)
    const tax = parse(form.get('tax'), 100)
    const isTracked = tracked && !hasRecipe
    const alertAt = isTracked ? parse(form.get('alertAt'), 1000) : 0
    const stock = isTracked && !item ? parse(form.get('stock'), 1000) : 0
    const lines = recipe.map((r) => ({ ingredientId: r.ingredientId, qty: parse(r.qty, 1000) }))
    const cost = !hasRecipe && field('cost').trim() ? parse(form.get('cost'), factor) : null
    if (cost === null && !hasRecipe && field('cost').trim()) return setError("Le prix d'achat doit être un nombre.")
    if (price === null) return setError('Le prix doit être un nombre.')
    if (tax === null) return setError('Le taux de TVA doit être un nombre.')
    if (alertAt === null || stock === null) return setError('Les quantités de stock doivent être des nombres.')
    if (lines.some((l) => !l.qty)) return setError('Chaque ingrédient de la recette a besoin d’une quantité.')

    const body: ItemInput = {
      name, category, image, barcode: field('barcode'), unit: field('unit'),
      price, cost, tax, sellable, tracked: isTracked, alertAt, active, recipe: lines as ItemInput['recipe'],
    }
    setBusy(true)
    try {
      if (item) await api('PUT', `/items/${item.id}`, body)
      else await api('POST', '/items', { item: body, stock })
      await refresh(!item || item.active === active ? 'Article enregistré.' : active ? 'Article remis en vente.' : 'Article archivé.')
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    try {
      setImage(await shrinkPhoto(file))
      setError('')
    } catch {
      setError("Cette photo n'est pas lisible. Essayez un fichier JPEG ou PNG.")
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await api('DELETE', `/items/${item!.id}`)
      await refresh('Article supprimé.')
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  const content = (
    <>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          const archive = (e.nativeEvent as SubmitEvent).submitter?.dataset.archive
          void save(new FormData(e.currentTarget), archive ? !item!.active : (item?.active ?? true))
        }}
      >
        <label>
          Nom
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="row">
          <label>
            Catégorie
            <input required maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} list="categories" />
            <datalist id="categories">
              {[...new Set(items.map((i) => i.category))].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            Unité
            <input name="unit" required maxLength={20} defaultValue={item?.unit ?? 'pièce'} list="units" />
            <datalist id="units">
              {['pièce', 'kg', 'litre', 'mètre', 'heure'].map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </label>
        </div>
        <fieldset>
          <legend>Image</legend>
          <div className="picture">
            {imageUrl({ image, name }) ? (
              <button type="button" className="zoom" aria-label="Voir l'image en grand" title="Voir en grand" onClick={() => setZoomed(true)}>
                <Thumb item={{ image, name }} />
                <MagnifyingGlassPlusIcon weight="bold" aria-hidden />
              </button>
            ) : (
              <Thumb item={{ image, name }} />
            )}
            <label className="file">
              <CameraIcon aria-hidden /> {/^(photo-|data:)/.test(image) ? 'Changer la photo' : 'Ajouter une photo'}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  void pickPhoto(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            <small>Ou prenez une image ci-dessous. La baguette suit le nom de l'article.</small>
          </div>
          {/* Les flèches du clavier passent d'une image à l'autre : elles ne doivent pas en choisir une cachée. */}
          <div id="images" className={allImages ? 'images all' : 'images'} onKeyDown={(e) => e.key.startsWith('Arrow') && setAllImages(true)}>
            <label title="Selon le nom">
              <input type="radio" name="image" checked={!image} onChange={() => setImage('')} aria-label="Automatique, selon le nom" />
              <MagicWandIcon aria-hidden />
            </label>
            {IMAGES.map((i) => (
              <label key={i.key} title={i.label}>
                <input
                  type="radio"
                  name="image"
                  checked={image === i.key}
                  onChange={() => setImage(i.key)}
                  aria-label={i.label}
                />
                <img src={i.url} alt="" />
              </label>
            ))}
          </div>
          <button type="button" className="quiet" aria-expanded={allImages} aria-controls="images" onClick={() => setAllImages(!allImages)}>
            {allImages ? 'Voir moins' : `Voir les ${IMAGES.length} images`} {allImages ? <CaretUpIcon aria-hidden /> : <CaretDownIcon aria-hidden />}
          </button>
        </fieldset>
        <label className="check">
          <input type="checkbox" checked={sellable} onChange={(e) => setSellable(e.target.checked)} />
          Vendu en caisse
        </label>
        <div className="row">
          {sellable && (
            <label>
              Prix taxe comprise ({settings.currency})
              <input name="price" required inputMode="decimal" defaultValue={item ? input(item.price, factor) : ''} />
            </label>
          )}
          {!hasRecipe && (
            <label>
              Prix d'achat hors TVA
              <input name="cost" placeholder="Facultatif" inputMode="decimal" defaultValue={item?.cost == null ? '' : input(item.cost, factor)} />
            </label>
          )}
          <label>
            TVA (%)
            <input name="tax" required inputMode="decimal" defaultValue={input(item?.tax ?? settings.defaultTax, 100)} />
          </label>
        </div>
        {settings.type === 'restaurant' && !item?.barcode ? null : (
          <label>
            Code-barres (facultatif)
            <input
              name="barcode"
              maxLength={60}
              defaultValue={item?.barcode}
              // La douchette envoie Entrée après le code : ne pas valider le formulaire à ce moment-là.
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
          </label>
        )}

        {(settings.type === 'restaurant' || hasRecipe) && (
          <fieldset className="recipe">
            <legend>Recette pour une portion</legend>
            {recipe.map((r, index) => (
              <div key={index}>
                <select
                  aria-label="Ingrédient"
                  value={r.ingredientId}
                  onChange={(e) => setRecipe(recipe.with(index, { ...r, ingredientId: Number(e.target.value) }))}
                >
                  {ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.unit})
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Quantité pour une portion"
                  placeholder="0,2"
                  inputMode="decimal"
                  value={r.qty}
                  onChange={(e) => setRecipe(recipe.with(index, { ...r, qty: e.target.value }))}
                />
                <button type="button" className="quiet" onClick={() => setRecipe(recipe.toSpliced(index, 1))}>
                  Retirer
                </button>
              </div>
            ))}
            {ingredients.length ? (
              <button
                type="button"
                onClick={() => {
                  const free = ingredients.find((i) => !recipe.some((r) => r.ingredientId === i.id))
                  if (free) setRecipe([...recipe, { ingredientId: free.id, qty: '' }])
                }}
              >
                Ajouter un ingrédient
              </button>
            ) : (
              <small>Créez d'abord les ingrédients comme articles suivis en stock.</small>
            )}
          </fieldset>
        )}

        {!hasRecipe && (
          <label className="check">
            <input type="checkbox" checked={tracked} onChange={(e) => setTracked(e.target.checked)} />
            Suivre le stock
          </label>
        )}
        {tracked && !hasRecipe && (
          <div className="row">
            {!item && (
              <label>
                Stock de départ
                <input name="stock" required inputMode="decimal" defaultValue="0" />
              </label>
            )}
            <label>
              Me prévenir quand il en reste
              <input name="alertAt" required inputMode="decimal" defaultValue={input(item?.alertAt ?? 0, 1000)} />
            </label>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <BusyButton className="primary" busy={busy}>
          {item ? "Enregistrer l'article" : "Ajouter l'article"}
        </BusyButton>
        {item && (
          <div className="actions">
            <button className="quiet" data-archive="1" disabled={busy}>
              {item.active ? 'Archiver' : 'Remettre en vente'}
            </button>
            {!item.sold && (
              <button type="button" className="quiet danger" disabled={busy} onClick={() => setDeleting(true)}>
                <TrashIcon aria-hidden /> Supprimer
              </button>
            )}
          </div>
        )}
      </form>
      {item && moves.length > 0 && (
        <details>
          <summary>Mouvements de stock</summary>
          <table className="list">
            <tbody>
              {moves.map((m) => (
                <tr key={m.id}>
                  <td>{dateTime(m.createdAt, settings.timeZone)}</td>
                  <td>
                    {REASONS[m.reason]} {m.saleNumber} {m.note && <small>{m.note}</small>}
                  </td>
                  <td className="num key">
                    {m.qty > 0 && '+'}
                    {qtyUnit(m.qty, item.unit)}
                  </td>
                  <td className="num">reste {qtyUnit(m.stockAfter, item.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {zoomed && (
        <Dialog title={name || "Image de l'article"} onClose={() => setZoomed(false)}>
          <div className="large">
            <Thumb item={{ image, name }} />
          </div>
        </Dialog>
      )}
      {deleting && (
        <ConfirmDialog
          title="Supprimer cet article ?"
          text={`« ${item!.name} » et son historique de stock seront effacés. C'est définitif.`}
          action="Supprimer"
          onConfirm={remove}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )

  if (item) {
    return <Dialog title={item.name} onClose={onClose}>{content}</Dialog>
  }

  return (
    <main className="page narrow">
      <div className="head">
        <h1>Nouvel article</h1>
        <button type="button" disabled={busy} onClick={onClose}>Annuler</button>
      </div>
      {content}
    </main>
  )
}
