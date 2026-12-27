import { useState } from 'react';
import { MIN_CODE } from '../../shared/types.ts';
import { type Session, forget, patch, post, useAction, useApi } from '../api.ts';
import { BirthdayField, PaperField, birthdayFrom } from '../fields.tsx';
import { plural } from '../format.ts';
import { InstallSection } from '../install.tsx';
import { LegalLinks } from './Legal.tsx';
import { BlockedPeople, Reports } from './Safety.tsx';
import { NotificationsSection, forgetDevice, syncDevice } from '../notifications.tsx';
import { Link, navigate } from '../router.tsx';
import {
  CodeField, Field, Problem, notify, onFormSubmit, useTitle,
} from '../ui.tsx';

export function Profile({ session: { me } }: { session: Session }) {
  useTitle('Mon profil');
  const { run, busy, error } = useAction();

  const save = onFormSubmit(async (values) => {
    if (await run(() => patch('/me', { name: values.name, birthday: birthdayFrom(values), paper: Number(values.paper) }))) notify('Ton profil est à jour.');
  });

  return (
    <>
      <h1>Mon profil</h1>
      <form onSubmit={save}>
        <Field label="Prénom" name="name" required maxLength={40} defaultValue={me.name} autoComplete="off"
          hint="Celui que tes proches reconnaîtront." />
        <BirthdayField value={me.birthday} />
        <PaperField legend="Ton papier cadeau" hint="Il habille ta liste, et emballe les cadeaux que tu réserves." value={me.paper} />
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary" disabled={busy}>Enregistrer</button></div>
      </form>

      <InstallSection />
      <NotificationsSection me={me} />
      <ChangeEmail email={me.email} />
      <ChangeCode email={me.email} />
      <BlockedPeople />
      {me.isAdmin && <Reports />}
      {me.isAdmin && <Totals />}

      <section>
        <button type="button" className="plain" onClick={() => void post('/logout').then(async () => { await forgetDevice(); await forget(); navigate('/'); }, (failure: Error) => notify(failure.message))}>Se déconnecter</button>
        <Link to="/decouvrir" className="discover-link">Comment marche Chut Cadeau ?</Link>
        <LegalLinks />
      </section>
    </>
  );
}

function ChangeCode({ email }: { email: string }) {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values, form) => {
    if (await run(() => post('/me/code', values))) {
      form.reset();
      // Changer de mot de passe oublie tous les appareils : celui-ci se réinscrit.
      void syncDevice();
      notify('Ton mot de passe est changé. Tes autres appareils sont déconnectés.');
    }
  });
  return (
    <section>
      <h2>Mot de passe</h2>
      <details className="archive">
      <summary>Changer de mot de passe</summary>
      <form onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <CodeField label="Mot de passe actuel" name="current" autoComplete="current-password" />
        <CodeField label="Nouveau mot de passe" name="next" autoComplete="new-password" hint={`${MIN_CODE} caractères minimum.`} />
        <Problem>{error}</Problem>
        <div className="actions"><button className="plain" disabled={busy}>Changer de mot de passe</button></div>
      </form>
      </details>
    </section>
  );
}

function ChangeEmail({ email }: { email: string }) {
  const { run, busy, error } = useAction();
  const [waiting, setWaiting] = useState<{ id: string; email: string } | null>(null);
  const ask = onFormSubmit(async (values) => {
    await run(async () => setWaiting({ id: (await post<{ id: string }>('/me/email', values)).id, email: values.email }));
  });
  const confirm = onFormSubmit(async ({ pin }) => {
    if (!(await run(() => post('/me/email/confirm', { id: waiting!.id, pin })))) return;
    setWaiting(null);
    notify('Ton adresse est changée.');
  });
  return (
    <section>
      <h2>Adresse e-mail</h2>
      <p>Tu te connectes avec <strong>{email}</strong>. Tes proches ne la voient pas.</p>
      {waiting ? (
        <form onSubmit={confirm} key="code">
          <Field label={`Code envoyé à ${waiting.email}`} name="pin" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} title="6 chiffres" placeholder="123 456" className="pin" />
          <Problem>{error}</Problem>
          <div className="actions">
            <button className="primary" disabled={busy}>Confirmer</button>
            <button type="button" className="plain" onClick={() => setWaiting(null)}>Annuler</button>
          </div>
        </form>
      ) : (
        <details className="archive">
          <summary>Changer d'adresse</summary>
          <form onSubmit={ask}>
            <Field label="Nouvelle adresse" name="email" type="email" required maxLength={254} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <CodeField label="Ton mot de passe" autoComplete="current-password" />
            <Problem>{error}</Problem>
            <div className="actions"><button className="plain" disabled={busy}>Recevoir un code</button></div>
          </form>
        </details>
      )}
    </section>
  );
}

/** Pour la personne qui administre : des totaux, et jamais les comptes eux-mêmes. */
function Totals() {
  const { data } = useApi<{ accounts: number; groups: number }>('/accounts/totals');
  return <p className="hint">Tu administres Chut Cadeau : {data ? `${plural(data.accounts, 'compte')}, ${plural(data.groups, 'groupe')}` : '…'}. Tu ne vois que les signalements, pas les listes ni les comptes.</p>;
}
