/// <reference types="@cloudflare/workers-types" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorize, createPushKeys, encrypt, sendPush } from '../worker/push.ts';
import { fromBase64Url, toBase64Url } from '../worker/security.ts';

/** L'exemple officiel, RFC 8291, annexe A. */
const RFC = {
  message: 'When I grow up, I want to be a watermelon',
  device: {
    endpoint: 'https://fcm.googleapis.com/fcm/send/essai',
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  },
  publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  result: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const point = fromBase64Url(RFC.publicKey);
const publicJwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)) };

test("le chiffrement donne exactement le résultat de l'exemple officiel", async () => {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = {
    publicKey: await crypto.subtle.importKey('jwk', publicJwk, curve, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { ...publicJwk, d: RFC.privateKey }, curve, true, ['deriveBits']),
  } as CryptoKeyPair;
  assert.equal(toBase64Url(await encrypt(RFC.message, RFC.device, { pair, salt: fromBase64Url(RFC.salt) })), RFC.result);
  assert.notEqual(toBase64Url(await encrypt(RFC.message, RFC.device)), toBase64Url(await encrypt(RFC.message, RFC.device)), 'une clé neuve à chaque envoi');
});

test("chaque envoi est signé pour le bon service, avec la clé de l'application", async () => {
  const keys = await createPushKeys();
  const now = Date.UTC(2026, 11, 27);
  const [, token, key] = (await authorize(RFC.device.endpoint, keys, 'https://chutcadeau.test', now)).match(/^vapid t=(.+), k=(.+)$/)!;
  assert.equal(key, keys.publicKey);
  const [head, claims, signature] = token.split('.');
  assert.deepEqual(JSON.parse(atob(claims.replaceAll('-', '+').replaceAll('_', '/'))), {
    aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'https://chutcadeau.test',
  });
  const verifier = await crypto.subtle.importKey('raw', fromBase64Url(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`)), true);
});

test('un appareil disparu est distingué d\'une panne passagère', async () => {
  const keys = await createPushKeys();
  const message = { title: 'a', body: 'b', url: '/', tag: 'c' };
  const answer = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
  const send = (fake: typeof fetch) => sendPush(RFC.device, message, keys, 'https://chutcadeau.test', fake);
  assert.equal(await send(answer(201)), 'envoyé');
  assert.equal(await send(answer(410)), 'parti');
  assert.equal(await send(answer(404)), 'parti');
  assert.equal(await send(answer(500)), 'échec');
  assert.equal(await send((async () => { throw new Error('réseau'); }) as unknown as typeof fetch), 'échec');
});
