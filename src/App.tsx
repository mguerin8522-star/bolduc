import { useEffect } from 'react';
import type { Home } from '../shared/types.ts';
import { type Session, prepare, useApi, useLateSince } from './api.ts';
import { formatMoment } from './format.ts';
import { syncDevice } from './notifications.tsx';
import { Login, Recover, Signup, nextPage } from './pages/Account.tsx';
import { Discover } from './pages/Discover.tsx';
import { Gifts } from './pages/Gifts.tsx';
import { GroupPage } from './pages/GroupPage.tsx';
import { Invitation } from './pages/Invitation.tsx';
import { Landing } from './pages/Landing.tsx';
import { Deletion, LegalNotice, Privacy, Terms } from './pages/Legal.tsx';
import { Lists } from './pages/Lists.tsx';
import { MyList } from './pages/MyList.tsx';
import { PersonPage } from './pages/PersonPage.tsx';
import { Profile } from './pages/Profile.tsx';
import { SharedPage } from './pages/SharedPage.tsx';
import { Link, navigate, usePath } from './router.tsx';
import { Icon, type IconName, Patch, Pending, Toaster } from './ui.tsx';

export function App() {
  const path = usePath();
  const { data: home, error } = useApi<Home>('/home');
  useEffect(() => {
    if (home) void prepare(home);
  }, [home]);
  const myId = home?.state === 'in' ? home.me.id : null;
  useEffect(() => {
    if (myId) void syncDevice();
  }, [myId]);
  const [, page, id] = path.split('/');
  // Lisibles par tout le monde, avec ou sans compte.
  if (page === 'confidentialite') return <Privacy />;
  if (page === 'conditions') return <Terms />;
  if (page === 'mentions-legales') return <LegalNotice />;
  if (page === 'liste' && id) return <SharedPage token={id} />;
  if (page === 'suppression') return <Deletion home={home} />;
  if (page === 'decouvrir') return <Discover home={home} />;
  if (!home) return <main className="lonely"><Pending error={error} /></main>;

  if (page === 'invitation' && id) return <Invitation token={id} home={home} />;
  if (home.state === 'out') {
    if (page === 'inscription') return <Signup />;
    if (page === 'mot-de-passe') return <Recover />;
    return page === '' ? <Landing /> : <Login />;
  }
  if (['connexion', 'inscription', 'mot-de-passe'].includes(page)) return <Redirect to={nextPage()} />;

  return (
    <div className="shell">
      <a className="skip" href="#contenu">Aller au contenu</a>
      <Navigation session={home} />
      <main id="contenu" tabIndex={-1}>
        <Offline />
        <Page session={home} page={page} id={id} key={path} />
      </main>
      <Toaster />
    </div>
  );
}

/** Déjà connecté : ces écrans n'ont plus d'objet. */
function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

function Offline() {
  const since = useLateSince();
  return (
    <div role="status" className="offline">
      {since !== null && <p className="notice">Pas de réseau, ou très lent. Voici ce que Chut Cadeau savait {formatMoment(since)} : les réservations ont pu changer depuis.</p>}
    </div>
  );
}

function Page({ session, page, id }: { session: Session; page: string; id?: string }) {
  if (page === '' || page === 'ajouter') return <MyList session={session} adding={page === 'ajouter'} />;
  if (page === 'listes' && id) return <PersonPage session={session} id={id} />;
  if (page === 'listes') return <><h1>Les listes</h1><Lists session={session} /></>;
  if (page === 'a-offrir') return <Gifts session={session} />;
  if (page === 'groupes' && id) return <GroupPage session={session} id={id} />;
  if (page === 'profil') return <Profile session={session} />;
  return <><h1>Page introuvable</h1><p>Ce lien ne mène nulle part. <Link to="/">Revenir à ma liste</Link></p></>;
}

const Tab = ({ to, icon, children, also, alerts = 0, about = 'à vérifier' }: {
  to: string; icon: IconName; children: string; also?: boolean; alerts?: number; about?: string;
}) => (
  <Link to={to} className={also ? 'tab active' : 'tab'}>
    <Icon name={icon} /><span>{children}</span>
    {alerts > 0 && <span className="badge">{alerts}<span className="hidden-text"> {about}</span></span>}
  </Link>
);

function Navigation({ session }: { session: Session }) {
  const [, page] = usePath().split('/');
  return (
    <nav className="navigation" aria-label="Navigation principale">
      <p className="brand">Chut Cadeau</p>
      <div className="tabs">
        <Tab to="/" icon="list" alerts={session.asks.length} about="en attente de tes idées">Ma liste</Tab>
        <span className="mobile-only"><Tab to="/listes" icon="people" also={page === 'listes' || page === 'groupes'}
          alerts={session.answers.length + session.children.reduce((sum, child) => sum + child.asks.length, 0)} about="à regarder">Les listes</Tab></span>
        <Tab to="/a-offrir" icon="bag" alerts={session.alerts}>À offrir</Tab>
        <span className="mobile-only"><Tab to="/profil" icon="person" alerts={session.reports} about="à traiter">Profil</Tab></span>
      </div>
      <div className="desktop-only directory"><Lists session={session} compact /></div>
      <Link to="/profil" className="row desktop-only me">
        <Patch paper={session.me.paper} name={session.me.name} />
        <span className="row-text"><strong>{session.me.name}</strong><small>Mon profil</small></span>
        {session.reports > 0 && <span className="badge">{session.reports}<span className="hidden-text"> à traiter</span></span>}
      </Link>
    </nav>
  );
}
