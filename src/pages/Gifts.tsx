import type { Gift, Member } from '../../shared/types.ts';
import { type Session, del, post, useAction, useApi } from '../api.ts';
import { daysUntil, de, formatBirthday, formatPrice, inDays, people, plural, siteName } from '../format.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Link } from '../router.tsx';
import { Patch, Pending, Problem, useTitle } from '../ui.tsx';
import { Draws } from './Draw.tsx';

/** Assez tôt pour s'organiser, sans afficher toute l'année. */
const AHEAD = 60;

export function Gifts({ session }: { session: Session }) {
  useTitle('À offrir');
  const { data: gifts, error } = useApi<Gift[]>('/gifts');
  const todo = gifts?.filter((gift) => !gift.reservation.given);
  const given = gifts?.filter((gift) => gift.reservation.given) ?? [];
  return (
    <>
      <h1>À offrir</h1>
      <Draws session={session} />
      <Birthdays session={session} gifts={todo ?? []} />
      {!gifts && <Pending error={error} />}
      {todo?.length === 0 && (
        <p className="empty">
          {given.length ? "Tu n'as plus rien à offrir pour l'instant." : "Tu n'as rien réservé."} Ouvre la liste d'un proche et choisis « Je l'offre » : le cadeau se rangera ici.
        </p>
      )}
      {todo?.length === 0 && <Link to="/listes" className="primary">Voir les listes</Link>}
      <Recipients gifts={todo ?? []} />
      {!!given.length && (
        <details className="archive">
          <summary>Déjà offerts ({given.length})</summary>
          <Recipients gifts={given} />
        </details>
      )}
    </>
  );
}

function Birthdays({ session: { me, groups, children }, gifts }: { session: Session; gifts: Gift[] }) {
  const everyone = new Map<string, Pick<Member, 'id' | 'name' | 'paper' | 'birthday' | 'free' | 'ideas'>>();
  for (const member of [...children, ...groups.flatMap((group) => group.members)]) {
    // Dans deux groupes, une même personne peut montrer plus d'idées dans l'un que dans l'autre.
    if (member.id !== me.id && !('apart' in member) && (everyone.get(member.id)?.ideas ?? -1) < member.ideas) everyone.set(member.id, member);
  }
  const soon = [...everyone.values()].flatMap((person) => (person.birthday ? [{ ...person, days: daysUntil(person.birthday) }] : []))
    .filter(({ days }) => days <= AHEAD).sort((a, b) => a.days - b.days);
  if (!soon.length) return null;
  return (
    <section className="group">
      <div className="group-head"><h2>Prochains anniversaires</h2></div>
      {soon.map(({ id, name, paper, birthday, days, free, ideas }) => {
        const planned = gifts.filter((gift) => gift.person.id === id).map((gift) => gift.title);
        return (
          <Link to={`/listes/${id}`} className="row" key={id}>
            <Patch paper={paper} name={name} />
            <span className="row-text">
              <strong>{name}</strong>
              <small>Le {formatBirthday(birthday!)}, {inDays(days)}</small>
              <small className={planned.length ? undefined : 'soon'}>{planned.length ? `Tu as prévu : ${people(planned, 0)}`
                : free ? plural(free, 'idée libre', 'idées libres') : ideas ? 'Tout est déjà réservé' : "Pas encore d'idée"}</small>
            </span>
          </Link>
        );
      })}
    </section>
  );
}

function Recipients({ gifts }: { gifts: Gift[] }) {
  const byPerson = new Map<string, Gift[]>();
  for (const gift of gifts) byPerson.set(gift.person.id, [...(byPerson.get(gift.person.id) ?? []), gift]);
  return [...byPerson.values()].map((list) => (
    <section key={list[0].person.id} className="recipient">
      <h2>
        <Link to={`/listes/${list[0].person.id}`}><Patch paper={list[0].person.paper} name={list[0].person.name} />{list[0].person.name}</Link>
      </h2>
      <ul className="items">{list.map((gift) => <GiftRow key={gift.id} gift={gift} />)}</ul>
    </section>
  ));
}

/** Seulement ce qui a changé, tel que c'était avant. */
function formerly(gift: Gift) {
  const before = gift.before!;
  return [
    before.title !== gift.title && `« ${before.title} »`,
    before.priceCents !== gift.priceCents && (before.priceCents === null ? 'sans prix' : formatPrice(before.priceCents)),
    before.note !== gift.note && (before.note ? `précisions « ${before.note} »` : 'sans précisions'),
    before.url !== gift.url && (before.url ? `un autre lien vers ${siteName(before.url)}` : 'sans lien'),
  ].filter(Boolean).join(', ');
}

function Notice({ gift }: { gift: Gift }) {
  const { name } = gift.person;
  if (gift.received) return <p className="notice">{name} a indiqué avoir reçu ce cadeau. Si c'est le tien, marque-le comme offert.</p>;
  if (gift.removed) return <p className="notice">Cette idée n'est plus visible dans la liste {de(name)}. Vérifie avant d'acheter.</p>;
  if (gift.before) return <p className="notice">{name} a modifié cette idée depuis ta réservation. Avant : {formerly(gift)}.</p>;
  return null;
}

function GiftRow({ gift }: { gift: Gift }) {
  const { run, busy, error } = useAction();
  const { shared, given, others, hidden } = gift.reservation;
  const path = `/items/${gift.id}/reservation`;
  const count = others.length + hidden + 1;
  const leave = gift.removed || gift.received ? 'Enlever' : shared ? 'Ne plus participer' : 'Ne plus offrir';
  return (
    <li className="item">
      <ItemDetails item={gift} />
      {shared && (
        <p className="together">
          {count === 1 ? "À plusieurs : personne d'autre pour l'instant." : `À plusieurs, avec ${people(others, hidden)}.`}
          {count > 1 && gift.priceCents !== null && ` Environ ${formatPrice(Math.ceil(gift.priceCents / count / 100) * 100)} chacun.`}
        </p>
      )}
      {!given && <Notice gift={gift} />}
      <div className="item-actions">
        {given ? (
          <button type="button" className="quiet" disabled={busy} onClick={() => void run(() => del(`${path}/given`))}
            aria-label={`Remettre à offrir ${gift.title}`}>Remettre à offrir</button>
        ) : (
          <>
            <button type="button" className="plain" disabled={busy} onClick={() => void run(() => post(`${path}/given`))}
              aria-label={`Marquer comme offert : ${gift.title}`}>Offert</button>
            {gift.unseen && (
              <button type="button" className="quiet" disabled={busy} onClick={() => void run(() => post(`${path}/seen`))}
                aria-label={`J'ai vu le changement : ${gift.title}`}>J'ai vu</button>
            )}
            <button type="button" className="quiet" disabled={busy} onClick={() => void run(() => del(path))}
              aria-label={`${leave} : ${gift.title}`}>{leave}</button>
          </>
        )}
      </div>
      <Problem>{error}</Problem>
    </li>
  );
}
