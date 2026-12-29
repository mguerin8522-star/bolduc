const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', trailingZeroDisplay: 'stripIfInteger' });
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

const moment = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
/** « le 27 décembre à 13:40 » */
export const formatMoment = (time: number) => `le ${moment.format(time)}`;

const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
/** « le 27 décembre » */
export const formatDay = (time: number) => `le ${day.format(time)}`;

export const formatPrice = (cents: number) => euros.format(cents / 100);

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;

/** « Paul, Julie et 1 autre personne » */
export function people(names: string[], hidden: number, link: 'et' | 'ou' = 'et') {
  const all = hidden ? [...names, plural(hidden, names.length ? 'autre personne' : 'personne', names.length ? 'autres personnes' : 'personnes')] : names;
  return new Intl.ListFormat('fr-FR', { type: link === 'et' ? 'conjunction' : 'disjunction' }).format(all);
}

/** « d'Océane », « de Yasmine », « d'Yves », « d'Hélène » */
export const de = (name: string) => {
  const start = name.normalize('NFD').replace(/\p{M}/gu, '');
  return /^([aeiouœæ]|y[^aeiouy]|h([eiuy]|on|or))/i.test(start) ? `d'${name}` : `de ${name}`;
};

/** Le nom du site suffit pour savoir où mène un lien. */
export const siteName = (url: string) => new URL(url).hostname.replace(/^www\./, '');

export function daysUntil(birthday: string, today = new Date()) {
  const [month, day] = birthday.split('-').map(Number);
  // Le 29 février se fête le 28 les années où il n'existe pas, comme dans les rappels du serveur.
  const dateIn = (year: number) => Date.UTC(year, month - 1, Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate()));
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let next = dateIn(today.getFullYear());
  if (next < start) next = dateIn(today.getFullYear() + 1);
  return Math.round((next - start) / 86_400_000);
}

export const formatBirthday = (birthday: string) => {
  const [month, day] = birthday.split('-').map(Number);
  const date = dayMonth.format(Date.UTC(2000, month - 1, day));
  return day === 1 ? date.replace(/^1 /, '1er ') : date;
};

export const inDays = (days: number) => (days === 0 ? "aujourd'hui" : days === 1 ? 'demain' : `dans ${days} jours`);

/** « le 13 janvier », avec le compte à rebours à l'approche de la date */
export function birthdayText(birthday: string) {
  const soon = birthdaySoon(birthday);
  return `le ${formatBirthday(birthday)}${soon ? `, ${soon}` : ''}`;
}

/** Uniquement à l'approche de la date. */
export function birthdaySoon(birthday: string | null) {
  if (!birthday) return null;
  const days = daysUntil(birthday);
  if (days > 30) return null;
  return inDays(days);
}
