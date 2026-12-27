import { useState } from 'react';
import { type Session, patch, useAction } from '../api.ts';
import { BirthdayField, birthdayFrom } from '../fields.tsx';
import { Icon, Problem, notify, onFormSubmit } from '../ui.tsx';

type Me = Session['me'];
export const BIRTHDAY_QUESTION = "C'est quand, ton anniversaire\u00a0?";
export const BIRTHDAY_REASON = "Tes proches le verront et pourront s'y prendre à temps. Seulement le jour et le mois, jamais l'année.";

/** Posée une seule fois : qui la passe n'est plus relancé, et peut répondre dans son profil. */
const nameOf = (me: Me) => `chutcadeau:anniversaire-passe:${me.id}`;
function wasPassed(me: Me) {
  try { return localStorage.getItem(nameOf(me)) === '1'; } catch { return false; }
}

export function useBirthdayQuestion(me?: Me) {
  const [passed, setPassed] = useState(false);
  return {
    wanted: !!me && !me.birthday && !passed && !wasPassed(me),
    postpone() {
      if (me) try { localStorage.setItem(nameOf(me), '1'); } catch { /* Navigation privée : la question reviendra à la prochaine visite. */ }
      setPassed(true);
    },
  };
}

export function BirthdayForm({ me, onSaved }: { me: Me; onSaved?: () => void }) {
  const { run, busy, error } = useAction();
  const save = onFormSubmit(async (values) => {
    if (!(await run(() => patch('/me', { name: me.name, paper: me.paper, birthday: birthdayFrom(values) })))) return;
    notify("C'est noté. Tu peux le changer dans ton profil.");
    onSaved?.();
  });
  return (
    <form onSubmit={save}>
      <BirthdayField value={null} alone />
      <Problem>{error}</Problem>
      <div className="actions"><button className="primary" disabled={busy}>Enregistrer</button></div>
    </form>
  );
}

export const BirthdayCard = ({ me, onClose }: { me: Me; onClose: () => void }) => (
  <aside className="callout" aria-labelledby="anniversaire">
    <div className="dialog-head">
      <h2 id="anniversaire">{BIRTHDAY_QUESTION}</h2>
      <button type="button" className="quiet square" aria-label="Passer cette question" onClick={onClose}><Icon name="close" /></button>
    </div>
    <p>{BIRTHDAY_REASON}</p>
    <BirthdayForm me={me} />
  </aside>
);
