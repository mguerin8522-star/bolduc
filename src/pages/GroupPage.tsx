import type { Member } from '../../shared/types.ts';
import { type Session, del, patch, post, refresh, useAction } from '../api.ts';
import { de, people } from '../format.ts';
import { Link, navigate } from '../router.tsx';
import { ConfirmButton, Field, Icon, Patch, Problem, ShareLink, notify, onFormSubmit, useTitle } from '../ui.tsx';
import { DrawSection } from './Draw.tsx';

export function GroupPage({ session, id }: { session: Session; id: string }) {
  const group = session.groups.find((candidate) => candidate.id === id);
  useTitle(group?.name ?? 'Groupe');
  const { run, busy, error } = useAction();
  if (!group) return <><h1>Groupe introuvable</h1><p>Tu n'en fais plus partie, ou il n'existe plus. <Link to="/listes">Voir les listes</Link></p></>;

  const { me } = session;
  const isOwner = group.ownerId === me.id;
  // La personne qui gère le groupe en premier, puis celles qu'elle a autorisées.
  const inviters = group.members.filter((member) => member.canInvite)
    .sort((a, b) => Number(b.id === group.ownerId) - Number(a.id === group.ownerId)).map((member) => member.name);
  const rename = onFormSubmit(async ({ name }) => {
    if (await run(() => patch(`/groups/${id}`, { name }))) notify('Le groupe est renommé.');
  });

  return (
    <>
      <Link to="/listes" className="back mobile-only"><Icon name="back" />Les listes</Link>
      <h1>{group.name}</h1>

      <section>
        <h2>Inviter</h2>
        {group.inviteToken ? (
          <>
            <p>Envoie ce lien à tes proches. Toute personne qui l'a peut rejoindre le groupe et voir les listes.</p>
            <ShareLink url={`${location.origin}/invitation/${group.inviteToken}`} message={`Rejoins « ${group.name} » sur Chut Cadeau, nos listes de cadeaux.`} />
            {isOwner && (
              <ConfirmButton label="Changer le lien" title="Changer le lien d'invitation ?" confirm="Changer le lien"
                action={async () => { await post(`/groups/${id}/invite`); await refresh(); }}>
                L'ancien lien ne marchera plus. Les personnes déjà dans le groupe y restent, et celles que tu autorises à inviter verront le nouveau.
              </ConfirmButton>
            )}
          </>
        ) : <p>Pour faire venir quelqu'un, demande le lien d'invitation à {people(inviters, 0, 'ou')}.</p>}
      </section>

      <section>
        <h2>Membres</h2>
        {isOwner && group.members.some((member) => !member.managedBy && member.id !== me.id) && (
          <p className="hint">Coche « Peut inviter » pour qu'un membre puisse envoyer le lien du groupe à d'autres personnes.</p>
        )}
        <ul className="members">
          {group.members.map((member) => (
            <li className="row" key={member.id}>
              <Patch paper={member.paper} name={member.name} />
              <span className="row-text">
                <strong>{member.id === me.id ? `${member.name} (toi)` : member.name}</strong>
                {member.managedBy ? <small>Liste tenue par {member.managedBy.id === me.id ? 'toi' : member.managedBy.name}</small>
                  : member.id === group.ownerId ? <small>Gère le groupe</small> : member.canInvite && !isOwner && <small>Peut inviter</small>}
              </span>
              {isOwner && member.id !== me.id && (
                <span className="row-actions">
                  {!member.managedBy && <InviteSwitch groupId={id} member={member} />}
                  <ConfirmButton label="Retirer" title={`Retirer ${member.name} ?`} confirm={`Retirer ${member.name}`}
                    action={async () => { await del(`/groups/${id}/members/${member.id}`); await refresh(); }}>
                    {member.managedBy
                      ? `Ce groupe ne verra plus la liste ${de(member.name)}, et les réservations qu'il y a faites seront annulées.`
                      : `${member.name} ne verra plus les listes de ce groupe. Ses réservations dans ce groupe seront annulées.`}
                    {group.members.some((other) => other.managedBy?.id === member.id) && ` Les listes tenues par ${member.name} partent aussi.`}
                    {member.canInvite && ' Pense aussi à changer le lien du groupe, au cas où il aurait été copié.'}
                  </ConfirmButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <DrawSection group={group} isOwner={isOwner} />

      {isOwner && (
        <section>
          <h2>Nom du groupe</h2>
          <form className="inline" onSubmit={rename}>
            <Field label="Nom" name="name" required maxLength={40} defaultValue={group.name} key={group.name} autoComplete="off" />
            <button className="plain" disabled={busy}>Renommer</button>
          </form>
          <Problem>{error}</Problem>
        </section>
      )}

      <section>
        <ConfirmButton label="Quitter le groupe" title={`Quitter « ${group.name} » ?`} confirm="Quitter le groupe"
          action={async () => { await del(`/groups/${id}/members/${me.id}`); navigate('/listes'); await refresh(); }}>
          {!group.members.some((member) => !member.managedBy && member.id !== me.id)
            ? "Tu es la seule personne avec un compte ici : le groupe sera supprimé. Ta liste est conservée."
            : 'Tu ne verras plus ses listes et tes réservations dans ce groupe seront annulées. Ta liste est conservée.'}
        </ConfirmButton>
      </section>
    </>
  );
}

function InviteSwitch({ groupId, member }: { groupId: string; member: Member }) {
  const { run, busy, error } = useAction();
  const change = async (canInvite: boolean) => {
    if (!(await run(() => patch(`/groups/${groupId}/members/${member.id}`, { canInvite })))) return;
    notify(canInvite
      ? `${member.name} peut maintenant envoyer le lien du groupe.`
      : `${member.name} ne voit plus le lien. S'il a déjà été copié, change-le.`);
  };
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={member.canInvite} disabled={busy} onChange={(event) => void change(event.target.checked)}
          aria-label={`${member.name} peut inviter`} />
        Peut inviter
      </label>
      <Problem>{error}</Problem>
    </>
  );
}
