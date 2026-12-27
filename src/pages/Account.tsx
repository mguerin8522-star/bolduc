import { useState } from 'react';
import type { About } from '../../shared/types.ts';
import { MIN_CODE } from '../../shared/types.ts';
import { forget, post, useAction, useApi } from '../api.ts';
import { type Waiting, keepWaiting, stopWaiting, waitingFor } from '../pending.ts';
import { Link, navigate } from '../router.tsx';
import { CodeField, Field, Pending, Problem, onFormSubmit } from '../ui.tsx';
import { Cover } from './Cover.tsx';

const NEW_CODE_HINT = `${MIN_CODE} caractères minimum. Trois mots au hasard, c'est facile à retenir et dur à deviner.`;
const EmailField = ({ hint, value }: { hint?: string; value?: string }) => (
  <Field label="Ton adresse e-mail" name="email" type="email" required maxLength={254} autoComplete="username" autoCapitalize="none" spellCheck={false}
    hint={hint} defaultValue={value} />
);

/** Où aller ensuite : une adresse de Chut Cadeau seulement, jamais un autre site. */
export function nextPage(fallback = '/') {
  const next = new URLSearchParams(location.search).get('suite') ?? '';
  return /^\/(?!\/)[\w/-]+$/.test(next) ? next : fallback;
}
/** Garde la suite prévue en passant d'un écran à l'autre. */
const keepNext = (path: string) => (nextPage('') ? `${path}?suite=${encodeURIComponent(nextPage())}` : path);

/** Les 6 chiffres reçus par e-mail, et ce qu'il faut remplir avec. */
function PinStep({ waiting, path, onBack, onDone, label, children }: {
  waiting: Waiting; path: string; onBack: () => void; onDone: () => Promise<void>; label: string; children?: React.ReactNode;
}) {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values) => {
    await run(async () => {
      await post(path, { ...values, id: waiting.id });
      stopWaiting();
      await onDone();
    });
  });
  return (
    <>
      <p>Un code à 6 chiffres vient de partir vers <strong>{waiting.email}</strong>. Recopie-le ici : il est valable 30 minutes.</p>
      <form onSubmit={submit}>
        <Field label="Code reçu par e-mail" name="pin" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} title="6 chiffres" placeholder="123 456" className="pin" />
        {children}
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary wide" disabled={busy}>{label}</button></div>
      </form>
      <p className="hint">Rien reçu ? Regarde dans les indésirables, ou <button type="button" className="link" onClick={() => { stopWaiting(); onBack(); }}>demande un nouveau code</button>. Tu pourras corriger l'adresse.</p>
    </>
  );
}

/** Ouvre un compte, puis appelle `onDone`. Sert aussi dans une invitation. */
export function SignupForm({ onDone }: { onDone: () => Promise<void> }) {
  const { data: about, error: failure } = useApi<About>('/about');
  const { run, busy, error } = useAction();
  const [waiting, setWaiting] = useState(() => waitingFor('inscription'));
  const [email, setEmail] = useState(waiting?.email);
  if (!about) return <Pending error={failure} />;
  if (!about.open) return <p className="notice">Les inscriptions ouvriront bientôt.</p>;
  if (waiting) {
    return <PinStep waiting={waiting} path="/signup/confirm" onBack={() => setWaiting(null)} onDone={async () => { await onDone(); await forget(); }} label="Ouvrir mon compte" />;
  }
  const submit = onFormSubmit(async (values) => {
    await run(async () => {
      const { id } = await post<{ id: string }>('/signup', { ...values, accepted: values.accepted === 'on' });
      setEmail(values.email);
      setWaiting(keepWaiting({ kind: 'inscription', id, email: values.email }));
    });
  });
  return (
    <form onSubmit={submit}>
      <Field label="Ton prénom" name="name" required maxLength={40} autoComplete="given-name" hint="Celui que tes proches reconnaîtront." />
      <EmailField value={email} hint="Pour te connecter, et retrouver ton mot de passe. Jamais de publicité, et tes proches ne la voient pas." />
      <CodeField label="Choisis un mot de passe" autoComplete="new-password" hint={NEW_CODE_HINT} />
      <label className="check agreement">
        <input type="checkbox" name="accepted" required />
        <span>J'accepte les <a href="/conditions" target="_blank">conditions d'utilisation</a>, j'ai lu la <a href="/confidentialite" target="_blank">politique de confidentialité</a>, et j'ai au moins 15 ans ou l'accord d'un parent.</span>
      </label>
      <Problem>{error}</Problem>
      <div className="actions"><button className="primary wide" disabled={busy}>Créer mon compte</button></div>
    </form>
  );
}

export function LoginForm() {
  const { run, busy, error } = useAction();
  const submit = onFormSubmit(async (values) => {
    await run(async () => { await post('/login', values); await forget(); });
  });
  return (
    <form onSubmit={submit}>
      <EmailField />
      <CodeField label="Ton mot de passe" autoComplete="current-password" />
      <Problem>{error}</Problem>
      <div className="actions"><button className="primary wide" disabled={busy}>Me connecter</button></div>
      <Link to={keepNext('/mot-de-passe')} className="discover-link">Mot de passe oublié ?</Link>
    </form>
  );
}

export const Signup = () => (
  <Cover title="Crée ton compte" paper={3}>
    <SignupForm onDone={async () => navigate(nextPage('/decouvrir'), { replace: true })} />
    <Link to={keepNext('/connexion')} className="discover-link">J'ai déjà un compte</Link>
  </Cover>
);

export const Login = () => (
  <Cover title="Te revoilà">
    <LoginForm />
    <Link to={keepNext('/inscription')} className="discover-link">Je n'ai pas encore de compte</Link>
  </Cover>
);

export function Recover() {
  const { run, busy, error } = useAction();
  const [waiting, setWaiting] = useState(() => waitingFor('oubli'));
  if (waiting) {
    return (
      <Cover title="Choisis un nouveau mot de passe" paper={1}>
        <PinStep waiting={waiting} path="/recover/confirm" onBack={() => setWaiting(null)} label="Enregistrer et me connecter"
          onDone={async () => { await forget(); navigate(nextPage(), { replace: true }); }}>
          <input type="text" name="username" autoComplete="username" value={waiting.email} readOnly hidden />
          <CodeField label="Nouveau mot de passe" autoComplete="new-password" hint={NEW_CODE_HINT} />
        </PinStep>
        <p className="hint">Rien n'arrive si aucun compte n'utilise cette adresse. Tes autres appareils seront déconnectés.</p>
      </Cover>
    );
  }
  const submit = onFormSubmit(async ({ email }) => {
    await run(async () => {
      const { id } = await post<{ id: string }>('/recover', { email });
      setWaiting(keepWaiting({ kind: 'oubli', id, email }));
    });
  });
  return (
    <Cover title="Mot de passe oublié" paper={1}>
      <p>Indique l'adresse de ton compte : tu recevras un code pour en choisir un autre.</p>
      <form onSubmit={submit}>
        <EmailField />
        <Problem>{error}</Problem>
        <div className="actions"><button className="primary wide" disabled={busy}>Recevoir un code</button></div>
      </form>
      <Link to={keepNext('/connexion')} className="discover-link">Revenir à la connexion</Link>
    </Cover>
  );
}
