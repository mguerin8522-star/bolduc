const text = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

export const randomToken = (bytes = 32) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));

/** Les jetons ont 256 bits d'aléa : un simple SHA-256 suffit pour les stocker sans les exposer. */
export async function hashToken(token: string) {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(token))));
}

/**
 * Le maximum permis par Cloudflare. Demande l'offre payante : la gratuite peut couper une requête après 10 ms de calcul.
 * Le nombre est stocké avec l'empreinte : on peut le changer sans invalider les mots de passe existants.
 */
const ITERATIONS = 100_000;

/** Le code à 6 chiffres envoyé par e-mail. */
export const createPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');

async function derive(code: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey('raw', text.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashCode(code: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${ITERATIONS}.${toBase64Url(salt)}.${toBase64Url(await derive(code, salt, ITERATIONS))}`;
}

export async function verifyCode(code: string, stored: string) {
  const [iterations, salt, expected] = stored.split('.');
  const actual = await derive(code, fromBase64Url(salt), Number(iterations));
  return sameBytes(actual, fromBase64Url(expected));
}

/** Comparé quand le prénom n'existe pas, pour que la réponse prenne le même temps. */
export const DECOY_HASH = `${ITERATIONS}.${'A'.repeat(22)}.${'A'.repeat(43)}`;

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
