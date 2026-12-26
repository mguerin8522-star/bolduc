import type { PersonList, ReservableItem, Reservation } from '../../shared/types.ts';
import { del, post, useAction, useApi } from '../api.ts';
import { birthdaySoon, formatBirthday, people, plural } from '../format.ts';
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
      {!!person.items.length && <p className="hint">{person.name} ne voit pas les réservations. Avec « À plusieurs », d'autres peuvent participer au même cadeau.</p>}
      {!person.items.length && <p className="empty">{person.name} n'a encore rien noté. Reviens un peu plus tard.</p>}
      <ul className="items">
        {person.items.map((item) => <Wish key={item.id} item={item} />)}
      </ul>
    </>
  );
}

/** Qui offre, en quelques mots. */
function status({ mine, shared, given, by, others, hidden }: Reservation) {
  if (given) return mine ? (shared ? 'Offert, avec toi' : "Tu l'as offert") : by && !shared ? `Offert par ${by.name}` : 'Déjà offert';
  if (!shared) return mine ? "Tu l'offres" : by ? `${by.name} l'offre` : 'Déjà réservé';
  const together = people(others, hidden);
  if (mine) return together ? `Tu participes, avec ${together}` : 'Tu participes, ouvert à plusieurs';
  return `À plusieurs, avec ${together}`;
}

function Wish({ item }: { item: ReservableItem }) {
  const { run, busy, error } = useAction();
  const { reservation } = item;
  const path = `/items/${item.id}/reservation`;
  const open = !reservation || (reservation.shared && !reservation.mine);
  const joining = !!reservation && open;

  const wrapping = reservation ? `wrapped paper paper-${reservation.by?.paper ?? 'plain'}` : '';
  return (
    <li className={`item-shell ${wrapping}`}>
      <div className="item">
        <ItemDetails item={item} />
        <div className="item-actions">
          <strong role="status">{reservation && status(reservation)}</strong>
          {/* Le même bouton change de rôle, pour ne pas perdre sa place au clavier. */}
          {!reservation?.given && (open || reservation?.mine) && (
            <button
              type="button" className={open ? 'primary' : 'quiet'} aria-disabled={busy}
              onClick={() => void run(() => (open ? post(path, { shared: joining }) : del(path)))}
              aria-label={joining ? `Je participe : ${item.title}` : open ? `Je l'offre : ${item.title}` : `Annuler, ne plus offrir ${item.title}`}
            >
              {joining ? 'Je participe' : open ? "Je l'offre" : 'Annuler'}
            </button>
          )}
          {!reservation?.given && (!reservation || (reservation.mine && !reservation.shared)) && (
            <button type="button" className="quiet" aria-disabled={busy} onClick={() => void run(() => post(path, { shared: true }))}
              aria-label={`Offrir à plusieurs : ${item.title}`}>
              À plusieurs
            </button>
          )}
        </div>
        <Problem>{error}</Problem>
      </div>
    </li>
  );
}
