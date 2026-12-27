import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device;

before(async () => {
  app = await startApp({ CODE_SECOURS: 'phrase-de-secours' });
  assert.deepEqual(await app.device().home(), { state: 'setup' });
  marie = await setup(app);
  paul = await invite(app, marie, 'Élodie');
});
after(() => app.stop());

test("l'application ne se configure qu'une fois", async () => {
  const stranger = app.device();
  assert.equal((await stranger.post('/setup', { name: 'Intrus', code: 'intrus99', groupName: 'X' })).status, 409);
  assert.deepEqual(await stranger.home(), { state: 'out' });
});

test('sans session, rien ne sort', async () => {
  for (const path of ['/items', '/gifts', `/people/${await idOf(marie)}`, '/accounts/all']) {
    assert.equal((await app.device().get(path)).status, 401, path);
  }
});

test('se connecter ignore les accents et la casse du prénom, pas ceux du code', async () => {
  assert.equal((await app.device().post('/login', { name: ' elodie ', code: 'sapin24' })).status, 200);
  assert.equal((await app.device().post('/login', { name: 'Élodie', code: 'SAPIN24' })).status, 401);
});

test('un prénom ne peut pas être pris deux fois', async () => {
  await assert.rejects(invite(app, marie, 'ELODIE'), /déjà pris/);
});

test('les codes trop simples sont refusés', async () => {
  const token = (await marie.home()).groups[0].inviteToken;
  for (const code of ['12345', '123456', '000000', 'fedcba']) {
    assert.equal((await app.device().post(`/invites/${token}/register`, { name: 'Léo', code })).status, 400, code);
  }
});

test('les essais répétés sont bloqués, même avec le bon code ensuite', async () => {
  await invite(app, marie, 'Hugo');
  const attacker = app.device();
  const statuses = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    attacker.post('/login', { name: 'Hugo', code: `mauvais${i}` }).then((r) => r.status)));
  assert.equal(statuses.filter((s) => s === 401).length, 8);
  assert.equal(statuses.filter((s) => s === 429).length, 4);
  assert.equal((await app.device().post('/login', { name: 'Hugo', code: 'sapin24' })).status, 429);
});

test("les écritures venues d'un autre site sont refusées", async () => {
  assert.equal((await marie.post('/items', { title: 'Piège' }, { origin: 'https://ailleurs.test' })).status, 403);
});

test('changer son code déconnecte les autres appareils', async () => {
  const phone = app.device();
  await phone.post('/login', { name: 'Élodie', code: 'sapin24' });
  assert.equal((await paul.post('/me/code', { current: 'faux-code', next: 'nouveau7' })).status, 400);
  assert.equal((await paul.post('/me/code', { current: 'sapin24', next: 'nouveau7' })).status, 200);
  assert.equal((await phone.home()).state, 'out');
  assert.equal((await paul.home()).state, 'in');
});

test("l'administratrice envoie un lien pour choisir un nouveau code, utilisable une fois", async () => {
  const paulId = await idOf(paul);
  assert.equal((await paul.post(`/accounts/${paulId}/reset`)).status, 403);
  const { token } = (await marie.post(`/accounts/${paulId}/reset`)).body;
  const phone = app.device();
  assert.equal((await phone.get(`/resets/${token}`)).body.name, 'Élodie');
  assert.equal((await phone.post(`/resets/${token}`, { code: 'encore88' })).status, 200);
  assert.equal((await phone.home()).me.name, 'Élodie');
  assert.equal((await app.device().post(`/resets/${token}`, { code: 'encore99' })).status, 404);
  assert.equal((await app.device().post('/login', { name: 'Élodie', code: 'encore88' })).status, 200);
});

test("le code de secours n'ouvre que le compte administrateur", async () => {
  assert.equal((await app.device().post('/login', { name: 'Marie', code: 'phrase-de-secours' })).status, 200);
  assert.equal((await app.device().post('/login', { name: 'Élodie', code: 'phrase-de-secours' })).status, 401);
});

test('supprimer un compte retire ses idées et ses réservations', async () => {
  const leo = await invite(app, marie, 'Léo');
  const leoId = await idOf(leo);
  const wish = await addItem(marie, 'Lampe');
  await leo.post(`/items/${wish}/reservation`);
  assert.equal((await marie.del(`/accounts/${leoId}`)).status, 200);
  assert.equal((await leo.home()).state, 'out');
  assert.equal((await marie.get(`/people/${leoId}`)).status, 404);
  const elodie = app.device();
  await elodie.post('/login', { name: 'Élodie', code: 'encore88' });
  const seen = (await elodie.get(`/people/${await idOf(marie)}`)).body.items.find((i: any) => i.id === wish);
  assert.equal(seen.reservation, null);
});

test('les idées sont nettoyées et vérifiées', async () => {
  const id = await addItem(marie, '  Livre   de cuisine ', { url: 'www.librairie.fr/livre', price: '24,90 €', note: 'Broché' });
  const item = (await marie.get('/items')).body.find((i: any) => i.id === id);
  assert.deepEqual(item, { id, title: 'Livre de cuisine', url: 'https://www.librairie.fr/livre', priceCents: 2490, note: 'Broché', favorite: false, photo: null, received: false, groups: null });
  for (const bad of [{ title: '' }, { title: 'x', url: 'javascript:alert(1)' }, { title: 'x', url: 'pas un lien' }, { title: 'x', price: 'cher' }]) {
    assert.equal((await marie.post('/items', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await paul.patch(`/items/${id}`, { title: 'Volé' })).status, 401);
});

test("l'anniversaire doit exister", async () => {
  const profile = { name: 'Marie', paper: 2 };
  assert.equal((await marie.patch('/me', { ...profile, birthday: '02-29' })).status, 200);
  assert.equal((await marie.patch('/me', { ...profile, birthday: '02-30' })).status, 400);
  assert.equal((await marie.home()).me.birthday, '02-29');
});

test('les données et les sessions survivent à un redémarrage', async () => {
  const before = await marie.get('/home');
  await app.restart();
  assert.equal((await marie.get('/home')).text, before.text);
});
