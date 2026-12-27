import { type ReactNode, useState } from 'react';
import type { Item } from '../shared/types.ts';
import { formatPrice, siteName } from './format.ts';
import { Dialog, Icon } from './ui.tsx';

export const photoUrl = (item: Pick<Item, 'id' | 'photo'>) => `/api/items/${item.id}/photo?v=${item.photo}`;

/** En petit à côté de l'idée, en grand quand on la touche. */
function Photo({ item }: { item: Item }) {
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  // Sans réseau, une photo jamais vue ne s'affichera pas : mieux vaut rien qu'un cadre vide.
  if (missing) return null;
  return (
    <>
      <button type="button" className="photo" aria-label={`Voir la photo : ${item.title}`} onClick={() => setOpen(true)}>
        <img src={photoUrl(item)} alt="" width="72" height="72" loading="lazy" decoding="async" onError={() => setMissing(true)} />
      </button>
      {open && (
        <Dialog title={item.title} onClose={() => setOpen(false)}>
          <img className="photo-large" src={photoUrl(item)} alt={`Photo : ${item.title}`} />
        </Dialog>
      )}
    </>
  );
}

/** `mine` : le cœur est déjà dans les boutons, inutile de le répéter. */
export const ItemDetails = ({ item, mine, children }: { item: Item; mine?: boolean; children?: ReactNode }) => (
  <div className="item-details">
    {item.photo !== null && <Photo item={item} key={item.photo} />}
    <div className="item-text">
      {item.favorite && !mine && <p className="favorite"><Icon name="heart" />Coup de cœur</p>}
      <h3>{item.title}</h3>
      {item.note && <p>{item.note}</p>}
      {(item.priceCents !== null || item.url) && (
        <p className="item-facts">
          {item.priceCents !== null && <span className="price">{formatPrice(item.priceCents)}</span>}
          {item.url && (
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              {siteName(item.url)}<Icon name="out" /><span className="hidden-text"> (nouvel onglet)</span>
            </a>
          )}
        </p>
      )}
      {children}
    </div>
  </div>
);
