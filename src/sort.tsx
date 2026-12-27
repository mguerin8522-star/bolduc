import { useState } from 'react';
import type { Item } from '../shared/types.ts';

const ORDERS = { coeur: "Coups de cœur d'abord", recent: "Plus récentes d'abord", moins: 'Du moins cher au plus cher', plus: 'Du plus cher au moins cher' };
type Order = keyof typeof ORDERS;

/** En dessous, tout se voit d'un coup d'œil : inutile d'ajouter des réglages. */
export const ENOUGH_TO_SORT = 4;

/** Le serveur donne les plus récentes d'abord. Une idée sans prix va toujours à la fin d'un tri par prix. */
export function useSorted<T extends Item>(items: T[] = [], first: Order = 'coeur') {
  const [order, setOrder] = useState<Order>(first);
  const price = (item: Item, sign: number) => (item.priceCents === null ? Infinity : item.priceCents * sign);
  const sorted = order === 'recent' ? items : [...items].sort((a, b) => {
    if (order === 'coeur') return Number(b.favorite) - Number(a.favorite);
    const [first, second] = [price(a, order === 'moins' ? 1 : -1), price(b, order === 'moins' ? 1 : -1)];
    return first === second ? 0 : first - second;
  });
  const select = items.length >= ENOUGH_TO_SORT && (
    <select className="sort" aria-label="Trier les idées" value={order} onChange={(event) => setOrder(event.target.value as Order)}>
      {Object.entries(ORDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  );
  return { sorted, select };
}
