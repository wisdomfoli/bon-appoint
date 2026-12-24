import { useEffect, useState } from 'react'
import type { Item, ItemInput, Settings, StockMove } from '../shared/types.ts'
import { api, message } from './api.ts'
import { Dialog } from './Dialog.tsx'
import { dateTime, input, moneyFactor, parse, qtyUnit } from './format.ts'

const REASONS: Record<StockMove['reason'], string> = {
  vente: 'Vente', retour: 'Retour', reception: 'Réception', perte: 'Perte', inventaire: 'Inventaire',
}

type Props = { settings: Settings; items: Item[]; item: Item | null; refresh: () => Promise<void>; onClose: () => void }

export function ItemDialog({ settings, items, item, refresh, onClose }: Props) {
  const factor = moneyFactor(settings.currency)
  const [sellable, setSellable] = useState(item?.sellable ?? true)
  const [tracked, setTracked] = useState(item?.tracked ?? settings.type === 'boutique')
  const [recipe, setRecipe] = useState(
    (item?.recipe ?? []).map((r) => ({ ingredientId: r.ingredientId, qty: input(r.qty, 1000) })),
  )
  const [moves, setMoves] = useState<StockMove[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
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
    if (price === null) return setError('Le prix doit être un nombre.')
    if (tax === null) return setError('Le taux de TVA doit être un nombre.')
    if (alertAt === null || stock === null) return setError('Les quantités de stock doivent être des nombres.')
    if (lines.some((l) => !l.qty)) return setError('Chaque ingrédient de la recette a besoin d’une quantité.')

    const body: ItemInput = {
      name: field('name'), category: field('category'), barcode: field('barcode'), unit: field('unit'),
      price, tax, sellable, tracked: isTracked, alertAt, active, recipe: lines as ItemInput['recipe'],
    }
    setBusy(true)
    try {
      if (item) await api('PUT', `/items/${item.id}`, body)
      else await api('POST', '/items', { item: body, stock })
      await refresh()
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={item?.name ?? 'Nouvel article'} onClose={onClose}>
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
          <input name="name" required maxLength={80} defaultValue={item?.name} />
        </label>
        <div className="row">
          <label>
            Catégorie
            <input name="category" required maxLength={40} defaultValue={item?.category} list="categories" />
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
        <button className="primary" disabled={busy}>
          {item ? "Enregistrer l'article" : "Ajouter l'article"}
        </button>
        {item && (
          <button className="quiet" data-archive="1" disabled={busy}>
            {item.active ? 'Archiver' : 'Remettre en vente'}
          </button>
        )}
      </form>
      {item && moves.length > 0 && (
        <details>
          <summary>Mouvements de stock</summary>
          <table className="list">
            <tbody>
              {moves.map((m) => (
                <tr key={m.id}>
                  <td>{dateTime(m.createdAt)}</td>
                  <td>
                    {REASONS[m.reason]} {m.saleNumber} {m.note && <small>{m.note}</small>}
                  </td>
                  <td className="num">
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
    </Dialog>
  )
}
