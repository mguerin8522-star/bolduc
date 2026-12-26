import type { PersonList, ReservableItem } from '../../shared/types.ts';
import { del, post, useAction, useApi } from '../api.ts';
import { birthdaySoon, formatBirthday, plural } from '../format.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Link } from '../router.tsx';
import { Icon, Parcel, Pending, Problem, useTitle } from '../ui.tsx';

export function PersonPage({ id }: { id: string }) {
  const { data: person, error } = useApi<PersonList>(`/people/${id}`);
  useTitle(person?.name ?? 'Liste');
  const back = <Link to="/listes" className="back mobile-only"><Icon name="back" />Les listes</Link>;
  if (!person || error?.status === 404) return <>{back}<Pending error={error} /></>;

  const soon = birthdaySoon(person.birthday);
  return (
    <>
      {back}
      <Parcel paper={person.paper} title={person.name}>
        {person.birthday
          ? <>Anniversaire le {formatBirthday(person.birthday)}{soon && `, ${soon}`}</>
          : plural(person.items.length, 'idée')}
      </Parcel>
      {!!person.items.length && <p className="hint">{person.name} ne voit pas les réservations.</p>}
      {!person.items.length && <p className="empty">{person.name} n'a encore rien noté. Reviens un peu plus tard.</p>}
      <ul className="items">
        {person.items.map((item) => <Wish key={item.id} item={item} />)}
      </ul>
    </>
  );
}

function Wish({ item }: { item: ReservableItem }) {
  const { run, busy, error } = useAction();
  const { reservation } = item;
  const path = `/items/${item.id}/reservation`;

  const wrapping = reservation ? `wrapped paper paper-${reservation.by?.paper ?? 'plain'}` : '';
  return (
    <li className={`item-shell ${wrapping}`}>
      <div className="item">
        <ItemDetails item={item} />
        <div className="item-actions">
          <strong role="status">
            {reservation && (reservation.mine ? "Tu l'offres" : reservation.by ? `${reservation.by.name} l'offre` : 'Déjà réservé')}
          </strong>
          {/* Le même bouton change de rôle, pour ne pas perdre sa place au clavier. */}
          {(!reservation || reservation.mine) && (
            <button
              type="button" className={reservation ? 'quiet' : 'primary'} aria-disabled={busy}
              onClick={() => void run(() => (reservation ? del(path) : post(path)))}
              aria-label={reservation ? `Annuler, ne plus offrir ${item.title}` : `Je l'offre : ${item.title}`}
            >
              {reservation ? 'Annuler' : "Je l'offre"}
            </button>
          )}
        </div>
        <Problem>{error}</Problem>
      </div>
    </li>
  );
}
