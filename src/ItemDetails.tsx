import type { ReactNode } from 'react';
import type { Item } from '../shared/types.ts';
import { formatPrice, siteName } from './format.ts';
import { Icon } from './ui.tsx';

export const ItemDetails = ({ item, children }: { item: Item; children?: ReactNode }) => (
  <div className="item-details">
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
);
