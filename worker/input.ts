import { MAX_PHOTO_BYTES, MIN_CODE, PAPER_COUNT, REPORT_REASONS } from '../shared/types.ts';

/** Erreur dont le message est destiné à être affiché tel quel. */
export class UserError extends Error {
  status: 400 | 401 | 403 | 404 | 409 | 429 | 503;
  constructor(status: UserError['status'], message: string) {
    super(message);
    this.status = status;
  }
}

export type Body = Record<string, unknown>;

const clean = (value: unknown) => (typeof value === 'string' ? value.normalize('NFC').trim() : '');
const oneLine = (value: unknown) => clean(value).replace(/\s+/g, ' ');

function bounded(value: string, max: number, missing: string, label: string) {
  if (!value) throw new UserError(400, missing);
  if (value.length > max) throw new UserError(400, `${label} : ${max} caractères maximum.`);
  return value;
}

export const readName = (value: unknown) => bounded(oneLine(value), 40, 'Indique ton prénom.', 'Prénom');
export const readGroupName = (value: unknown) =>
  bounded(oneLine(value), 40, 'Donne un nom au groupe.', 'Nom du groupe');

/** « Élodie » et « elodie » désignent la même personne. */
export const nameKey = (name: string) =>
  name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const isSequence = (code: string) => {
  const steps = [...code].slice(1).map((c, i) => c.charCodeAt(0) - code.charCodeAt(i));
  return steps.every((step) => step === steps[0] && Math.abs(step) <= 1);
};

/** Les mots de passe que tout le monde essaie en premier. */
const COMMON = /^(motdepasse|password|azertyuiop|qwertyuiop|azerty|qwerty|bolduc|chutcadeau|soleil|doudou|loulou|bonjour|jetaime|chouchou|iloveyou)[\d!.]*$/i;

export function readCode(value: unknown, email = '') {
  const code = clean(value);
  if (code.length < MIN_CODE) throw new UserError(400, `Choisis un mot de passe d'au moins ${MIN_CODE} caractères.`);
  if (code.length > 100) throw new UserError(400, 'Mot de passe : 100 caractères maximum.');
  if (isSequence(code) || COMMON.test(code) || (email && [email, email.split('@')[0]].includes(code.toLowerCase()))) {
    throw new UserError(400, 'Ce mot de passe est trop facile à deviner. Trois mots au hasard font très bien l\'affaire.');
  }
  return code;
}

export function readEmail(value: unknown) {
  const email = clean(value).toLowerCase();
  if (email.length > 254 || !/^[^\s@"'<>(),;:\\]+@([a-z0-9\p{L}](-*[a-z0-9\p{L}])*\.)+[a-z\p{L}]{2,}$/u.test(email)) {
    throw new UserError(400, 'Cette adresse e-mail ne semble pas correcte.');
  }
  return email;
}

/** Un tirage au sort : son nom, un budget facultatif, qui participe, et qui ne doit pas tomber sur qui. */
export function readDraw(body: Body) {
  const isText = (value: unknown): value is string => typeof value === 'string';
  const people = Array.isArray(body.people) ? [...new Set(body.people.filter(isText))] : [];
  const apart = Array.isArray(body.apart) ? body.apart.filter((pair): pair is [string, string] => Array.isArray(pair) && pair.length === 2 && pair.every(isText)) : [];
  if (people.length < 3) throw new UserError(400, 'Il faut au moins 3 participants.');
  if (people.length > 100 || apart.length > 500) throw new UserError(400, '100 participants maximum.');
  return { name: bounded(oneLine(body.name), 40, 'Donne un nom au tirage, par exemple « Noël ».', 'Nom du tirage'), budgetCents: readPrice(body.budget), people, apart };
}

export function readItem(body: Body) {
  return {
    title: bounded(oneLine(body.title), 120, "Donne un nom à l'idée.", "Nom de l'idée"),
    url: readUrl(body.url),
    priceCents: readPrice(body.price),
    note: readNote(body.note),
  };
}

/** Une photo déjà réduite par l'appareil. null : l'enlever. undefined : ne rien changer. */
export function readPhoto(value: unknown): Uint8Array<ArrayBuffer> | null | undefined {
  if (value === undefined || value === null) return value;
  const [, data] = (typeof value === 'string' && value.length < MAX_PHOTO_BYTES * 1.4 && value.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/)) || [];
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try { bytes = data ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : undefined; } catch { /* Refusée juste après. */ }
  if (!bytes || bytes.length > MAX_PHOTO_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new UserError(400, "Cette photo n'a pas pu être enregistrée. Essaie avec une autre.");
  }
  return bytes;
}

/** Les groupes qui verront l'idée. null : tous. undefined : ne rien changer. */
export function readAudience(value: unknown): string[] | null | undefined {
  if (value === undefined || value === null) return value;
  if (!Array.isArray(value) || value.length > 200 || !value.every((id) => typeof id === 'string')) {
    throw new UserError(400, 'Requête incomplète.');
  }
  return value;
}

export function readReport(body: Body) {
  const { personId, itemId, reason, details } = body;
  if (typeof personId !== 'string' || typeof reason !== 'string' || !Object.hasOwn(REPORT_REASONS, reason)) {
    throw new UserError(400, 'Choisis la raison du signalement.');
  }
  return {
    personId, reason,
    itemId: typeof itemId === 'string' && itemId ? itemId : null,
    details: typeof details === 'string' ? details.normalize('NFC').trim().slice(0, 1000) || null : null,
  };
}

/** Les seuls services de notification des navigateurs : le serveur n'écrit jamais ailleurs. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

export function readEndpoint(value: unknown) {
  const url = typeof value === 'string' && value.length <= 1000 && URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || url.port || url.username || !PUSH_HOSTS.test(url.hostname)) {
    throw new UserError(400, 'Ce navigateur ne permet pas de recevoir les notifications de Chut Cadeau.');
  }
  return url.href;
}

export function readPushDevice(body: Body) {
  const { p256dh, auth } = (body.keys ?? {}) as Record<string, unknown>;
  // Un point de la courbe P-256 fait 65 octets, le secret 16.
  if (typeof p256dh !== 'string' || !/^B[\w-]{86}$/.test(p256dh) || typeof auth !== 'string' || !/^[\w-]{22}$/.test(auth)) {
    throw new UserError(400, 'Requête incomplète.');
  }
  return { endpoint: readEndpoint(body.endpoint), p256dh, auth };
}

function readUrl(value: unknown) {
  const raw = clean(value);
  if (!raw) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  const url = URL.canParse(candidate) ? new URL(candidate) : null;
  // Seuls http et https : un lien « javascript: » s'exécuterait chez la personne qui clique.
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.') || url.href.length > 2000) {
    throw new UserError(400, "Ce lien n'est pas valide. Copie l'adresse complète de la page du produit.");
  }
  return url.href;
}

function readPrice(value: unknown) {
  const raw = clean(value).replace(/[\s€\u202f\u00a0]/g, '').replace(',', '.');
  if (!raw) return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw)) throw new UserError(400, 'Écris le prix en chiffres, par exemple 25 ou 24,90.');
  return Math.round(Number(raw) * 100);
}

function readNote(value: unknown) {
  const note = clean(value);
  if (note.length > 500) throw new UserError(400, 'Précisions : 500 caractères maximum.');
  return note || null;
}

export function readBirthday(value: unknown) {
  const raw = clean(value);
  if (!raw) return null;
  const [, month, day] = raw.match(/^(\d{2})-(\d{2})$/) ?? [];
  // 2000 est bissextile : le 29 février est accepté.
  const date = new Date(Date.UTC(2000, Number(month) - 1, Number(day)));
  if (!month || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) {
    throw new UserError(400, "Cette date d'anniversaire n'existe pas.");
  }
  return raw;
}

export function readPaper(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= PAPER_COUNT) {
    throw new UserError(400, 'Ce papier cadeau est inconnu.');
  }
  return value as number;
}
