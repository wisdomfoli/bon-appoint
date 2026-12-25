import type { BusinessType } from '../shared/types.ts'
import { imageUrl } from './images.ts'

/** Les mêmes photos que dans la caisse, choisies selon le commerce. « tous » : pages du compte. */
const SHELVES: Record<BusinessType | 'tous', string[][]> = {
  boutique: [['eau', 'tomate', 'savon', 'cahier'], ['riz', 'jus', 'chaussures', 'soda'], ['oeufs', 'huile', 'pain', 'lessive']],
  restaurant: [['soupe', 'riz-poulet', 'jus', 'gateau'], ['bissap', 'pizza', 'salade', 'cafe'], ['frites', 'burger', 'riz-poisson', 'the']],
  services: [['couture', 'coupe', 'ampoule', 'telephone'], ['repassage', 'reparation', 'coloration', 'shampoing'], ['ordinateur', 'seche-cheveux', 'barbe', 'carton']],
  tous: [['savon', 'riz-poulet', 'coupe', 'tomate'], ['jus', 'chaussures', 'pain', 'reparation'], ['couture', 'burger', 'huile', 'cahier']],
}

export const Showcase = ({ type }: { type: BusinessType | 'tous' }) => (
  <div className="showcase" aria-hidden>
    {SHELVES[type].map((shelf) => (
      <div key={shelf[0]}>
        {/* Deux fois la même suite : le défilement reprend au début sans qu'on le voie. */}
        {[...shelf, ...shelf].map((image, i) => (
          <img key={i} src={imageUrl({ image, name: '' })} alt="" />
        ))}
      </div>
    ))}
  </div>
)
