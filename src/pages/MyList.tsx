import { useState } from 'react';
import type { Item, MyItem } from '../../shared/types.ts';
import { del, patch, post, refresh, useAction, useApi } from '../api.ts';
import type { Session } from '../App.tsx';
import { plural } from '../format.ts';
import { InstallCard } from '../install.tsx';
import { ItemDetails } from '../ItemDetails.tsx';
import { Link, navigate } from '../router.tsx';
import { Dialog, Field, Icon, Parcel, Pending, Problem, notify, onFormSubmit, useTitle } from '../ui.tsx';

type Draft = { id?: string; title: string; url: string; price: string; note: string };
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

  function close() {
    setDraft(null);
    if (adding) navigate('/', { replace: true });
  }

  const edit = (item: Item) => setDraft({
    id: item.id, title: item.title, url: item.url ?? '', note: item.note ?? '',
    price: item.priceCents === null ? '' : String(item.priceCents / 100).replace('.', ','),
  });

  async function remove(item: Item) {
    try {
      await del(`/items/${item.id}`);
      notify('Idée retirée de ta liste.', () => void post(`/items/${item.id}/restore`).then(refresh, (e: Error) => notify(e.message)));
    } catch (failure) {
      notify((failure as Error).message);
    }
    await refresh();
  }

  async function receive(item: Item) {
    try {
      await post(`/items/${item.id}/received`);
      notify('Rangé dans tes cadeaux reçus.', () => void putBack(item));
    } catch (failure) {
      notify((failure as Error).message);
    }
    await refresh();
  }

  const putBack = (item: Item) => del(`/items/${item.id}/received`).then(refresh, (e: Error) => notify(e.message));

  return (
    <>
      <Parcel paper={session.me.paper} title="Ma liste">{wanted && (wanted.length ? plural(wanted.length, 'idée') : 'Aucune idée')}</Parcel>
      <InstallCard />
      {!session.groups.length && (
        <p className="notice">Pour l'instant, personne ne voit ta liste. <Link to="/listes">Crée un groupe</Link> et invite tes proches.</p>
      )}
      <button type="button" className="primary wide" onClick={() => setDraft(EMPTY)}><Icon name="plus" />Ajouter une idée</button>
      {!items && <Pending error={error} />}
      {wanted?.length === 0 && (
        <p className="empty">Note ici tout ce qui te ferait plaisir, au fil de l'année. Tes proches y piocheront leurs idées.</p>
      )}
      <ul className="items">
        {wanted?.map((item) => (
          <li className="item" key={item.id}>
            <ItemDetails item={item} />
            <div className="item-actions">
              <button type="button" className="quiet" onClick={() => receive(item)} aria-label={`J'ai reçu ${item.title}`}>Reçu</button>
              <button type="button" className="quiet" onClick={() => edit(item)} aria-label={`Modifier ${item.title}`}>Modifier</button>
              <button type="button" className="quiet" onClick={() => remove(item)} aria-label={`Retirer ${item.title}`}>Retirer</button>
            </div>
          </li>
        ))}
      </ul>
      {!!wanted?.length && <p className="hint">Si quelqu'un réserve une de tes idées, rien ne s'affiche ici. La surprise reste entière.</p>}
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
      {draft && <ItemForm draft={draft} onClose={close} />}
    </>
  );
}

function ItemForm({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values) => {
    if (await run(() => (draft.id ? patch(`/items/${draft.id}`, values) : post('/items', values)))) onClose();
  });
  return (
    <Dialog title={draft.id ? "Modifier l'idée" : 'Ajouter une idée'} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Idée de cadeau" name="title" required maxLength={120} defaultValue={draft.title} autoComplete="off" />
        <Field label="Lien vers le produit" name="url" inputMode="url" defaultValue={draft.url} autoComplete="off"
          autoCapitalize="none" spellCheck={false} placeholder="https://" hint="Facultatif. Colle l'adresse de la page du produit." />
        <div className="columns">
          <Field label="Prix environ" name="price" inputMode="decimal" defaultValue={draft.price} autoComplete="off" placeholder="25 €" />
          <Field label="Précisions" name="note" maxLength={500} defaultValue={draft.note} autoComplete="off" placeholder="Taille, couleur…" />
        </div>
        <Problem>{error}</Problem>
        <div className="actions">
          <button className="primary" disabled={busy}>{draft.id ? 'Enregistrer' : 'Ajouter à ma liste'}</button>
        </div>
      </form>
    </Dialog>
  );
}
