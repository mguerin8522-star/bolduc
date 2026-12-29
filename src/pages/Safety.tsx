import { useState } from 'react';
import { type Blocked, type PersonList, REPORT_REASONS, type Report } from '../../shared/types.ts';
import { del, post, refresh, useAction, useApi } from '../api.ts';
import { de, formatDay, siteName } from '../format.ts';
import { navigate } from '../router.tsx';
import { ConfirmButton, Dialog, Patch, Pending, Problem, notify, onFormSubmit } from '../ui.tsx';

/** En bas de la liste de chaque personne. */
export function ReportOrBlock({ person }: { person: PersonList }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="quiet discreet" onClick={() => setOpen(true)}>
        {person.managedBy ? `Signaler cette liste, ou bloquer ${person.managedBy.name}` : `Signaler ou bloquer ${person.name}`}
      </button>
      {open && <SafetyDialog person={person} onClose={() => setOpen(false)} />}
    </>
  );
}

function SafetyDialog({ person: { id, name: listName, managedBy, items, isAdmin }, onClose }: { person: PersonList; onClose: () => void }) {
  // Pour un enfant, il s'agit de la personne qui s'occupe de sa liste.
  const name = managedBy?.name ?? listName;
  const report = useAction();
  const block = useAction();

  const send = onFormSubmit(async (values) => {
    if (!(await report.run(() => post('/reports', { ...values, personId: id })))) return;
    onClose();
    notify('Signalement envoyé. Merci, il sera examiné.');
  });
  async function cut() {
    // La page change avant de tout recharger : cette liste n'est plus visible.
    if (!(await block.run(async () => { await post(`/people/${id}/block`); navigate('/listes'); }))) return;
    notify(`${name} et toi ne vous voyez plus sur Chut Cadeau.`);
  }

  return (
    <Dialog title={`Signaler ou bloquer ${name}`} onClose={onClose}>
      <form onSubmit={send}>
        <h3>Signaler</h3>
        {isAdmin
          ? <p className="notice">{name} administre Chut Cadeau et recevra ce signalement. Si le problème vient de là, mieux vaut bloquer, ou en parler à un proche.</p>
          : <p className="hint">La personne qui administre Chut Cadeau verra ton prénom et ce que tu signales. {name} n'en saura rien.</p>}
        <fieldset>
          <legend>Quel est le problème ?</legend>
          {Object.entries(REPORT_REASONS).map(([value, label]) => (
            <label className="check" key={value}><input type="radio" name="reason" value={value} required />{label}</label>
          ))}
        </fieldset>
        {!!items.length && (
          <div className="field">
            <label htmlFor="signaler-idee">À propos de</label>
            <select id="signaler-idee" name="itemId">
              <option value="">{managedBy ? `La liste ${de(listName)} en général` : `${name} ou sa liste en général`}</option>
              {items.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="signaler-details">Précisions</label>
          <textarea id="signaler-details" name="details" rows={3} maxLength={1000} placeholder="Facultatif" />
        </div>
        <Problem>{report.error}</Problem>
        <div className="actions"><button className="primary" disabled={report.busy}>Envoyer le signalement</button></div>
      </form>
      <section>
        <h3>Bloquer</h3>
        <p className="hint">Vos listes deviennent invisibles l'une pour l'autre{managedBy && ` (celle ${de(listName)} aussi)`}, et les réservations entre vous sont annulées. {name} ne reçoit aucun message. Tu peux revenir en arrière dans ton profil.</p>
        <Problem>{block.error}</Problem>
        <div className="actions"><button type="button" className="plain danger" disabled={block.busy} onClick={() => void cut()}>Bloquer {name}</button></div>
      </section>
    </Dialog>
  );
}

/** Dans le profil, seulement quand il y a quelqu'un à débloquer. */
export function BlockedPeople() {
  const { data: blocked } = useApi<Blocked[]>('/blocks');
  const { run, busy, error } = useAction();
  if (!blocked?.length) return null;
  return (
    <section>
      <h2>Personnes bloquées</h2>
      <ul className="members">
        {blocked.map((person) => (
          <li className="row" key={person.id}>
            <Patch paper={person.paper} name={person.name} />
            <span className="row-text"><strong>{person.name}</strong></span>
            <button type="button" className="quiet" disabled={busy} onClick={() => void run(() => del(`/people/${person.id}/block`))} aria-label={`Débloquer ${person.name}`}>Débloquer</button>
          </li>
        ))}
      </ul>
      <Problem>{error}</Problem>
    </section>
  );
}

/** Visible seulement par la personne qui administre l'application. */
export function Reports() {
  const { data: reports, error: failure } = useApi<Report[]>('/accounts/reports');
  const { run, busy, error } = useAction();
  return (
    <section>
      <h2>Signalements</h2>
      {!reports && <Pending error={failure} />}
      {reports?.length === 0 && <p>Rien à traiter. Tu seras prévenu par e-mail au prochain signalement.</p>}
      <ul className="items">
        {reports?.map(({ id, from, person, reason, details, at, item }) => (
          <li className="item report" key={id}>
            <h3>{REPORT_REASONS[reason]}</h3>
            <p>{from ?? 'Un compte supprimé depuis'} a signalé <strong>{person.name}</strong>{person.manager && ` (liste tenue par ${person.manager})`} {formatDay(at)}.</p>
            {details && <p>« {details} »</p>}
            {item?.photo && <img className="photo-large" src={`/api/accounts/reports/${id}/photo`} alt="Photo de l'idée signalée" loading="lazy" />}
            {item && (
              <p className="notice">
                Idée concernée : « {item.title} »{item.note && `, ${item.note}`}{item.url && <>, lien vers {siteName(item.url)}</>}.
                {!item.present && ' Elle n\'est plus dans la liste.'}
              </p>
            )}
            <div className="item-actions">
              <button type="button" className="plain" disabled={busy} onClick={() => void run(() => post(`/accounts/reports/${id}/close`))}>Marquer comme traité</button>
              {item?.present && (
                <ConfirmButton label="Retirer l'idée" title="Retirer cette idée ?" confirm="Retirer l'idée"
                  action={async () => { await post(`/accounts/reports/${id}/remove-item`); await refresh(); }}>
                  Elle disparaîtra pour de bon de la liste {de(person.name)}. Un e-mail expliquera pourquoi, et comment contester.
                </ConfirmButton>
              )}
              <ConfirmButton label="Supprimer le compte" title={`Supprimer le compte ${de(person.manager ?? person.name)} ?`} confirm="Supprimer le compte"
                action={async () => { await post(`/accounts/reports/${id}/remove-account`); await refresh(); }}>
                {person.manager ? `${person.manager} tient la liste ${de(person.name)} : tout son compte sera effacé, avec toutes ses listes.` : 'Sa liste et ses réservations seront effacées pour de bon.'} Un e-mail expliquera pourquoi, et comment contester.
              </ConfirmButton>
            </div>
          </li>
        ))}
      </ul>
      <Problem>{error}</Problem>
    </section>
  );
}
