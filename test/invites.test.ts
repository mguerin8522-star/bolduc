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

test("le lien d'un groupe ne se voit qu'avec l'autorisation de la personne qui le gère", async () => {
  const julie = await invite(app, marie, 'Julie');
  const [group] = (await marie.home()).groups;
  const [paulId, julieId] = [await idOf(paul), await idOf(julie)];
  const path = `/groups/${group.id}/members/${paulId}`;
  const tokenFor = async (device: Device) => (await device.home()).groups[0].inviteToken;
  const allowed = async () => (await julie.home()).groups[0].members.filter((m: any) => m.canInvite).map((m: any) => m.name);

  assert.equal(await tokenFor(paul), undefined);
  assert.deepEqual(await allowed(), ['Marie']);
  assert.equal((await paul.patch(path, { canInvite: true })).status, 403, "on ne s'autorise pas soi-même");
  assert.equal((await marie.patch(path, { canInvite: 'oui' })).status, 400);
  assert.equal((await marie.patch(`/groups/${group.id}/members/inconnu`, { canInvite: true })).status, 404);

  assert.equal((await marie.patch(path, { canInvite: true })).status, 200);
  assert.equal(await tokenFor(paul), group.inviteToken);
  assert.equal(await tokenFor(julie), undefined, 'les autres membres ne voient toujours rien');
  assert.deepEqual(await allowed(), ['Marie', 'Paul']);

  // Inviter ne donne aucun autre pouvoir sur le groupe.
  assert.equal((await paul.post(`/groups/${group.id}/invite`)).status, 403);
  assert.equal((await paul.patch(`/groups/${group.id}`, { name: 'Pris' })).status, 403);
  assert.equal((await paul.patch(`/groups/${group.id}/members/${julieId}`, { canInvite: true })).status, 403);
  assert.equal((await paul.del(`/groups/${group.id}/members/${julieId}`)).status, 403);

  // Un nouveau lien parvient aussi aux personnes autorisées.
  await marie.post(`/groups/${group.id}/invite`);
  const renewed = await tokenFor(marie);
  assert.notEqual(renewed, group.inviteToken);
  assert.equal(await tokenFor(paul), renewed);

  await marie.patch(path, { canInvite: false });
  assert.equal(await tokenFor(paul), undefined);
});

test("quitter puis rejoindre un groupe ne rend pas l'autorisation d'inviter", async () => {
  const [group] = (await marie.home()).groups;
  const paulId = await idOf(paul);
  await marie.patch(`/groups/${group.id}/members/${paulId}`, { canInvite: true });
  await paul.del(`/groups/${group.id}/members/${paulId}`);
  await paul.post(`/invites/${group.inviteToken}/join`);
  assert.equal((await paul.home()).groups.find((g: any) => g.id === group.id).inviteToken, undefined);
});
