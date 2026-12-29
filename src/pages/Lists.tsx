import { useState } from 'react';
import type { Member } from '../../shared/types.ts';
import { type Session, post, useAction } from '../api.ts';
import { birthdaySoon, birthdayText, plural } from '../format.ts';
import { Link, navigate } from '../router.tsx';
import { Dialog, Field, Icon, Patch, Problem, notify, onFormSubmit } from '../ui.tsx';
import { Children } from './Children.tsx';

/** Les proches, groupe par groupe. `compact` : dans la colonne de gauche, sur ordinateur. */
export function Lists({ session, compact }: { session: Session; compact?: boolean }) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      {session.groups.map((group) => {
        // Les listes dont je m'occupe ont leur propre place, plus bas.
        const others = group.members.filter((member) => member.id !== session.me.id && member.managedBy?.id !== session.me.id);
        return (
          <section className="group" key={group.id}>
            <div className="group-head">
              <h2>{group.name}</h2>
              <Link to={`/groupes/${group.id}`} aria-label={`Gérer le groupe ${group.name}`}>Gérer</Link>
            </div>
            {others.filter((member) => !member.apart).map((member) => <MemberRow key={member.id} member={member} compact={compact} answered={session.answers.includes(member.id)} />)}
            {!others.length && (
              <p className="hint">
                Il n'y a que toi ici. {group.inviteToken && <Link to={`/groupes/${group.id}`}>Inviter des proches</Link>}
              </p>
            )}
          </section>
        );
      })}
      {!!session.followed.length && (
        <section className="group">
          <div className="group-head"><h2>Reçues par un lien</h2></div>
          {session.followed.map(({ managedBy, ...person }) => (
            <Link to={`/listes/${person.id}`} className="row" key={person.id}>
              <Patch paper={person.paper} name={person.name} />
              <span className="row-text">
                <strong>{person.name}</strong>
                <small>{ideas(person)}</small>
                {session.answers.includes(person.id) && <small className="soon">Nouvelles idées depuis ta demande</small>}
                {managedBy && <small>Liste tenue par {managedBy}</small>}
              </span>
            </Link>
          ))}
        </section>
      )}
      {!session.groups.length && <p className="hint">Tu n'es dans aucun groupe. Crée le tien, ou ouvre un lien d'invitation.</p>}
      <button type="button" className="quiet" onClick={() => setCreating(true)}><Icon name="plus" />Nouveau groupe</button>
      <Children session={session} />
      {creating && <NewGroup onClose={() => setCreating(false)} />}
    </>
  );
}

/** « 4 idées, 2 libres » */
const ideas = (list: { ideas: number; free?: number; asked?: true }) => (list.ideas === 0 ? (list.asked ? 'Idées demandées' : "Pas encore d'idée")
  : list.free === 0 ? `${plural(list.ideas, 'idée')}, tout est réservé`
  : list.free === list.ideas ? plural(list.ideas, 'idée')
  : `${plural(list.ideas, 'idée')}, ${plural(list.free!, 'libre')}`);

function MemberRow({ member, answered, compact }: { member: Member; answered: boolean; compact?: boolean }) {
  const soon = birthdaySoon(member.birthday);
  const row = (
    <Link to={`/listes/${member.id}`} className="row">
      <Patch paper={member.paper} name={member.name} />
      <span className="row-text">
        <strong>{member.name}</strong>
        <small>{ideas(member)}</small>
        {answered && <small className="soon">Nouvelles idées depuis ta demande</small>}
        {member.managedBy && <small>Liste tenue par {member.managedBy.name}</small>}
        {member.birthday && <small className={soon ? 'soon' : undefined}>Anniversaire {compact && soon ? soon : birthdayText(member.birthday)}</small>}
      </span>
    </Link>
  );
  return compact || member.ideas || member.asked ? row : <div className="row-with-action">{row}<AskButton member={member} /></div>;
}

/** Pour une liste vide : demander sans avoir à l'ouvrir. */
function AskButton({ member }: { member: Member }) {
  const { busy, run } = useAction();
  const to = member.managedBy?.name ?? member.name;
  const ask = () => run(async () => {
    try {
      const { notified } = await post<{ notified: boolean }>(`/people/${member.id}/ask`);
      notify(notified ? `C'est demandé : une notification vient de partir vers ${to}.` : `C'est demandé : ${to} le verra en ouvrant Chut Cadeau.`);
    } catch (failure) {
      notify((failure as Error).message);
    }
  });
  return (
    <button type="button" className="quiet ask-button" disabled={busy} onClick={() => void ask()}
      aria-label={`Demander des idées à ${to}${member.managedBy ? ` pour ${member.name}` : ''}`}>Demander</button>
  );
}

function NewGroup({ onClose }: { onClose: () => void }) {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async ({ name }) => {
    let id = '';
    if (await run(async () => { id = (await post<{ id: string }>('/groups', { name })).id; })) {
      onClose();
      navigate(`/groupes/${id}`);
    }
  });
  return (
    <Dialog title="Nouveau groupe" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Nom du groupe" name="name" required maxLength={40} placeholder="Belle-famille" autoComplete="off"
          hint="Les membres verront ta liste, sauf les idées que tu as réservées à d'autres groupes." />
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary" disabled={busy}>Créer le groupe</button></div>
      </form>
    </Dialog>
  );
}
