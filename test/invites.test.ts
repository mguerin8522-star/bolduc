import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  paul = await invite(app, marie, 'Paul');
});
after(() => app.stop());

const siteToken = async () => (await marie.get('/accounts/invite')).body.token as string | null;

test("le lien sans groupe n'existe pas tant qu'il n'est pas créé, et reste réservé à l'administration", async () => {
  assert.equal(await siteToken(), null);
  for (const guess of ['null', 'undefined', 'invite']) assert.equal((await app.device().get(`/invites/${guess}`)).status, 404);
  assert.equal((await paul.get('/accounts/invite')).status, 403);
  assert.equal((await paul.post('/accounts/invite')).status, 403);
  assert.equal((await app.device().post('/accounts/invite')).status, 401);
  assert.equal(await siteToken(), null);
});

test('par le lien sans groupe, on arrive sans voir personne ni être vu', async () => {
  await marie.post('/accounts/invite');
  const token = await siteToken();
  const lina = app.device();
  assert.deepEqual((await lina.get(`/invites/${token}`)).body, { id: null, groupName: null, ownerName: 'Marie' });
  assert.equal((await lina.post(`/invites/${token}/register`, { name: 'Lina', code: 'sapin24' })).status, 200);
  const home = await lina.home();
  assert.deepEqual([home.state, home.me.isAdmin, home.groups], ['in', false, []]);
  await addItem(lina, 'Livre');
  assert.equal((await lina.get(`/people/${await idOf(marie)}`)).status, 404);
  assert.equal((await marie.get(`/people/${await idOf(lina)}`)).status, 404);
  assert.equal((await marie.get('/home')).text.includes('Lina'), false);

  // Elle crée son groupe et y invite qui elle veut.
  await lina.post('/groups', { name: 'Amis de Lina' });
  const zoe = await invite(app, lina, 'Zoé');
  assert.equal((await zoe.get(`/people/${await idOf(lina)}`)).body.items.length, 1);
});

test('un compte existant qui ouvre le lien sans groupe ne change rien', async () => {
  const before = (await paul.get('/home')).text;
  assert.equal((await paul.post(`/invites/${await siteToken()}/join`)).status, 200);
  assert.equal((await paul.get('/home')).text, before);
});

test("changer le lien sans groupe annule l'ancien, pas ceux des groupes", async () => {
  const old = await siteToken();
  await marie.post('/accounts/invite');
  assert.notEqual(await siteToken(), old);
  assert.equal((await app.device().post(`/invites/${old}/register`, { name: 'Tom', code: 'sapin24' })).status, 404);
  assert.equal((await app.device().get(`/invites/${(await marie.home()).groups[0].inviteToken}`)).body.groupName, 'Famille');
});
