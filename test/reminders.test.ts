/// <reference types="@cloudflare/workers-types" />
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApi } from '../worker/api.ts';
import { migrate } from '../worker/schema.ts';
import { fromBase64Url } from '../worker/security.ts';

/** Le serveur, dans une base en mémoire et sans internet : les notifications sont interceptées puis déchiffrées. */
const P256DH = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg';
const point = Buffer.from(P256DH, 'base64url');
const JWK = { kty: 'EC', crv: 'P-256', d: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };

async function decrypt(body: Uint8Array<ArrayBuffer>) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const [salt, theirs, sealed] = [body.slice(0, 16), body.slice(21, 86), body.slice(86)];
  const secret = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) } as never, await crypto.subtle.importKey('jwk', JWK, curve, false, ['deriveBits']), 256);
  const hkdf = async (key: BufferSource, from: BufferSource, info: Uint8Array, size: number) =>
    crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: from, info: new Uint8Array(info) } as never, await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']), size * 8);
  const main = await hkdf(secret, fromBase64Url(AUTH), Buffer.concat([Buffer.from('WebPush: info\0'), point, theirs]), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(main, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const iv = await hkdf(main, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  return JSON.parse(Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed)).subarray(0, -1).toString());
}

function start() {
  const db = new DatabaseSync(':memory:');
  const storage = {
    sql: {
      exec(query: string, ...values: any[]) {
        const bound = values.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value));
        if (/^\s*(SELECT|WITH)/i.test(query)) {
          const rows = db.prepare(query).all(...bound);
          return { toArray: () => rows, rowsWritten: 0 };
        }
        if (!bound.length) db.exec(query);
        else return { toArray: () => [], rowsWritten: Number(db.prepare(query).run(...bound).changes) };
        return { toArray: () => [], rowsWritten: 0 };
      },
    },
    transactionSync: <T>(action: () => T) => action(),
  } as unknown as DurableObjectStorage;
  migrate(storage);
  const received: { device: string; message: any }[] = [];
  const web = (async (address: string, init: { body: Uint8Array<ArrayBuffer> }) => {
    received.push({ device: address.split('/').at(-1)!, message: await decrypt(init.body) });
    return new Response(null, { status: 201 });
  }) as unknown as typeof fetch;
  const { app, remindBirthdays } = createApi(storage, undefined, web);

  function device() {
    let cookie = '';
    return async (method: string, path: string, body?: unknown) => {
      const response = await app.request(`https://bolduc.test/api${path}`, {
        method, headers: { cookie, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return (await response.json()) as any;
    };
  }
  return { device, received, remindBirthdays };
}

async function family() {
  const server = start();
  const marie = server.device();
  await marie('POST', '/setup', { name: 'Marie', code: 'sapin24', groupName: 'Famille' });
  const { inviteToken, id: group } = (await marie('GET', '/home')).groups[0];
  const join = async (name: string, birthday: string) => {
    const call = server.device();
    await call('POST', `/invites/${inviteToken}/register`, { name, code: 'sapin24' });
    await call('PATCH', '/me', { name, birthday, paper: 0 });
    return call;
  };
  const listen = async (call: typeof marie, name: string, reminders = true) => {
    await call('POST', '/push/devices', { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: P256DH, auth: AUTH } });
    await call('PATCH', '/me/reminders', { on: reminders });
  };
  return { ...server, marie, group, join, listen };
}

test('deux semaines puis trois jours avant, une seule fois par jour, et seulement qui le veut', async () => {
  const { marie, join, listen, received, remindBirthdays } = await family();
  const oceane = await join('Océane', '01-10');
  const paul = await join('Paul', '');
  await listen(marie, 'marie');
  await listen(paul, 'paul', false);
  await listen(oceane, 'oceane');
  await oceane('POST', '/items', { title: 'Livre' });

  assert.equal(await remindBirthdays(Date.UTC(2026, 11, 26, 8)), 0);
  assert.equal(await remindBirthdays(Date.UTC(2026, 11, 27, 8)), 1);
  assert.equal(await remindBirthdays(Date.UTC(2026, 11, 27, 9)), 0, 'pas deux fois le même jour');
  assert.deepEqual(received.map(({ device, message }) => [device, message.title, message.body]),
    [['marie', "Anniversaire d'Océane dans 2 semaines", 'Il reste 1 idée libre dans sa liste.']]);

  const id = (await oceane('GET', '/home')).me.id;
  const [item] = (await marie('GET', `/people/${id}`)).items;
  await marie('POST', `/items/${item.id}/reservation`);
  assert.equal(await remindBirthdays(Date.UTC(2027, 0, 7, 8)), 1);
  assert.deepEqual([received[1].message.title, received[1].message.body, received[1].message.url],
    ["Anniversaire d'Océane dans 3 jours", 'Tu as déjà réservé un cadeau.', `/listes/${id}`]);
});

test("un 29 février se rappelle aussi les années sans 29 ; un parent n'est pas prévenu pour son enfant", async () => {
  const { marie, group, join, listen, received, remindBirthdays } = await family();
  const paul = await join('Paul', '');
  await listen(marie, 'marie');
  await listen(paul, 'paul');
  await paul('POST', '/children', { name: 'Léo', birthday: '02-29', groups: [group] });
  assert.equal(await remindBirthdays(Date.UTC(2027, 1, 14, 8)), 1);
  assert.deepEqual([received[0].device, received[0].message.title], ['marie', 'Anniversaire de Léo dans 2 semaines']);
  assert.equal(await remindBirthdays(Date.UTC(2028, 1, 14, 8)), 0);
  assert.equal(await remindBirthdays(Date.UTC(2028, 1, 15, 8)), 1);
});

test("une demande d'idées pour un enfant prévient son parent, avec le bon texte", async () => {
  const { marie, group, join, listen, received } = await family();
  const paul = await join('Paul', '');
  await listen(paul, 'paul', false);
  const { id } = await paul('POST', '/children', { name: 'Léo', groups: [group] });
  assert.deepEqual(await marie('POST', `/people/${id}/ask`), { notified: true });
  assert.deepEqual([received[0].device, received[0].message.title, received[0].message.url], ['paul', 'Marie aimerait des idées pour Léo', `/listes/${id}`]);
});

test("ajouter une idée prévient ceux qui l'attendaient, une seule fois", async () => {
  const { marie, group, join, listen, received } = await family();
  const [paul, zoe] = [await join('Paul', ''), await join('Zoé', '')];
  await listen(marie, 'marie', false);
  await listen(zoe, 'zoe', false);
  const ids = { paul: (await paul('GET', '/home')).me.id, leo: (await paul('POST', '/children', { name: 'Léo', groups: [group] })).id };
  await marie('POST', `/people/${ids.paul}/ask`);
  await marie('POST', `/people/${ids.leo}/ask`);
  await paul('POST', '/items', { title: 'Bonnet' });
  await paul('POST', '/items', { title: 'Gants' });
  await paul('POST', '/items', { title: 'Puzzle', pour: ids.leo });
  // Les envois partent après la réponse.
  for (let i = 0; i < 100 && received.length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(received.map(({ device, message }) => [device, message.title, message.body, message.url]).sort(), [
    ['marie', 'Paul a ajouté une idée pour Léo', 'Tu attendais des idées : « Puzzle ».', `/listes/${ids.leo}`],
    ['marie', 'Paul a ajouté une idée à sa liste', 'Tu attendais des idées : « Bonnet ».', `/listes/${ids.paul}`],
  ].sort());
});
