import { type ReactNode, useState } from 'react';
import type { Home, Invite } from '../../shared/types.ts';
import { MIN_CODE } from '../../shared/types.ts';
import { forget, post, useAction, useApi } from '../api.ts';
import { Link, navigate } from '../router.tsx';
import { Agreement, LegalLinks } from './Legal.tsx';
import { CodeField, Field, Pending, Problem, onFormSubmit, useTitle } from '../ui.tsx';

/** Écrans hors connexion : une étiquette posée sur un grand paquet. */
export function Cover({ title, paper = 0, children }: { title: string; paper?: number; children: ReactNode }) {
  useTitle(title);
  return (
    <main className={`cover paper paper-${paper}`}>
      <div className="card">
        <p className="brand">Chut Cadeau</p>
        <h1>{title}</h1>
        {children}
        <LegalLinks />
      </div>
    </main>
  );
}

const NameField = ({ hint }: { hint?: string }) =>
  <Field label="Ton prénom" name="name" required maxLength={40} autoComplete="username" hint={hint} />;
const NEW_CODE_HINT = `${MIN_CODE} caractères minimum. Il te servira sur tes autres appareils.`;

export function Setup() {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values) => {
    await run(async () => { await post('/setup', values); await forget(); navigate('/decouvrir', { replace: true }); });
  });
  return (
    <Cover title="Prépare vos listes de cadeaux">
      <p>Tu es la première personne à arriver : ce compte administrera l'application.</p>
      <form onSubmit={submit}>
        <NameField />
        <CodeField label="Ton code" autoComplete="new-password" hint={NEW_CODE_HINT} />
        <Field label="Nom du premier groupe" name="groupName" required maxLength={40} defaultValue="Famille" autoComplete="off" hint="Tu pourras en créer d'autres ensuite." />
        <Problem>{error}</Problem>
        <Agreement />
        <div className="actions"><button className="primary wide" disabled={busy}>Commencer</button></div>
      </form>
    </Cover>
  );
}

export function LoginForm() {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values) => {
    await run(async () => { await post('/login', values); await forget(); });
  });
  return (
    <form onSubmit={submit}>
      <NameField />
      <CodeField label="Ton code" autoComplete="current-password" />
      <Problem>{error}</Problem>
      <div className="actions"><button className="primary wide" disabled={busy}>Me connecter</button></div>
    </form>
  );
}

export const Login = () => (
  <Cover title="Te revoilà">
    <LoginForm />
    <p className="hint">Code oublié ? La personne qui administre l'application peut t'envoyer un lien pour en choisir un autre. Première visite ? Il te faut un lien d'invitation.</p>
    <Link to="/decouvrir" className="discover-link">Comment marche Chut Cadeau ?</Link>
  </Cover>
);

export function Invitation({ token, home }: { token: string; home: Exclude<Home, { state: 'setup' }> }) {
  const { data: invite, error: failure } = useApi<Invite>(`/invites/${token}`);
  const [hasAccount, setHasAccount] = useState(false);
  const { run, busy, error } = useAction();

  if (!invite) {
    return (
      <Cover title="Invitation" paper={3}>
        <Pending error={failure} />
        {failure && <div className="actions"><button type="button" className="plain" onClick={() => navigate('/')}>Aller à l'accueil</button></div>}
      </Cover>
    );
  }

  const register = onFormSubmit(async (values) => {
    await run(async () => { 
      await post(`/invites/${token}/register`, values);
      await forget();
      navigate('/decouvrir', { replace: true });
     });
  });
  const title = invite.id ? `Rejoins «\u00a0${invite.groupName}\u00a0» sur Chut Cadeau` : `${invite.ownerName} t'invite sur Chut Cadeau`;

  if (home.state === 'in' && !invite.id) {
    return (
      <Cover title="Tu as déjà un compte" paper={3}>
        <p>Tu utilises le compte {home.me.name}.</p>
        <div className="actions"><button type="button" className="primary wide" onClick={() => navigate('/', { replace: true })}>Aller à ma liste</button></div>
      </Cover>
    );
  }

  if (home.state === 'in') {
    const member = home.groups.some((group) => group.id === invite.id);
    const join = async () => {
      if (member || (await run(() => post(`/invites/${token}/join`)))) navigate('/listes', { replace: true });
    };
    return (
      <Cover title={member ? `Tu es déjà dans « ${invite.groupName} »` : title} paper={3}>
        {!member && <p>Ce groupe est géré par {invite.ownerName}. Tu utilises le compte {home.me.name}. Ta liste sera visible par toutes les personnes du groupe.</p>}
        <Problem>{error}</Problem>
        <div className="actions"><button type="button" className="primary wide" disabled={busy} onClick={join}>{member ? 'Voir les listes' : 'Rejoindre le groupe'}</button></div>
      </Cover>
    );
  }

  return (
    <Cover title={title} paper={3}>
      {hasAccount ? <LoginForm /> : (
        <>
          <p>{invite.id
            ? `Ce groupe est géré par ${invite.ownerName}. Note tes idées de cadeaux, et découvre celles des autres.`
            : 'Note tes idées de cadeaux, puis crée ton groupe pour les partager avec les proches de ton choix.'}</p>
          <form onSubmit={register}>
            <NameField hint="Celui que tes proches reconnaîtront." />
            <CodeField label="Choisis un code" autoComplete="new-password" hint={NEW_CODE_HINT} />
            <Problem>{error}</Problem>
            <Agreement />
            <div className="actions"><button className="primary wide" disabled={busy}>{invite.id ? 'Rejoindre le groupe' : 'Créer mon compte'}</button></div>
          </form>
        </>
      )}
      <button type="button" className="quiet" onClick={() => setHasAccount(!hasAccount)}>
        {hasAccount ? "Je n'ai pas encore de compte" : "J'ai déjà un compte"}
      </button>
    </Cover>
  );
}

export function NewCode({ token }: { token: string }) {
  const { data, error: failure } = useApi<{ name: string }>(`/resets/${token}`);
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async ({ code }) => {
    await run(async () => { await post(`/resets/${token}`, { code }); await forget(); navigate('/', { replace: true }); });
  });
  return (
    <Cover title={data ? `${data.name}, choisis ton nouveau code` : 'Nouveau code'} paper={1}>
      {!data && <Pending error={failure} />}
      {data && (
        <form onSubmit={submit}>
          <input type="text" name="username" autoComplete="username" value={data.name} readOnly hidden />
          <CodeField label="Nouveau code" autoComplete="new-password" hint={`${MIN_CODE} caractères minimum.`} />
          <Problem>{error}</Problem>
          <div className="actions"><button className="primary wide" disabled={busy}>Enregistrer mon code</button></div>
        </form>
      )}
    </Cover>
  );
}
