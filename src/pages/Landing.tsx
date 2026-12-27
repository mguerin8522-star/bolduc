import type { About } from '../../shared/types.ts';
import { useApi } from '../api.ts';
import { Link } from '../router.tsx';
import { Icon, Parcel, useTitle } from '../ui.tsx';
import { Example, STEPS } from './Discover.tsx';
import { LegalLinks } from './Legal.tsx';

const QUESTIONS: [string, string][] = [
  ["Est-ce que je peux voir qui m'offre quoi ?", "Non, et c'est tout l'intérêt. Les réservations s'affichent chez les autres, jamais sur ta propre liste, ni dans les notifications."],
  ["Mes grands-parents doivent-ils créer un compte ?", "Non. Envoie-leur le lien de ta liste : ils voient tes idées et réservent un cadeau en donnant juste leur prénom."],
  ['Et pour les enfants ?', "Un parent tient leur liste à leur place, sans leur créer de compte. Il choisit qui la voit."],
  ['Combien ça coûte ?', "Rien. Chut Cadeau n'a ni publicité ni abonnement, et ne touche rien sur ce que tu achètes. Les achats se font où tu veux."],
  ['Que deviennent mes informations ?', "Elles servent à faire marcher l'application, c'est tout. Elles ne sont ni vendues ni louées, et tu peux supprimer ton compte à tout moment."],
];

/** Ce que voit quelqu'un qui arrive sans compte. */
export function Landing() {
  useTitle('Chut Cadeau');
  const { data: about } = useApi<About>('/about');
  const join = about?.open === false
    ? <p className="notice">Les inscriptions ouvriront bientôt.</p>
    : <Link to="/inscription" className="primary">Créer mon compte</Link>;
  return (
    <div className="landing">
      <header>
        <p className="brand">Chut Cadeau</p>
        <Link to="/connexion">Me connecter</Link>
      </header>
      <main>
        <section className="hero">
          <div>
            <h1>Le bon cadeau, sans gâcher la surprise</h1>
            <p>Chacun note ses envies. Les autres se répartissent les cadeaux en secret. Fini les doublons et les «&nbsp;tu veux quoi pour Noël&nbsp;?&nbsp;».</p>
            <div className="actions">{join}</div>
            <p className="hint">Gratuit, sans publicité.</p>
          </div>
          <div className="hero-picture" aria-hidden="true">
            <Parcel paper={0} title="Marie" as="p">2 idées</Parcel>
            <Example title="Un plaid bien chaud" detail="39 €"><span className="heart" data-on><Icon name="heart" /></span></Example>
            <div className="item-shell wrapped paper paper-1"><Example title="Une théière en fonte" detail="Paul l'offre" /></div>
          </div>
        </section>
        {STEPS.map(({ title, text, picture }) => (
          <section className="feature" key={title}>
            <div className="picture" aria-hidden="true">{picture}</div>
            <div>
              <h2>{title}</h2>
              <p>{text}</p>
            </div>
          </section>
        ))}
        <section className="questions">
          <h2>Questions fréquentes</h2>
          {QUESTIONS.map(([question, answer]) => (
            <details className="archive" key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
        <section className="last">
          <h2>Ta liste t'attend</h2>
          <div className="actions">{join}</div>
        </section>
      </main>
      <footer><LegalLinks /></footer>
    </div>
  );
}
