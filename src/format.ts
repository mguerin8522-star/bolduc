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

/** Le nom du site suffit pour savoir où mène un lien. */
export const siteName = (url: string) => new URL(url).hostname.replace(/^www\./, '');

export function daysUntil(birthday: string, today = new Date()) {
  const [month, day] = birthday.split('-').map(Number);
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let next = Date.UTC(today.getFullYear(), month - 1, day);
  if (next < start) next = Date.UTC(today.getFullYear() + 1, month - 1, day);
  return Math.round((next - start) / 86_400_000);
}

export const formatBirthday = (birthday: string) => {
  const [month, day] = birthday.split('-').map(Number);
  const date = dayMonth.format(Date.UTC(2000, month - 1, day));
  return day === 1 ? date.replace(/^1 /, '1er ') : date;
};

/** Uniquement à l'approche de la date. */
export function birthdaySoon(birthday: string | null) {
  if (!birthday) return null;
  const days = daysUntil(birthday);
  if (days > 30) return null;
  return days === 0 ? "aujourd'hui" : days === 1 ? 'demain' : `dans ${days} jours`;
}
