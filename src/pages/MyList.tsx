import { useState } from 'react';
import type { MyItem } from '../../shared/types.ts';
import { type Session, useApi } from '../api.ts';
import { plural } from '../format.ts';
import { InstallCard } from '../install.tsx';
import { ItemDetails } from '../ItemDetails.tsx';
import { NotificationsCard } from '../notifications.tsx';
import { Link, navigate } from '../router.tsx';
import { useSorted } from '../sort.tsx';
import { Icon, Parcel, Pending, useTitle } from '../ui.tsx';
import { BirthdayCard, useBirthdayQuestion } from './Birthday.tsx';
import { EMPTY, type Hint, ItemForm, type Opened, openItem } from './ItemForm.tsx';
import { Asked, Audience, OwnActions, Received } from './ownItems.tsx';
import { ShareList } from './ShareList.tsx';

const HINTS: Hint[] = [
  { label: 'Un livre', title: 'Titre et auteur', note: 'Poche, grand format…' },
  { label: 'Un vêtement', title: 'Pull, écharpe, chaussettes…', note: 'Taille, couleur…' },
  { label: 'Une sortie', title: 'Concert, restaurant, spectacle…', note: 'Dates, avec qui…' },
  { label: 'Un jeu', title: 'Jeu de société, jeu vidéo…', note: 'Console, nombre de joueurs…' },
  { label: 'Pour la maison', title: 'Lampe, plaid, plante…', note: 'Couleur, dimensions…' },
  { label: 'Un petit plaisir', title: 'Chocolats, bougie, thé…', note: 'Goût ou parfum préféré…' },
];

/** Page partagée depuis le navigateur du téléphone (voir « share_target » dans le manifeste). */
function draftFromShare(): Opened {
  const query = new URLSearchParams(location.search);
  const [title, text, link] = ['titre', 'texte', 'lien'].map((key) => query.get(key)?.trim() ?? '');
  const url = link || (text.match(/https?:\/\/\S+/)?.[0] ?? '');
  return { ...EMPTY, title: (title || text.replace(url, '').trim()).slice(0, 120), url };
}

export function MyList({ session, adding }: { session: Session; adding: boolean }) {
  useTitle('Ma liste');
  const { data: items, error } = useApi<MyItem[]>('/items');
  const wanted = items?.filter((item) => !item.received);
  const { sorted, select } = useSorted(wanted);
  const [draft, setDraft] = useState<Opened | null>(() => (adding ? draftFromShare() : null));
  const [hint, setHint] = useState<Hint>();
  const birthday = useBirthdayQuestion(session.me);

  function add(chosen?: Hint) {
    setHint(chosen);
    setDraft(EMPTY);
  }

  function close() {
    setDraft(null);
    setHint(undefined);
    if (adding) navigate('/', { replace: true });
  }

  return (
    <>
      <Parcel paper={session.me.paper} title="Ma liste">{wanted && (wanted.length ? plural(wanted.length, 'idée') : 'Aucune idée')}</Parcel>
      {/* Un seul encart à la fois : quelqu'un qui attend, puis la question qui ne se pose qu'une fois. Le reste attend sous la liste. */}
      {session.asks.length ? <Asked names={session.asks} />
        : birthday.wanted && <BirthdayCard me={session.me} onClose={birthday.postpone} />}
      {!session.groups.length && !session.me.shareToken && (
        <p className="notice">Pour l'instant, personne ne voit ta liste. <Link to="/listes">Crée un groupe</Link> et invite tes proches{wanted?.length ? ', ou envoie ta liste par un lien, en bas de cette page' : ''}.</p>
      )}
      <button type="button" className="primary wide" onClick={() => add()}><Icon name="plus" />Ajouter une idée</button>
      {!items && <Pending error={error} />}
      {wanted?.length === 0 && (
        <p className="empty">Note ici tout ce qui te ferait plaisir, au fil de l'année. Tes proches y piocheront leurs idées.</p>
      )}
      {select}
      <ul className="items">
        {sorted.map((item) => (
          <li className="item" key={item.id}>
            <ItemDetails item={item} mine><Audience item={item} groups={session.groups} /></ItemDetails>
            <OwnActions item={item} onEdit={() => setDraft(openItem(item))} />
          </li>
        ))}
      </ul>
      {!!wanted?.length && <p className="hint">Le cœur signale aux autres ce qui te ferait le plus plaisir. Si quelqu'un réserve une de tes idées, rien ne s'affiche ici : la surprise reste entière.</p>}
      {wanted && !session.asks.length && !birthday.wanted && <><InstallCard /><NotificationsCard /></>}
      {wanted && wanted.length < 3 && (
        <section>
          <h2>Besoin d'inspiration ?</h2>
          <div className="actions">
            {HINTS.map((one) => <button type="button" className="plain" key={one.label} onClick={() => add(one)}>{one.label}</button>)}
          </div>
        </section>
      )}
      {!!wanted?.length && <ShareList token={session.me.shareToken} me={session.me} />}
      <Received items={items?.filter((item) => item.received) ?? []} />
      {draft && <ItemForm draft={draft} hint={hint} groups={session.groups} onClose={close} />}
    </>
  );
}
