import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
// Marie est dans les deux groupes. Paul est en famille, Lina chez les amis.
let marie: Device, paul: Device, lina: Device;
let marieId: string, paulId: string, linaId: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  await marie.post('/groups', { name: 'Amis' });
  paul = await invite(app, marie, 'Paul', 0);
  lina = await invite(app, marie, 'Lina', 1);
  [marieId, paulId, linaId] = await Promise.all([idOf(marie), idOf(paul), idOf(lina)]);
});
after(() => app.stop());

test('une seule liste, visible dans tous ses groupes', async () => {
  await addItem(marie, 'Théière');
  assert.equal((await paul.get(`/people/${marieId}`)).body.items.length, 1);
  assert.equal((await lina.get(`/people/${marieId}`)).body.items.length, 1);
});

test("on ne voit pas les personnes d'un groupe dont on ne fait pas partie", async () => {
  const secret = await addItem(lina, 'Vélo');
  assert.equal((await paul.get(`/people/${linaId}`)).status, 404);
  assert.equal((await paul.post(`/items/${secret}/reservation`)).status, 404);
  assert.deepEqual((await paul.home()).groups.map((g: any) => g.name), ['Famille']);
});

test("une réservation venue d'un autre groupe est visible, mais sans le nom", async () => {
  const [item] = (await lina.get(`/people/${marieId}`)).body.items;
  await lina.post(`/items/${item.id}/reservation`);
  const [seen] = (await paul.get(`/people/${marieId}`)).body.items;
  assert.deepEqual(seen.reservation, { mine: false, shared: false, given: false, by: null, others: [], hidden: 1 });
});

test('seule la personne qui gère le groupe a le lien et les réglages', async () => {
  const [group] = (await paul.home()).groups;
  assert.equal(group.inviteToken, undefined);
  assert.equal((await paul.patch(`/groups/${group.id}`, { name: 'Pris' })).status, 403);
  assert.equal((await paul.post(`/groups/${group.id}/invite`)).status, 403);
  assert.equal((await paul.del(`/groups/${group.id}/members/${marieId}`)).status, 403);
  assert.equal((await lina.del(`/groups/${group.id}/members/${linaId}`)).status, 404);
});

test("renouveler le lien annule l'ancien", async () => {
  const [group] = (await marie.home()).groups;
  await marie.post(`/groups/${group.id}/invite`);
  assert.equal((await app.device().get(`/invites/${group.inviteToken}`)).status, 404);
  const [renewed] = (await marie.home()).groups;
  assert.equal((await app.device().get(`/invites/${renewed.inviteToken}`)).body.groupName, 'Famille');
});

test('une personne déjà inscrite peut rejoindre un second groupe', async () => {
  const friends = (await marie.home()).groups[1];
  assert.equal((await paul.post(`/invites/${friends.inviteToken}/join`)).status, 200);
  assert.equal((await paul.get(`/people/${linaId}`)).status, 200);
  await marie.del(`/groups/${friends.id}/members/${paulId}`);
  assert.equal((await paul.get(`/people/${linaId}`)).status, 404);
});

test('quitter un groupe libère les réservations devenues invisibles', async () => {
  const friends = (await marie.home()).groups[1];
  await lina.del(`/groups/${friends.id}/members/${linaId}`);
  assert.deepEqual((await lina.get('/gifts')).body, []);
  assert.equal((await paul.get(`/people/${marieId}`)).body.items[0].reservation, null);
});

test('un groupe survit au départ de la personne qui le gérait', async () => {
  const [family] = (await marie.home()).groups;
  await marie.del(`/groups/${family.id}/members/${marieId}`);
  const [group] = (await paul.home()).groups;
  assert.equal(group.ownerId, paulId);
  assert.ok(group.inviteToken);
  await paul.del(`/groups/${group.id}/members/${paulId}`);
  assert.equal((await app.device().get(`/invites/${group.inviteToken}`)).status, 404, 'le groupe vide disparaît');
});
