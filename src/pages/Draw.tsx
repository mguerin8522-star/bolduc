import { useState } from 'react';
import type { Draw, Group, Member } from '../../shared/types.ts';
import { type Session, del, post, refresh, useAction } from '../api.ts';
import { formatPrice, people as names } from '../format.ts';
import { Link } from '../router.tsx';
import { ConfirmButton, Dialog, Field, Icon, Patch, Problem, notify, onFormSubmit } from '../ui.tsx';

/** À qui j'offre un cadeau, pour moi ou au nom d'un enfant dont je m'occupe. */
export const DrawResults = ({ draw }: { draw: Draw }) => draw.mine.map(({ for: child, to, changed }) => (
  <Link to={`/listes/${to.id}`} className="row" key={child ?? ''}>
    <Patch paper={to.paper} name={to.name} />
    <span className="row-text">
      <small>{child ? `${child} offre un cadeau à` : 'Tu offres un cadeau à'}</small>
      <strong>{to.name}</strong>
      {draw.budgetCents !== null && <small>Environ {formatPrice(draw.budgetCents)}</small>}
      {changed && <small className="soon">Nouveau : la personne tirée au départ a quitté le groupe</small>}
    </span>
  </Link>
));

export function DrawSection({ group, isOwner }: { group: Group; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const { draw } = group;
  if (!draw && !isOwner) return null;
  const nameOf = new Map(group.members.map((member) => [member.id, member.name]));
  return (
    <section>
      <h2>{draw ? `Tirage au sort «\u00a0${draw.name}\u00a0»` : 'Tirage au sort'}</h2>
      {!draw && <p>Chacun tire une personne du groupe et lui offre un cadeau. Personne ne sait qui a tiré qui, même pas toi.</p>}
      {draw && (
        <>
          {draw.broken && <p className="notice">Quelqu'un a quitté le groupe et le tirage ne tombe plus juste. {isOwner ? 'Refais-le.' : 'La personne qui gère le groupe doit le refaire.'}</p>}
          {draw.mine.length ? <div className="card-rows"><DrawResults draw={draw} /></div> : <p>Tu n'y participes pas.</p>}
          <p className="hint">Participants : {names(draw.people.flatMap((id) => nameOf.get(id) ?? []), 0)}. Chacun ne voit que son propre résultat.</p>
        </>
      )}
      {isOwner && (group.members.length < 3 && !draw ? <p className="hint">Il faut être au moins 3 dans le groupe.</p> : (
        <div className="actions">
          <button type="button" className="plain" onClick={() => setOpen(true)}>{draw ? 'Refaire le tirage' : 'Préparer un tirage'}</button>
          {draw && (
            <ConfirmButton label="Terminer" title="Terminer ce tirage ?" confirm="Terminer"
              action={async () => { await del(`/groups/${group.id}/draw`); await refresh(); }}>
              Les résultats s'effacent pour tout le monde. Les listes et les réservations ne changent pas.
            </ConfirmButton>
          )}
        </div>
      ))}
      {open && <DrawForm group={group} onClose={() => setOpen(false)} />}
    </section>
  );
}

function DrawForm({ group, onClose }: { group: Group; onClose: () => void }) {
  const { run, busy, error } = useAction();
  const [chosen, setChosen] = useState(group.draw?.people.length ? group.draw.people : group.members.map((member) => member.id));
  const [apart, setApart] = useState<[string, string][]>([]);
  const inside = group.members.filter((member) => chosen.includes(member.id));
  const submit = onFormSubmit(async ({ name, budget }) => {
    const pairs = apart.filter(([a, b]) => a !== b && chosen.includes(a) && chosen.includes(b));
    if (!(await run(() => post(`/groups/${group.id}/draw`, { name, budget, people: inside.map((member) => member.id), apart: pairs })))) return;
    onClose();
    notify('Le tirage est fait. Chacun peut découvrir son résultat.');
  });
  const change = (index: number, side: 0 | 1, id: string) =>
    setApart(apart.map((pair, i) => (i === index ? (side ? [pair[0], id] : [id, pair[1]]) : pair)));
  const choice = (index: number, side: 0 | 1, label: string) => (
    <select aria-label={label} value={apart[index][side]} onChange={(event) => change(index, side, event.target.value)}>
      {inside.map((member: Member) => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select>
  );
  return (
    <Dialog title={group.draw ? 'Refaire le tirage' : 'Préparer un tirage'} onClose={onClose}>
      {group.draw && <p className="notice">Le tirage actuel sera remplacé : chacun aura peut-être une autre personne.</p>}
      <form onSubmit={submit}>
        <div className="columns wide-first">
          <Field label="Nom" name="name" required maxLength={40} defaultValue={group.draw?.name ?? 'Noël'} autoComplete="off" />
          <Field label="Budget" name="budget" inputMode="decimal" autoComplete="off" placeholder="20 €"
            defaultValue={group.draw?.budgetCents == null ? '' : String(group.draw.budgetCents / 100).replace('.', ',')} />
        </div>
        <fieldset>
          <legend>Qui participe ?</legend>
          <div className="choices">
            {group.members.map((member) => (
              <label className="check" key={member.id}>
                <input type="checkbox" checked={chosen.includes(member.id)}
                  onChange={(event) => setChosen(event.target.checked ? [...chosen, member.id] : chosen.filter((id) => id !== member.id))} />
                {member.name}
              </label>
            ))}
          </div>
          {inside.some((member) => member.managedBy) && <p className="hint">Pour un enfant, c'est la personne qui tient sa liste qui voit le résultat.</p>}
        </fieldset>
        <fieldset>
          <legend>Exclusions</legend>
          <p className="hint">Par exemple un couple, qui s'offre déjà un cadeau de son côté.</p>
          {apart.map((_, index) => (
            <div className="apart" key={index}>
              {choice(index, 0, `Exclusion ${index + 1}, première personne`)}
              <span>et</span>
              {choice(index, 1, `Exclusion ${index + 1}, seconde personne`)}
              <button type="button" className="quiet square" aria-label={`Enlever l'exclusion ${index + 1}`} onClick={() => setApart(apart.filter((__, i) => i !== index))}><Icon name="close" /></button>
            </div>
          ))}
          {inside.length > 2 && <button type="button" className="quiet" onClick={() => setApart([...apart, [inside[0].id, inside[1].id]])}><Icon name="plus" />Ajouter une exclusion</button>}
        </fieldset>
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary" disabled={busy || inside.length < 3}>Tirer au sort</button></div>
      </form>
    </Dialog>
  );
}

/** Sur « À offrir » : tous les tirages en cours. */
export const Draws = ({ session }: { session: Session }) => session.groups.filter((group) => group.draw?.mine.length).map((group) => (
  <section className="group" key={group.id}>
    <div className="group-head"><h2>{group.draw!.name}</h2><Link to={`/groupes/${group.id}`}>{group.name}</Link></div>
    <DrawResults draw={group.draw!} />
  </section>
));
