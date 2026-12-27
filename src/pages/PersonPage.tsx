import { useState } from 'react';
import type { PersonList, ReservableItem, Reservation } from '../../shared/types.ts';
import { del, post, preview, useAction, useApi } from '../api.ts';
import type { Session } from '../App.tsx';
import { birthdaySoon, formatBirthday, people, plural } from '../format.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Link } from '../router.tsx';
import { Icon, Parcel, Pending, Problem, notify, useTitle } from '../ui.tsx';

export function PersonPage({ session, id }: { session: Session; id: string }) {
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
      {!person.items.length && <AskIdeas name={person.name} />}
      <ul className="items">
        {person.items.map((item) => <Wish key={item.id} item={item} personId={id} me={session.me} />)}
      </ul>
    </>
  );
}

function AskIdeas({ name }: { name: string }) {
  const [shown, setShown] = useState(false);
  const message = `Coucou ${name} ! Note tes idées de cadeaux sur Bolduc, ça nous aidera à te faire plaisir. ${location.origin}`;
  async function ask() {
    if ('share' in navigator) {
      await navigator.share({ text: message }).catch(() => {});
      return;
    }
    try {
      await (navigator as Navigator).clipboard.writeText(message);
      notify(`Message copié : colle-le dans ta conversation avec ${name}.`);
    } catch {
      setShown(true);
    }
  }
  return (
    <>
      <p className="empty">Pas encore d'idée dans la liste de {name}. Un petit message peut aider : il est déjà écrit, tu choisis où l'envoyer.</p>
      <button type="button" className="primary wide" onClick={() => void ask()}>Demander des idées à {name}</button>
      {shown && <p className="notice">{message}</p>}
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

function Wish({ item, personId, me }: { item: ReservableItem; personId: string; me: Session['me'] }) {
  const { run, busy, error } = useAction();
  const { reservation } = item;
  const path = `/items/${item.id}/reservation`;
  const open = !reservation || (reservation.shared && !reservation.mine);
  const joining = !!reservation && open;

  /** L'écran change dès l'appui ; le serveur confirme ensuite. */
  const show = (next: Reservation | null) => () =>
    preview<PersonList>(`/people/${personId}`, (list) => ({
      ...list, items: list.items.map((other) => (other.id === item.id ? { ...other, reservation: next } : other)),
    }));
  const alone: Reservation = { mine: true, shared: false, given: false, by: me, others: [], hidden: 0 };
  function toggle() {
    if (!open) {
      const left = reservation!.others.length + reservation!.hidden;
      return run(() => del(path), show(left ? { ...reservation!, mine: false, by: null } : null));
    }
    return run(() => post(path, { shared: joining }), show(reservation ? { ...reservation, mine: true, by: me } : alone));
  }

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
              onClick={() => void toggle()}
              aria-label={joining ? `Je participe : ${item.title}` : open ? `Je l'offre : ${item.title}` : `Annuler, ne plus offrir ${item.title}`}
            >
              {joining ? 'Je participe' : open ? "Je l'offre" : 'Annuler'}
            </button>
          )}
          {!reservation?.given && (!reservation || (reservation.mine && !reservation.shared)) && (
            <button type="button" className="quiet" aria-disabled={busy} onClick={() => void run(() => post(path, { shared: true }), show({ ...alone, shared: true }))}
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
