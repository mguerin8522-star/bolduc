import { useState } from 'react';
import type { Home, Invite } from '../../shared/types.ts';
import { post, useAction, useApi } from '../api.ts';
import { waitingFor } from '../pending.ts';
import { navigate } from '../router.tsx';
import { Pending, Problem } from '../ui.tsx';
import { LoginForm, SignupForm } from './Account.tsx';
import { Cover } from './Cover.tsx';

export function Invitation({ token, home }: { token: string; home: Home }) {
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
  const title = `Rejoins «\u00a0${invite.groupName}\u00a0» sur Chut Cadeau`;

  if (home.state === 'in') {
    const member = home.groups.some((group) => group.id === invite.id);
    const join = async () => {
      if (member || (await run(() => post(`/invites/${token}/join`)))) navigate('/listes', { replace: true });
    };
    return (
      <Cover title={member ? `Tu es déjà dans «\u00a0${invite.groupName}\u00a0»` : title} paper={3}>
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
          {!waitingFor('inscription') && <p>Ce groupe est géré par {invite.ownerName}. Crée ton compte pour noter tes idées de cadeaux et découvrir celles des autres.</p>}
          <SignupForm onDone={async () => {
            await post(`/invites/${token}/join`);
            navigate('/decouvrir', { replace: true });
          }} />
        </>
      )}
      <button type="button" className="quiet" onClick={() => setHasAccount(!hasAccount)}>
        {hasAccount ? "Je n'ai pas encore de compte" : "J'ai déjà un compte"}
      </button>
    </Cover>
  );
}
