import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Home } from '../../shared/types.ts';
import { navigate } from '../router.tsx';
import { Icon, Patch } from '../ui.tsx';
import { BIRTHDAY_QUESTION, BIRTHDAY_REASON, BirthdayForm, useBirthdayQuestion } from './Birthday.tsx';
import { Cover } from './Cover.tsx';

export const Example = ({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) => (
  <div className="example">
    <div className="item-text"><strong>{title}</strong>{detail && <small>{detail}</small>}</div>
    {children}
  </div>
);

/** Des images de l'application faites avec ses propres pièces : elles suivent son apparence. */
export const STEPS: { title: string; text: string; paper: number; picture: ReactNode }[] = [
  {
    title: "Note tes idées toute l'année",
    text: "Colle le lien d'un produit : son nom, son prix et sa photo se remplissent souvent tout seuls. Le cœur signale ce qui te ferait le plus plaisir.",
    paper: 5,
    picture: (
      <>
        <Example title="Un plaid bien chaud" detail="39 €"><span className="heart" data-on><Icon name="heart" /></span></Example>
        <Example title="Une soirée au restaurant" detail="Plutôt au printemps"><span className="heart"><Icon name="heart" /></span></Example>
      </>
    ),
  },
  {
    title: 'La surprise reste entière',
    text: "Réserve une idée dans la liste d'un proche. Les autres le voient, pour éviter les doublons. La personne concernée, elle, n'en sait rien.",
    paper: 7,
    picture: (
      <>
        <p>Ce que voit Marie, sur sa liste</p>
        <Example title="Un plaid bien chaud" />
        <p>Ce que voient les autres</p>
        <div className="item-shell wrapped paper paper-2"><Example title="Un plaid bien chaud" detail="Paul l'offre" /></div>
      </>
    ),
  },
  {
    title: 'Un groupe pour chaque cercle',
    text: "Famille, amis, belle-famille : chacun ne voit que les groupes dont il fait partie. Pour une idée réservée à quelques-uns, choisis les groupes qui la voient. Un enfant peut aussi avoir sa liste, tenue par toi.",
    paper: 3,
    picture: (
      <>
        {[['Famille', 'Marie', 'Paul', 'Léo'], ['Amis', 'Lina', 'Tom']].map(([group, ...names], row) => (
          <div className="example" key={group}>
            <div className="item-text"><strong>{group}</strong></div>
            <span className="patches">{names.map((name, i) => <Patch key={name} name={name} paper={(row * 3 + i * 2 + 1) % 8} />)}</span>
          </div>
        ))}
      </>
    ),
  },
];

/** Montré après la création d'un compte, et lisible par tout le monde. */
export function Discover({ home }: { home?: Home }) {
  const [index, setIndex] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;
  const me = home?.state === 'in' ? home.me : undefined;
  const birthday = useBirthdayQuestion(me);
  const [asking, setAsking] = useState(false);
  const leave = () => navigate('/', { replace: true });
  /** Dernière étape pour qui a un compte : son anniversaire, s'il manque. */
  const finish = () => (birthday.wanted ? setAsking(true) : leave());
  // Un lecteur d'écran annonce la nouvelle étape ; rien ne bouge à l'ouverture.
  const moved = useRef(false);
  useEffect(() => { if (moved.current) card.current?.focus(); }, [index]);
  const go = (next: number) => { moved.current = true; setIndex(next); };

  if (asking && me) {
    return (
      <Cover title={BIRTHDAY_QUESTION} paper={1}>
        <p>{BIRTHDAY_REASON}</p>
        <BirthdayForm me={me} onSaved={leave} />
        <button type="button" className="quiet" onClick={() => { birthday.postpone(); leave(); }}>Passer</button>
      </Cover>
    );
  }
  return (
    <Cover title={step.title} paper={step.paper}>
      <div className="discover" ref={card} tabIndex={-1} aria-label={`Étape ${index + 1} sur ${STEPS.length} : ${step.title}`} role="group">
        <div className="picture" aria-hidden="true">{step.picture}</div>
        <p>{step.text}</p>
      </div>
      <div className="steps">
        {STEPS.map(({ title }, i) => (
          <button type="button" key={title} aria-label={`Étape ${i + 1} : ${title}`} aria-current={i === index ? 'step' : undefined} onClick={() => go(i)} />
        ))}
      </div>
      <div className="actions">
        <button type="button" className="primary wide" onClick={() => (last ? finish() : go(index + 1))}>
          {!last || birthday.wanted ? 'Suivant' : me ? 'Aller à ma liste' : "Aller à l'accueil"}
        </button>
      </div>
      {!last && <button type="button" className="quiet" onClick={finish}>Passer</button>}
    </Cover>
  );
}
