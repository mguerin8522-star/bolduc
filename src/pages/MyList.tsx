import { useEffect, useRef, useState } from 'react';
import type { Group, MyItem } from '../../shared/types.ts';
import { del, patch, post, refresh, useAction, useApi } from '../api.ts';
import type { Session } from '../App.tsx';
import { type Draft, dropDraft, keepDraft, keptDraft } from '../drafts.ts';
import { people, plural } from '../format.ts';
import { InstallCard } from '../install.tsx';
import { ItemDetails } from '../ItemDetails.tsx';
import { NotificationsCard } from '../notifications.tsx';
import { Link, navigate } from '../router.tsx';
import { Dialog, Field, Icon, Parcel, Pending, Problem, notify, onFormSubmit, useTitle } from '../ui.tsx';

/** Des pistes pour démarrer une liste : seulement des exemples, rien n'est rempli à la place de la personne. */
type Hint = { label: string; title: string; note: string };
const HINTS: Hint[] = [
  { label: 'Un livre', title: 'Titre et auteur', note: 'Poche, grand format…' },
  { label: 'Un vêtement', title: 'Pull, écharpe, chaussettes…', note: 'Taille, couleur…' },
  { label: 'Une sortie', title: 'Concert, restaurant, spectacle…', note: 'Dates, avec qui…' },
  { label: 'Un jeu', title: 'Jeu de société, jeu vidéo…', note: 'Console, nombre de joueurs…' },
  { label: 'Pour la maison', title: 'Lampe, plaid, plante…', note: 'Couleur, dimensions…' },
  { label: 'Un petit plaisir', title: 'Chocolats, bougie, thé…', note: 'Goût ou parfum préféré…' },
];
const EMPTY: Draft = { title: '', url: '', price: '', note: '' };

/** Page partagée depuis le navigateur du téléphone (voir « share_target » dans le manifeste). */
function draftFromShare(): Draft {
  const query = new URLSearchParams(location.search);
  const [title, text, link] = ['titre', 'texte', 'lien'].map((key) => query.get(key)?.trim() ?? '');
  const url = link || (text.match(/https?:\/\/\S+/)?.[0] ?? '');
  return { ...EMPTY, title: (title || text.replace(url, '').trim()).slice(0, 120), url };
}

export function MyList({ session, adding }: { session: Session; adding: boolean }) {
  useTitle('Ma liste');
  const { data: items, error } = useApi<MyItem[]>('/items');
  const wanted = items?.filter((item) => !item.received);
  const received = items?.filter((item) => item.received) ?? [];
  const [draft, setDraft] = useState<Draft | null>(() => (adding ? draftFromShare() : null));
  const [hint, setHint] = useState<Hint>();

  function add(chosen?: Hint) {
    setHint(chosen);
    setDraft(EMPTY);
  }

  function close() {
    setDraft(null);
    setHint(undefined);
    if (adding) navigate('/', { replace: true });
  }

  const edit = (item: MyItem) => setDraft({
    id: item.id, title: item.title, url: item.url ?? '', note: item.note ?? '',
    price: item.priceCents === null ? '' : String(item.priceCents / 100).replace('.', ','),
    groups: item.groups ?? undefined,
  });

  async function remove(item: MyItem) {
    try {
      await del(`/items/${item.id}`);
      notify('Idée retirée de ta liste.', () => void post(`/items/${item.id}/restore`).then(refresh, (e: Error) => notify(e.message)));
    } catch (failure) {
      notify((failure as Error).message);
    }
    await refresh();
  }

  async function receive(item: MyItem) {
    try {
      await post(`/items/${item.id}/received`);
      notify('Rangé dans tes cadeaux reçus.', () => void putBack(item));
    } catch (failure) {
      notify((failure as Error).message);
    }
    await refresh();
  }

  const putBack = (item: MyItem) => del(`/items/${item.id}/received`).then(refresh, (e: Error) => notify(e.message));

  return (
    <>
      <Parcel paper={session.me.paper} title="Ma liste">{wanted && (wanted.length ? plural(wanted.length, 'idée') : 'Aucune idée')}</Parcel>
      <InstallCard />
      <NotificationsCard />
      {!session.groups.length && (
        <p className="notice">Pour l'instant, personne ne voit ta liste. <Link to="/listes">Crée un groupe</Link> et invite tes proches.</p>
      )}
      {!!session.asks.length && <Asked names={session.asks} />}
      <button type="button" className="primary wide" onClick={() => add()}><Icon name="plus" />Ajouter une idée</button>
      {!items && <Pending error={error} />}
      {wanted?.length === 0 && (
        <p className="empty">Note ici tout ce qui te ferait plaisir, au fil de l'année. Tes proches y piocheront leurs idées.</p>
      )}
      <ul className="items">
        {wanted?.map((item) => (
          <li className="item" key={item.id}>
            <ItemDetails item={item}><Audience item={item} groups={session.groups} /></ItemDetails>
            <div className="item-actions">
              <button type="button" className="quiet" onClick={() => receive(item)} aria-label={`J'ai reçu ${item.title}`}>Reçu</button>
              <button type="button" className="quiet" onClick={() => edit(item)} aria-label={`Modifier ${item.title}`}>Modifier</button>
              <button type="button" className="quiet" onClick={() => remove(item)} aria-label={`Retirer ${item.title}`}>Retirer</button>
            </div>
          </li>
        ))}
      </ul>
      {!!wanted?.length && <p className="hint">Si quelqu'un réserve une de tes idées, rien ne s'affiche ici. La surprise reste entière.</p>}
      {wanted && wanted.length < 3 && (
        <section>
          <h2>Besoin d'inspiration ?</h2>
          <div className="actions">
            {HINTS.map((one) => <button type="button" className="plain" key={one.label} onClick={() => add(one)}>{one.label}</button>)}
          </div>
        </section>
      )}
      {!!received.length && (
        <details className="archive">
          <summary>Déjà reçus ({received.length})</summary>
          <ul className="items">
            {received.map((item) => (
              <li className="item" key={item.id}>
                <ItemDetails item={item} />
                <div className="item-actions">
                  <button type="button" className="quiet" onClick={() => void putBack(item)} aria-label={`Remettre ${item.title} dans ma liste`}>Remettre dans ma liste</button>
                  <button type="button" className="quiet" onClick={() => remove(item)} aria-label={`Retirer ${item.title}`}>Retirer</button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {draft && <ItemForm draft={draft} hint={hint} groups={session.groups} onClose={close} />}
    </>
  );
}

function Asked({ names }: { names: string[] }) {
  const { run, busy, error } = useAction();
  return (
    <aside className="callout" aria-labelledby="demande">
      <div className="dialog-head">
        <h2 id="demande">{people(names, 0)} {names.length > 1 ? 'aimeraient' : 'aimerait'} des idées pour ta liste</h2>
        <button type="button" className="quiet square" aria-label="Fermer la demande" disabled={busy} onClick={() => void run(() => post('/asks/close'))}><Icon name="close" /></button>
      </div>
      <p>Note ce qui te ferait plaisir, même en deux mots.</p>
      <Problem>{error}</Problem>
    </aside>
  );
}

/** Rien à dire quand tout le monde la voit : c'est le cas habituel. */
function Audience({ item, groups }: { item: MyItem; groups: Group[] }) {
  if (!item.groups || !groups.length) return null;
  const names = groups.filter((group) => item.groups!.includes(group.id)).map((group) => group.name);
  return (
    <p className="audience">
      {names.length ? `Visible seulement dans ${people(names, 0)}` : "Personne ne voit cette idée. Modifie-la pour choisir un groupe."}
    </p>
  );
}

const TEXTS = ['title', 'url', 'price', 'note'] as const;
const sameGroups = (a?: string[], b?: string[]) => a === b || (!!a && !!b && a.length === b.length && a.every((id) => b.includes(id)));

function ItemForm({ draft, hint, groups, onClose }: { draft: Draft; hint?: Hint; groups: Group[]; onClose: () => void }) {
  const { run, busy, error } = useAction();
  const form = useRef<HTMLFormElement>(null);
  // Une page partagée depuis une boutique passe avant un ancien brouillon.
  const [kept, setKept] = useState(() => (draft.id || !(draft.title || draft.url) ? keptDraft(draft.id) : undefined));
  const start = kept ?? draft;
  /** undefined : visible dans tous les groupes. */
  const [audience, setAudience] = useState(start.groups);
  const everyone = groups.map((group) => group.id);
  const chosen = audience ?? everyone;

  /** Ce qui est écrit, ou undefined si rien n'a bougé. */
  function written(): Draft | undefined {
    if (!form.current) return undefined;
    const values = new FormData(form.current);
    const next: Draft = { id: draft.id, title: '', url: '', price: '', note: '', groups: audience };
    for (const key of TEXTS) next[key] = String(values.get(key) ?? '');
    return TEXTS.some((key) => next[key] !== draft[key]) || !sameGroups(audience, draft.groups) ? next : undefined;
  }

  const current = useRef(written);
  current.current = written;
  useEffect(() => {
    // Le téléphone peut fermer l'application pendant qu'on va copier un lien ailleurs.
    const onHide = () => {
      const text = document.visibilityState === 'hidden' && current.current();
      if (text) keepDraft(text);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  function leave() {
    const text = written();
    if (text) {
      keepDraft(text);
      notify(draft.id ? 'Tes changements sont gardés : touche « Modifier » pour les reprendre.' : 'Ton texte est gardé : touche « Ajouter une idée » pour le reprendre.');
    } else dropDraft(draft.id);
    onClose();
  }

  function restart() {
    dropDraft(draft.id);
    setKept(undefined);
    setAudience(draft.groups);
  }

  const toggle = (id: string, on: boolean) => {
    const next = everyone.filter((other) => (other === id ? on : chosen.includes(other)));
    setAudience(next.length === everyone.length ? undefined : next);
  };

  const submit = onFormSubmit(async (values) => {
    // Sans changement, on n'envoie rien : une idée limitée ne s'ouvre pas aux prochains groupes par erreur.
    const body = sameGroups(audience, draft.groups) ? values : { ...values, groups: audience ?? null };
    if (!(await run(() => (draft.id ? patch(`/items/${draft.id}`, body) : post('/items', body))))) return;
    dropDraft(draft.id);
    onClose();
  });
  return (
    <Dialog title={draft.id ? "Modifier l'idée" : 'Ajouter une idée'} onClose={leave}>
      {kept && (
        <p className="notice">On reprend où tu en étais. <button type="button" className="link" onClick={restart}>Repartir de zéro</button></p>
      )}
      <form onSubmit={submit} ref={form} key={kept ? 'repris' : 'neuf'}>
        <Field label="Idée de cadeau" name="title" required maxLength={120} defaultValue={start.title} autoComplete="off" placeholder={hint?.title} />
        <Field label="Lien vers le produit" name="url" inputMode="url" defaultValue={start.url} autoComplete="off"
          autoCapitalize="none" spellCheck={false} placeholder="https://" hint="Facultatif. Colle l'adresse de la page du produit." />
        <div className="columns">
          <Field label="Prix environ" name="price" inputMode="decimal" defaultValue={start.price} autoComplete="off" placeholder="25 €" />
          <Field label="Précisions" name="note" maxLength={500} defaultValue={start.note} autoComplete="off" placeholder={hint?.note ?? 'Taille, couleur…'} />
        </div>
        {(groups.length > 1 || (!!groups.length && !!draft.groups)) && (
          <fieldset>
            <legend>Qui peut la voir ?</legend>
            <div className="choices">
              {groups.map((group) => (
                <label className="check" key={group.id}>
                  <input type="checkbox" checked={chosen.includes(group.id)} onChange={(event) => toggle(group.id, event.target.checked)} />
                  {group.name}
                </label>
              ))}
            </div>
            <p className="hint">{audience ? 'Les autres groupes ne sauront pas que cette idée existe.' : 'Tous tes groupes, y compris les prochains.'}</p>
          </fieldset>
        )}
        <Problem>{error}</Problem>
        <div className="actions">
          <button className="primary" disabled={busy}>{draft.id ? 'Enregistrer' : 'Ajouter à ma liste'}</button>
        </div>
      </form>
    </Dialog>
  );
}
