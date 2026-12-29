import type { ReactNode } from 'react';
import type { PersonList, ReservableItem, Reservation } from '../../shared/types.ts';
import { type Session, del, post, preview, useAction } from '../api.ts';
import { people } from '../format.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Problem, notify } from '../ui.tsx';

/** Qui offre, en quelques mots. */
function status({ mine, shared, given, by, others, hidden }: Reservation) {
  if (given) return mine ? (shared ? 'Offert, avec toi' : "Tu l'as offert") : by && !shared ? `Offert par ${by.name}` : 'Déjà offert';
  if (!shared) return mine ? "Tu l'offres" : by ? `${by.name} l'offre` : 'Déjà réservé';
  const together = people(others, hidden);
  if (mine) return together ? `Tu participes, avec ${together}` : 'Tu participes, ouvert à plusieurs';
  return `À plusieurs, avec ${together}`;
}

/** `mine` : une liste dont je m'occupe. `children` : ce que je peux y faire en plus. */
export function Wish({ item, personId, me, mine, about, children }: {
  item: ReservableItem; personId: string; me: Session['me']; mine?: boolean; about?: ReactNode; children?: ReactNode;
}) {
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

  async function share() {
    if (await run(() => post(path, { shared: true }), show({ ...alone, shared: true }))) notify('Tu participes. Les autres peuvent maintenant te rejoindre sur ce cadeau.');
  }

  const wrapping = reservation ? `wrapped paper paper-${reservation.by?.paper ?? 'plain'}` : '';
  return (
    <li className={`item-shell ${wrapping}`}>
      <div className="item">
        <ItemDetails item={item} mine={mine}>{about}</ItemDetails>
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
            <button type="button" className="quiet" aria-disabled={busy} onClick={() => void share()}
              aria-label={`Offrir à plusieurs : ${item.title}`}>
              À plusieurs
            </button>
          )}
        </div>
        <Problem>{error}</Problem>
        {children}
      </div>
    </li>
  );
}
