import { fromBase64Url, toBase64Url } from './security.ts';

/**
 * Envoi de notifications par le service de chaque navigateur (Google, Apple, Mozilla, Microsoft).
 * Le contenu est chiffré pour l'appareil (RFC 8291) : ces services ne peuvent pas le lire.
 */

export type PushDevice = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string; tag: string };
/** Identité de l'application auprès de ces services (RFC 8292). */
export type PushKeys = { publicKey: string; privateKey: JsonWebKey };

type Bytes = Uint8Array<ArrayBuffer>;
const text = new TextEncoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };

const exportRaw = async (key: CryptoKey) => new Uint8Array((await crypto.subtle.exportKey('raw', key)) as ArrayBuffer);

function join(...parts: (string | Uint8Array)[]): Bytes {
  const bytes = parts.map((part) => (typeof part === 'string' ? text.encode(part) : part));
  const all = new Uint8Array(bytes.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of bytes) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

export async function createPushKeys(): Promise<PushKeys> {
  const pair = (await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    publicKey: toBase64Url(await exportRaw(pair.publicKey)),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
  };
}

/** `fixed` ne sert qu'aux tests : une vraie notification utilise toujours une clé et un sel neufs. */
export async function encrypt(message: string, device: PushDevice, fixed?: { pair: CryptoKeyPair; salt: Bytes }): Promise<Bytes> {
  const theirs = fromBase64Url(device.p256dh);
  const pair = fixed?.pair ?? ((await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ours = await exportRaw(pair.publicKey);
  const publicKey = await crypto.subtle.importKey('raw', theirs, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey } as never, pair.privateKey, 256));

  const secret = await hkdf(shared, fromBase64Url(device.auth), join('WebPush: info\0', theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(secret, salt, join('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(secret, salt, join('Content-Encoding: nonce\0'), 12);
  // L'octet 2 marque la fin du dernier (et seul) bloc.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(message, new Uint8Array([2]))));
  const blockSize = new Uint8Array([0, 0, 16, 0]);
  return join(salt, blockSize, new Uint8Array([ours.length]), ours, sealed);
}

/** Prouve au service que la notification vient bien de cette application. */
export async function authorize(endpoint: string, keys: PushKeys, contact: string, now = Date.now()) {
  const part = (value: unknown) => toBase64Url(text.encode(JSON.stringify(value)));
  const claims = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact,
  })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, SIGN, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(claims));
  return `vapid t=${claims}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/** « parti » : l'appareil a refusé ou n'existe plus, il faut l'oublier. */
export async function sendPush(
  device: PushDevice, message: PushMessage, keys: PushKeys, contact: string, send: typeof fetch = fetch,
): Promise<'envoyé' | 'parti' | 'échec'> {
  try {
    const response = await send(device.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await authorize(device.endpoint, keys, contact),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(7 * 86400),
        Urgency: 'normal',
      },
      body: await encrypt(JSON.stringify(message), device),
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return 'envoyé';
    if (response.status === 404 || response.status === 410) return 'parti';
    console.error(`Notification refusée par ${new URL(device.endpoint).host} : ${response.status}`);
  } catch (error) {
    console.error(`Notification non envoyée : ${(error as Error).message}`);
  }
  return 'échec';
}
