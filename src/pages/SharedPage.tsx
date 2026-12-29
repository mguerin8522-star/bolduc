import { useState } from 'react';
import type { About, Item, SharedList, SharedState } from '../../shared/types.ts';
import { del, post, refresh, useAction, useApi } from '../api.ts';
import { de, plural } from '../format.ts';
import { ItemDetails } from '../ItemDetails.tsx';
import { Link, navigate } from '../router.tsx';
import { useSorted } from '../sort.tsx';
import { Dialog, Field, Parcel, Pending, Problem, Toaster, notify, onFormSubmit, useTitle } from '../ui.tsx';
import { LegalLinks } from './Legal.tsx';

/** Une liste ouverte par son lien, sans compte. */
export function SharedPage({ token }: { token: string }) {
  const { data: list, error } = useApi<SharedList>(`/shared/${token}`);
  useTitle(list ? `Liste ${de(list.name)}` : 'Liste de cadeaux');
  return (
    <main className="legal shared">
      <p className="brand"><Link to="/">Chut Cadeau</Link></p>
      {list && error?.status !== 404 ? <Opened token={token} list={list} /> : <><h1>Liste de cadeaux</h1><Pending error={error} /></>}
      <LegalLinks />
      <Toaster />
    </main>
  );
}

function Opened({ token, list }: { token: string; list: SharedList }) {
  const { sorted, select } = useSorted(list.items);
  // Quelqu'un qui a déjà réservé ici n'est pas la personne à surprendre.
  const [asked, setAsked] = useState(false);
  const shown = list.you === 'visitor' && (asked || !!list.guest);
  return (
    <>
      <Parcel paper={list.paper} title={list.name}>{plural(list.items.length, 'idée')}</Parcel>
      {list.managedBy && <p>{list.managedBy} s'occupe de cette liste.</p>}
      {list.you === 'owner' && <p className="notice">C'est ta liste, telle que la voient ceux à qui tu envoies le lien. <Link to="/">Revenir à ma liste</Link></p>}
      {list.you === 'account' && <AddList token={token} name={list.name} />}
      {list.you === 'visitor' && !shown && (
        <aside className="callout" aria-labelledby="libre">
          <h2 id="libre">Envie d'offrir quelque chose ?</h2>
          <p>Regarde ce qui est encore libre, et réserve pour éviter les doublons. Pas besoin de compte.</p>
          <div className="actions"><button type="button" className="primary" onClick={() => setAsked(true)}>Voir ce qui est libre</button></div>
          <p className="hint">{list.managedBy ? `Garde le secret devant ${list.name}.` : `${list.name}, si c'est toi : n'appuie pas, tu gâcherais ta surprise.`}</p>
        </aside>
      )}
      {!list.items.length && <p className="empty">Pas encore d'idée dans cette liste. Reviens un peu plus tard.</p>}
      {select}
      {shown ? <Free token={token} list={list} items={sorted} /> : (
        <ul className="items">{sorted.map((item) => <li className="item" key={item.id}><ItemDetails item={item} from={`/shared/${token}`} /></li>)}</ul>
      )}
      {list.you === 'visitor' && (
        <section>
          <h2>Et toi, qu'est-ce qui te ferait plaisir ?</h2>
          <p>Avec un compte, tu notes tes propres idées, tu retrouves cette liste, et tu réserves à plusieurs.</p>
          <div className="actions"><Link to={`/inscription?suite=${encodeURIComponent(`/liste/${token}`)}`} className="plain">Créer mon compte</Link></div>
        </section>
      )}
      <Contact name={list.name} />
    </>
  );
}

function AddList({ token, name }: { token: string; name: string }) {
  const { run, busy, error } = useAction();
  const add = () => run(async () => {
    const { id } = await post<{ id: string }>(`/shared/${token}/follow`);
    await refresh();
    navigate(`/listes/${id}`, { replace: true });
  });
  return (
    <aside className="callout">
      <p>Ajoute la liste {de(name)} aux tiennes pour voir ce qui est libre, réserver, et la retrouver facilement.</p>
      <Problem>{error}</Problem>
      <div className="actions"><button type="button" className="primary" disabled={busy} onClick={() => void add()}>Ajouter à mes listes</button></div>
    </aside>
  );
}

function Free({ token, list, items }: { token: string; list: SharedList; items: Item[] }) {
  const { data: states, error: failure } = useApi<SharedState[]>(`/shared/${token}/states`);
  const { run, busy, error } = useAction();
  const [chosen, setChosen] = useState<Item | null>(null);
  if (!states) return <Pending error={failure} />;
  const path = (id: string) => `/shared/${token}/items/${id}/reservation`;
  const stateOf = (id: string) => states.find((state) => state.id === id)?.state;
  const reserve = (item: Item, name?: string) => run(async () => {
    await post(path(item.id), { name });
    notify(`C'est noté : tu offres « ${item.title} ».`);
  });
  const submit = onFormSubmit(async ({ name }) => { if (await reserve(chosen!, name)) setChosen(null); });
  return (
    <>
      {list.guest && <p className="hint">Tu réserves en tant que {list.guest}. Pour changer d'avis, reviens par ce lien, sur cet appareil.</p>}
      {states.filter((state) => state.gone).map((state) => (
        <p className="notice" key={state.id}>
          Tu avais réservé « {state.title} », mais cette idée n'est plus dans la liste. Vérifie avant d'acheter.{' '}
          <button type="button" className="link" disabled={busy} onClick={() => void run(() => del(path(state.id)))}>Enlever</button>
        </p>
      ))}
      {!chosen && <Problem>{error}</Problem>}
      <ul className="items">
        {items.map((item) => {
          const state = stateOf(item.id);
          return (
            <li className={`item-shell ${state ? `wrapped paper paper-${state === 'mine' ? list.paper : 'plain'}` : ''}`} key={item.id}>
              <div className="item">
                <ItemDetails item={item} from={`/shared/${token}`} />
                <div className="item-actions">
                  <strong role="status">{state === 'mine' ? "Tu l'offres" : state && 'Déjà réservé'}</strong>
                  {!state && <button type="button" className="primary" disabled={busy} onClick={() => (list.guest ? void reserve(item) : setChosen(item))} aria-label={`Je l'offre : ${item.title}`}>Je l'offre</button>}
                  {state === 'mine' && <button type="button" className="quiet" disabled={busy} onClick={() => void run(() => del(path(item.id)))} aria-label={`Annuler, ne plus offrir ${item.title}`}>Annuler</button>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {chosen && (
        <Dialog title={`Offrir « ${chosen.title} »`} onClose={() => setChosen(null)}>
          <form onSubmit={submit}>
            <Field label="Ton prénom" name="name" required maxLength={40} autoComplete="given-name"
              hint={`Les proches ${de(list.name)} sauront que c'est toi. ${list.managedBy ? `Chut devant ${list.name}.` : `${list.name} n'en saura rien.`}`} />
            <p className="hint">En réservant, tu acceptes les <a href="/conditions" target="_blank">conditions d'utilisation</a>. La <a href="/confidentialite" target="_blank">politique de confidentialité</a> explique ce qui est gardé.</p>
            <Problem>{error}</Problem>
            <div className="actions"><button className="primary" disabled={busy}>Je l'offre</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

/** Tout le monde doit pouvoir signaler un contenu, même sans compte. */
function Contact({ name }: { name: string }) {
  const { data: about } = useApi<About>('/about');
  if (!about?.contact) return null;
  const mail = `mailto:${about.contact.email}?subject=${encodeURIComponent('Signaler une liste Chut Cadeau')}&body=${encodeURIComponent(`Liste ${de(name)} : ${location.href}\n\nCe qui pose problème : `)}`;
  return <a href={mail} className="hint discreet">Signaler cette liste</a>;
}
