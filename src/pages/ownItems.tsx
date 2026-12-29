import type { Group, MyItem, PersonList } from '../../shared/types.ts';
import { del, patch, post, preview, refresh, useAction } from '../api.ts';
import { de, people } from '../format.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Icon, Problem, notify } from '../ui.tsx';

/** Ce qu'on peut faire sur sa liste, et sur celle d'un enfant dont on s'occupe. */

const warn = (failure: Error) => notify(failure.message);

async function remove(item: MyItem) {
  await del(`/items/${item.id}`)
    .then(() => notify('Idée retirée de la liste.', () => void post(`/items/${item.id}/restore`).then(refresh, warn)), warn);
  await refresh();
}

const putBack = (item: MyItem) => void del(`/items/${item.id}/received`).then(refresh, warn);

async function receive(item: MyItem) {
  await post(`/items/${item.id}/received`).then(() => notify('Rangé dans les cadeaux reçus.', () => putBack(item)), warn);
  await refresh();
}

/** `child` : l'enfant dont c'est la liste, pour mettre à jour le bon écran tout de suite. */
export function OwnActions({ item, child, onEdit }: { item: MyItem; child?: string; onEdit: () => void }) {
  const { run, busy, error } = useAction();
  const favorite = !item.favorite;
  const change = <T extends { id: string }>(items: T[]) => items.map((other) => (other.id === item.id ? { ...other, favorite } : other));
  const show = () => {
    const undo = child
      ? [preview<PersonList>(`/people/${child}`, (list) => ({ ...list, items: change(list.items) })), preview<MyItem[]>(`/children/${child}/items`, change)]
      : [preview<MyItem[]>('/items', change)];
    return () => undo.forEach((back) => back());
  };
  return (
    <>
      <div className="item-actions">
        <button type="button" className="quiet square heart" aria-pressed={item.favorite} aria-disabled={busy} aria-label={`Coup de cœur : ${item.title}`}
          title="Coup de cœur" onClick={() => void run(() => patch(`/items/${item.id}/favorite`, { favorite }), show)}><Icon name="heart" /></button>
        <button type="button" className="quiet" onClick={() => void receive(item)} aria-label={`Reçu : ${item.title}`}>Reçu</button>
        <button type="button" className="quiet" onClick={onEdit} aria-label={`Modifier ${item.title}`}>Modifier</button>
        <button type="button" className="quiet" onClick={() => void remove(item)} aria-label={`Retirer ${item.title}`}>Retirer</button>
      </div>
      <Problem>{error}</Problem>
    </>
  );
}

export function Received({ items }: { items: MyItem[] }) {
  if (!items.length) return null;
  return (
    <details className="archive">
      <summary>Déjà reçus ({items.length})</summary>
      <ul className="items">
        {items.map((item) => (
          <li className="item" key={item.id}>
            <ItemDetails item={item} mine />
            <div className="item-actions">
              <button type="button" className="quiet" onClick={() => putBack(item)} aria-label={`Remettre ${item.title} dans la liste`}>Remettre dans la liste</button>
              <button type="button" className="quiet" onClick={() => void remove(item)} aria-label={`Retirer ${item.title}`}>Retirer</button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Rien à dire quand tout le monde la voit : c'est le cas habituel. */
export function Audience({ item, groups }: { item: MyItem; groups: Group[] }) {
  if (!item.groups || !groups.length) return null;
  const names = groups.filter((group) => item.groups!.includes(group.id)).map((group) => group.name);
  return (
    <p className="audience">
      {names.length ? `Visible seulement dans ${people(names, 0)}` : 'Personne ne voit cette idée. Modifie-la pour choisir un groupe.'}
    </p>
  );
}

/** Des proches attendent des idées, pour moi ou pour un enfant dont je m'occupe. */
export function Asked({ names, child }: { names: string[]; child?: { id: string; name: string } }) {
  const { run, busy, error } = useAction();
  return (
    <aside className="callout" aria-labelledby="demande">
      <div className="dialog-head">
        <h2 id="demande">{people(names, 0)} {names.length > 1 ? 'aimeraient' : 'aimerait'} des idées pour {child ? `la liste ${de(child.name)}` : 'ta liste'}</h2>
        <button type="button" className="quiet square" aria-label="Fermer la demande" disabled={busy} onClick={() => void run(() => post('/asks/close', { pour: child?.id }))}><Icon name="close" /></button>
      </div>
      <p>Note ce qui {child ? 'lui' : 'te'} ferait plaisir, même en deux mots. Chut Cadeau préviendra {people(names, 0)}.</p>
      <Problem>{error}</Problem>
    </aside>
  );
}
