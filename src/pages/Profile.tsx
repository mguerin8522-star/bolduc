import { useState } from 'react';
import type { Account } from '../../shared/types.ts';
import { MIN_CODE } from '../../shared/types.ts';
import { del, forget, patch, post, refresh, useAction, useApi } from '../api.ts';
import type { Session } from '../App.tsx';
import { navigate } from '../router.tsx';
import {
  CodeField, ConfirmButton, Dialog, Field, PAPERS, Patch, Pending, Problem, ShareLink, notify, onFormSubmit, useTitle,
} from '../ui.tsx';

const MONTHS = Array.from({ length: 12 }, (_, month) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, month, 1)));
const twoDigits = (value: number) => String(value).padStart(2, '0');

export function Profile({ session: { me } }: { session: Session }) {
  useTitle('Mon profil');
  const { run, busy, error } = useAction();
  const [month, day] = me.birthday?.split('-') ?? ['', ''];

  const save = onFormSubmit(async (values) => {
    const birthday = values.month || values.day ? `${values.month}-${values.day}` : '';
    if (await run(() => patch('/me', { name: values.name, birthday, paper: Number(values.paper) }))) notify('Ton profil est à jour.');
  });

  return (
    <>
      <h1>Mon profil</h1>
      <form onSubmit={save}>
        <Field label="Prénom" name="name" required maxLength={40} defaultValue={me.name} autoComplete="off"
          hint="C'est aussi ce que tu tapes pour te connecter." />
        <fieldset>
          <legend>Anniversaire</legend>
          <div className="date">
            <select name="day" aria-label="Jour" defaultValue={day}>
              <option value="">Jour</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={twoDigits(i + 1)}>{i + 1}</option>)}
            </select>
            <select name="month" aria-label="Mois" defaultValue={month}>
              <option value="">Mois</option>
              {MONTHS.map((name, i) => <option key={name} value={twoDigits(i + 1)}>{name}</option>)}
            </select>
          </div>
        </fieldset>
        <fieldset>
          <legend>Ton papier cadeau</legend>
          <p className="hint">Il habille ta liste, et emballe les cadeaux que tu réserves.</p>
          <div className="papers">
            {PAPERS.map((name, paper) => (
              <label key={name} className={`paper paper-${paper}`} title={name}>
                <input type="radio" name="paper" value={paper} defaultChecked={paper === me.paper} aria-label={name} />
              </label>
            ))}
          </div>
        </fieldset>
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary" disabled={busy}>Enregistrer</button></div>
      </form>

      <ChangeCode name={me.name} />
      {me.isAdmin && <Accounts myId={me.id} />}

      <section>
        <button type="button" className="plain" onClick={async () => { await post('/logout'); await forget(); navigate('/'); }}>Se déconnecter</button>
      </section>
    </>
  );
}

function ChangeCode({ name }: { name: string }) {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values, form) => {
    if (await run(() => post('/me/code', values))) {
      form.reset();
      notify('Ton code est changé. Tes autres appareils sont déconnectés.');
    }
  });
  return (
    <section>
      <h2>Changer mon code</h2>
      <form onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
        <CodeField label="Code actuel" name="current" autoComplete="current-password" />
        <CodeField label="Nouveau code" name="next" autoComplete="new-password" hint={`${MIN_CODE} caractères minimum.`} />
        <Problem>{error}</Problem>
        <div className="actions"><button className="plain" disabled={busy}>Changer mon code</button></div>
      </form>
    </section>
  );
}

/** Visible seulement par la personne qui administre l'application. */
function Accounts({ myId }: { myId: string }) {
  const { data: accounts, error } = useApi<Account[]>('/accounts/all');
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);

  async function reset(account: Account) {
    try {
      const { token } = await post<{ token: string }>(`/accounts/${account.id}/reset`);
      setLink({ name: account.name, url: `${location.origin}/code/${token}` });
    } catch (failure) {
      notify((failure as Error).message);
    }
  }

  return (
    <section>
      <h2>Comptes</h2>
      <p>Tu administres l'application. Si quelqu'un oublie son code, envoie-lui un lien pour en choisir un nouveau.</p>
      {!accounts && <Pending error={error} />}
      <ul className="members">
        {accounts?.map((account) => (
          <li className="row" key={account.id}>
            <Patch paper={account.paper} name={account.name} />
            <span className="row-text">
              <strong>{account.name}</strong>
              <small>{account.groups.join(', ') || 'Aucun groupe'}</small>
            </span>
            {account.id !== myId && (
              <span className="row-actions">
                <button type="button" className="quiet" onClick={() => reset(account)} aria-label={`Nouveau code pour ${account.name}`}>Nouveau code</button>
                <ConfirmButton label="Supprimer" title={`Supprimer le compte ${account.name} ?`} confirm="Supprimer le compte"
                  action={async () => { await del(`/accounts/${account.id}`); await refresh(); }}>
                  Sa liste et ses réservations seront effacées pour de bon.
                </ConfirmButton>
              </span>
            )}
          </li>
        ))}
      </ul>
      {link && (
        <Dialog title={`Nouveau code pour ${link.name}`} onClose={() => setLink(null)}>
          <p>Envoie ce lien à {link.name}, et à personne d'autre. Il marche une seule fois, pendant 7 jours.</p>
          <ShareLink url={link.url} message={`${link.name}, choisis ton nouveau code Bolduc ici.`} />
        </Dialog>
      )}
    </section>
  );
}
