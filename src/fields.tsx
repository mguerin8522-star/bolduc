import { PAPERS } from './ui.tsx';

const MONTHS = Array.from({ length: 12 }, (_, month) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, month, 1)));
const twoDigits = (value: number) => String(value).padStart(2, '0');

/** `alone` : le titre au-dessus pose déjà la question, et une réponse est attendue. */
export function BirthdayField({ value, alone }: { value: string | null; alone?: boolean }) {
  const [month, day] = value?.split('-') ?? ['', ''];
  return (
    <fieldset>
      <legend className={alone ? 'hidden-text' : undefined}>Anniversaire</legend>
      <div className="date">
        <select name="day" aria-label="Jour" defaultValue={day} required={alone}>
          <option value="">Jour</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i} value={twoDigits(i + 1)}>{i + 1}</option>)}
        </select>
        <select name="month" aria-label="Mois" defaultValue={month} required={alone}>
          <option value="">Mois</option>
          {MONTHS.map((name, i) => <option key={name} value={twoDigits(i + 1)}>{name}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

/** Lit les deux listes déroulantes. Vide : pas d'anniversaire. */
export const birthdayFrom = ({ month, day }: Record<string, string>) => (month || day ? `${month}-${day}` : '');

export const PaperField = ({ legend, hint, value }: { legend: string; hint: string; value: number }) => (
  <fieldset>
    <legend>{legend}</legend>
    <p className="hint">{hint}</p>
    <div className="papers">
      {PAPERS.map((name, paper) => (
        <label key={name} className={`paper paper-${paper}`} title={name}>
          <input type="radio" name="paper" value={paper} defaultChecked={paper === value} aria-label={name} />
        </label>
      ))}
    </div>
  </fieldset>
);
