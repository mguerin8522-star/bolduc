import { useState } from 'react';
import type { PersonList, ReservableItem } from '../../shared/types.ts';
import { type Session, post, useAction, useApi } from '../api.ts';
import { birthdaySoon, formatBirthday, formatDay, plural } from '../format.ts';
import { Link } from '../router.tsx';
import { useSorted } from '../sort.tsx';
import { Icon, Parcel, Pending, Problem, notify, useTitle } from '../ui.tsx';
import { ManagedList } from './Children.tsx';
import { ReportOrBlock } from './Safety.tsx';
import { Wish } from './Wish.tsx';

export function PersonPage({ session, id }: { session: Session; id: string }) {
  const { data: person, error } = useApi<PersonList>(`/people/${id}`);
  useTitle(person?.name ?? 'Liste');
  const back = <Link to="/listes" className="back mobile-only"><Icon name="back" />Les listes</Link>;
  if (!person || error?.status === 404) return <>{back}<Pending error={error} /></>;

  const soon = birthdaySoon(person.birthday);
  const managed = person.managedBy?.id === session.me.id;
  return (
    <>
      {back}
      <Parcel paper={person.paper} title={person.name}>
        {person.birthday
          ? <>Anniversaire le {formatBirthday(person.birthday)}{soon && `, ${soon}`}</>
          : plural(person.items.length, 'idée')}
      </Parcel>
      {managed ? <ManagedList session={session} person={person} /> : <OtherList session={session} person={person} />}
    </>
  );
}

/** Quelqu'un d'autre s'en charge entièrement : je ne peux plus rien y faire. */
const isTaken = ({ reservation }: ReservableItem) => !!reservation && !reservation.mine && (!reservation.shared || reservation.given);

function OtherList({ session, person }: { session: Session; person: PersonList }) {
  const { name, managedBy } = person;
  const { sorted, select } = useSorted(person.items);
  const [free, setFree] = useState(false);
  const shown = free ? sorted.filter((item) => !isTaken(item)) : sorted;
  return (
    <>
      {managedBy && <p>{managedBy.name} s'occupe de cette liste.</p>}
      {!!person.items.length && (
        <p className="hint">{managedBy ? `${managedBy.name} voit les réservations, pour éviter les doublons.` : `${name} ne voit pas les réservations.`} Avec « À plusieurs », d'autres peuvent participer au même cadeau.</p>
      )}
      {select && (
        <div className="sorting">
          {select}
          {(free || person.items.some(isTaken)) && (
            <label className="check"><input type="checkbox" checked={free} onChange={(event) => setFree(event.target.checked)} />Cacher les cadeaux déjà pris</label>
          )}
        </div>
      )}
      {!!person.items.length && !shown.length && <p className="empty">Tout est déjà pris par les autres.</p>}
      <ul className="items">
        {shown.map((item) => <Wish key={item.id} item={item} personId={person.id} me={session.me} />)}
      </ul>
      <AskIdeas person={person} />
      <ReportOrBlock person={person} />
    </>
  );
}

/** Présent même quand la liste est pleine : demander ne doit pas laisser deviner que tout est réservé. */
function AskIdeas({ person: { id, name: listName, managedBy, items, askedAt } }: { person: PersonList }) {
  // Pour un enfant, on s'adresse à la personne qui s'occupe de sa liste.
  const name = managedBy?.name ?? listName;
  const { run, busy, error } = useAction();
  const [notified, setNotified] = useState<boolean>();
  const [shown, setShown] = useState(false);
  const empty = !items.length;
  const message = managedBy
    ? `Coucou ${name} ! Note des idées de cadeaux pour ${listName} sur Bolduc, ça nous aidera. ${location.origin}/listes/${id}`
    : `Coucou ${name} ! Note tes idées de cadeaux sur Bolduc, ça nous aidera à te faire plaisir. ${location.origin}`;

  const ask = () => run(async () => setNotified((await post<{ notified: boolean }>(`/people/${id}/ask`)).notified));
  async function write() {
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

  const outcome = notified === undefined ? `Tu as demandé des idées à ${name} ${askedAt && formatDay(askedAt)}.`
    : notified ? `C'est demandé : une notification vient de partir vers ${name}.`
    : `C'est demandé : ${name} le verra en ouvrant Bolduc. Aucune notification n'a pu partir, un message peut aider.`;
  return (
    <section className="ask">
      {empty && !askedAt && <p className="empty">Pas encore d'idée dans la liste de {listName}.</p>}
      <div role="status">{askedAt && <p>{outcome}</p>}</div>
      {askedAt
        ? <button type="button" className="plain" onClick={() => void write()}>Envoyer aussi un message</button>
        : <button type="button" className={empty ? 'primary' : 'plain'} disabled={busy} onClick={() => void ask()}>Demander des idées à {name}</button>}
      {shown && <p className="notice">{message}</p>}
      <Problem>{error}</Problem>
    </section>
  );
}
