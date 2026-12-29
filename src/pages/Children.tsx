import { useState } from 'react';
import type { Child, MyItem, PersonList } from '../../shared/types.ts';
import { type Session, del, patch, post, refresh, useAction, useApi } from '../api.ts';
import { BirthdayField, PaperField, birthdayFrom } from '../fields.tsx';
import { birthdaySoon, birthdayText, de, people, plural } from '../format.ts';
import { Link, navigate } from '../router.tsx';
import { useSorted } from '../sort.tsx';
import { ConfirmButton, Dialog, Field, Icon, Patch, Pending, Problem, notify, onFormSubmit } from '../ui.tsx';
import { EMPTY, ItemForm, type Opened, openItem } from './ItemForm.tsx';
import { Asked, Audience, OwnActions, Received } from './ownItems.tsx';
import { ShareList } from './ShareList.tsx';
import { Wish } from './Wish.tsx';

/** Les listes dont je m'occupe, avec les listes de mes groupes. */
export function Children({ session: { children, groups } }: { session: Session }) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      {!!children.length && (
        <section className="group">
          <div className="group-head"><h2>Listes dont je m'occupe</h2></div>
          {children.map((child) => (
            <Link to={`/listes/${child.id}`} className="row" key={child.id}>
              <Patch paper={child.paper} name={child.name} />
              <span className="row-text">
                <strong>{child.name}</strong>
                <small>{child.ideas ? plural(child.ideas, 'idée') : "Pas encore d'idée"}, {child.groups.length
                  ? `visible dans ${people(groups.filter((group) => child.groups.includes(group.id)).map((group) => group.name), 0)}` : 'visible par toi seul'}</small>
                {child.birthday && <small className={birthdaySoon(child.birthday) ? 'soon' : undefined}>Anniversaire {birthdayText(child.birthday)}</small>}
                {!!child.asks.length && <small className="soon">{people(child.asks, 0)} {child.asks.length > 1 ? 'attendent' : 'attend'} des idées</small>}
              </span>
            </Link>
          ))}
        </section>
      )}
      <button type="button" className="quiet" onClick={() => setCreating(true)}><Icon name="plus" />Liste pour un enfant</button>
      {creating && <ChildForm groups={groups} onClose={() => setCreating(false)} />}
    </>
  );
}

function ChildForm({ child, groups, onClose }: { child?: Child; groups: Session['groups']; onClose: () => void }) {
  const { run, busy, error } = useAction();
  const [chosen, setChosen] = useState(child?.groups ?? groups.map((group) => group.id));
  const submit = onFormSubmit(async (values) => {
    const body = { name: values.name, birthday: birthdayFrom(values), groups: chosen, paper: Number(values.paper) };
    let id = child?.id;
    if (!(await run(async () => {
      if (child) await patch(`/children/${child.id}`, body);
      else id = (await post<{ id: string }>('/children', body)).id;
    }))) return;
    onClose();
    if (!child) navigate(`/listes/${id}`);
  });
  return (
    <Dialog title={child ? `Liste ${de(child.name)}` : 'Liste pour un enfant'} onClose={onClose}>
      {!child && <p>Pour un enfant, ou un proche qui n'utilise pas Chut Cadeau. Pas de compte à créer : c'est toi qui la remplis.</p>}
      <form onSubmit={submit}>
        <Field label="Prénom" name="name" required maxLength={40} defaultValue={child?.name} autoComplete="off" />
        <BirthdayField value={child?.birthday ?? null} />
        {!!groups.length && (
          <fieldset>
            <legend>Qui peut voir cette liste ?</legend>
            <div className="choices">
              {groups.map((group) => (
                <label className="check" key={group.id}>
                  <input type="checkbox" checked={chosen.includes(group.id)}
                    onChange={(event) => setChosen(event.target.checked ? [...chosen, group.id] : chosen.filter((id) => id !== group.id))} />
                  {group.name}
                </label>
              ))}
            </div>
            <p className="hint">Les membres de ces groupes pourront y réserver des cadeaux.</p>
          </fieldset>
        )}
        {child && <PaperField legend="Papier cadeau" hint="Il habille cette liste." value={child.paper} />}
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary" disabled={busy}>{child ? 'Enregistrer' : 'Créer la liste'}</button></div>
      </form>
    </Dialog>
  );
}

/** La liste d'un enfant, vue par la personne qui s'en occupe : elle la remplit, et voit qui offre quoi. */
export function ManagedList({ session, person }: { session: Session; person: PersonList }) {
  const child = session.children.find((candidate) => candidate.id === person.id);
  const { data: own, error } = useApi<MyItem[]>(`/children/${person.id}/items`);
  const { sorted, select } = useSorted(person.items);
  const [draft, setDraft] = useState<Opened | null>(null);
  const [settings, setSettings] = useState(false);
  if (!child) return <Pending />;
  const groups = session.groups.filter((group) => child.groups.includes(group.id));

  return (
    <>
      {!!child.asks.length && <Asked names={child.asks} child={child} />}
      <div className="actions">
        <button type="button" className="primary" onClick={() => setDraft({ ...EMPTY, pour: child.id })}><Icon name="plus" />Ajouter une idée</button>
        <button type="button" className="plain" onClick={() => setSettings(true)}>Réglages de la liste</button>
      </div>
      {!groups.length && !child.shareToken && <p className="notice">Personne d'autre ne voit cette liste. Choisis un groupe dans ses réglages.</p>}
      {!person.items.length && <p className="empty">Note ici ce qui ferait plaisir à {child.name}.</p>}
      {!!person.items.length && <p className="hint">Tu vois qui offre quoi, pour éviter les doublons. À toi de garder le secret devant {child.name}.</p>}
      {select}
      {!own && <Pending error={error} />}
      <ul className="items">
        {sorted.map((item) => {
          const mine = own?.find((other) => other.id === item.id);
          return (
            <Wish key={item.id} item={item} personId={child.id} me={session.me} mine about={mine && <Audience item={mine} groups={groups} />}>
              {mine && <OwnActions item={mine} child={child.id} onEdit={() => setDraft(openItem(mine, child.id))} />}
            </Wish>
          );
        })}
      </ul>
      {!!person.items.length && <ShareList token={child.shareToken} me={session.me} child={child} />}
      <Received items={own?.filter((item) => item.received) ?? []} />
      <ConfirmButton label="Supprimer cette liste" title={`Supprimer la liste ${de(child.name)} ?`} confirm="Supprimer la liste"
        action={async () => { await del(`/children/${child.id}`); navigate('/listes'); await refresh(); notify(`La liste ${de(child.name)} est supprimée.`); }}>
        Ses idées et les réservations qui vont avec seront effacées pour de bon.
      </ConfirmButton>
      {draft && <ItemForm draft={draft} forName={child.name} groups={groups} onClose={() => setDraft(null)} />}
      {settings && <ChildForm child={child} groups={session.groups} onClose={() => setSettings(false)} />}
    </>
  );
}
