import type { Gift } from '../../shared/types.ts';
import { del, useAction, useApi } from '../api.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Link } from '../router.tsx';
import { Patch, Pending, Problem, useTitle } from '../ui.tsx';

export function Gifts() {
  useTitle('À offrir');
  const { data: gifts, error } = useApi<Gift[]>('/gifts');
  const byPerson = new Map<string, Gift[]>();
  for (const gift of gifts ?? []) byPerson.set(gift.person.id, [...(byPerson.get(gift.person.id) ?? []), gift]);
  return (
    <>
      <h1>À offrir</h1>
      {!gifts && <Pending error={error} />}
      {gifts?.length === 0 && (
        <p className="empty">Tu n'as rien réservé. Ouvre la liste d'un proche et choisis « Je l'offre » : le cadeau se rangera ici.</p>
      )}
      {[...byPerson.values()].map((list) => (
        <section key={list[0].person.id} className="recipient">
          <h2>
            <Link to={`/listes/${list[0].person.id}`}><Patch paper={list[0].person.paper} name={list[0].person.name} />{list[0].person.name}</Link>
          </h2>
          <ul className="items">{list.map((gift) => <GiftRow key={gift.id} gift={gift} />)}</ul>
        </section>
      ))}
    </>
  );
}

function GiftRow({ gift }: { gift: Gift }) {
  const { run, busy, error } = useAction();
  return (
    <li className="item">
      <ItemDetails item={gift} />
      {gift.removed && (
        <p className="notice">{gift.person.name} a retiré cette idée de sa liste. Vérifie avant d'acheter.</p>
      )}
      <div className="item-actions">
        <button type="button" className="quiet" disabled={busy} onClick={() => void run(() => del(`/items/${gift.id}/reservation`))}
          aria-label={`${gift.removed ? 'Enlever' : 'Ne plus offrir'} ${gift.title}`}>
          {gift.removed ? 'Enlever' : 'Ne plus offrir'}
        </button>
      </div>
      <Problem>{error}</Problem>
    </li>
  );
}
