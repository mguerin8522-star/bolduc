import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

/** Marie est dans Famille (avec Paul) et Amis (avec Lina). Zoé est dans les deux. */
let app: App;
let marie: Device, paul: Device, lina: Device, zoe: Device;
let marieId: string, family: string, friends: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  await marie.post('/groups', { name: 'Amis' });
  paul = await invite(app, marie, 'Paul', 0);
  lina = await invite(app, marie, 'Lina', 1);
  zoe = await invite(app, marie, 'Zoé', 0);
  const { groups } = await marie.home();
  [family, friends] = groups.map((g: any) => g.id);
  await zoe.post(`/invites/${groups[1].inviteToken}/join`);
  marieId = await idOf(marie);
});
after(() => app.stop());

const titles = async (device: Device) => (await device.get(`/people/${marieId}`)).body.items.map((i: any) => i.title);
const row = async (device: Device) => (await device.home()).groups[0].members.find((m: any) => m.id === marieId);
const mine = async (id: string) => (await marie.get('/items')).body.find((i: any) => i.id === id);
const giftOf = async (device: Device, id: string) => (await device.get('/gifts')).body.find((g: any) => g.id === id);
const edit = (id: string, title: string, groups?: unknown, extra = {}) => marie.patch(`/items/${id}`, { title, groups, ...extra });

test('sans rien choisir, une idée est visible dans tous les groupes', async () => {
  const id = await addItem(marie, 'Livre');
  assert.equal((await mine(id)).groups, null);
  for (const device of [paul, lina, zoe]) assert.deepEqual(await titles(device), ['Livre']);
  await marie.del(`/items/${id}`);
});

test("une idée réservée à un groupe n'existe pas pour les autres", async () => {
  const secret = await addItem(marie, 'Secret de famille', { groups: [family] });
  assert.deepEqual((await mine(secret)).groups, [family]);
  assert.deepEqual(await titles(paul), ['Secret de famille']);
  assert.deepEqual(await titles(zoe), ['Secret de famille'], 'il suffit d\'un groupe commun');
  assert.deepEqual(await titles(lina), []);

  // Ni son titre, ni son existence, par aucun chemin.
  const everything = (await Promise.all(['/home', '/gifts', `/people/${marieId}`].map((p) => lina.get(p)))).map((r) => r.text).join();
  assert.equal(everything.includes('Secret'), false);
  assert.equal((await row(lina)).ideas, 0);
  assert.equal((await row(paul)).ideas, 1);
  const [onSecret, onNothing] = [await lina.post(`/items/${secret}/reservation`), await lina.post('/items/inconnu/reservation')];
  assert.equal(onSecret.status, 404);
  assert.equal(onSecret.text, onNothing.text);
  await marie.del(`/items/${secret}`);
});

test('choisir des groupes : contrôles, et « tous » vaut aussi pour les prochains', async () => {
  assert.equal((await marie.post('/items', { title: 'A', groups: [] })).status, 400);
  assert.equal((await marie.post('/items', { title: 'A', groups: ['inconnu'] })).status, 400);
  assert.equal((await marie.post('/items', { title: 'A', groups: 'tous' })).status, 400);
  assert.equal((await marie.get('/items')).body.length, 0, 'une demande refusée n\'ajoute rien');

  const all = await addItem(marie, 'Partout', { groups: [family, friends] });
  const one = await addItem(marie, 'Famille seulement', { groups: [family] });
  assert.equal((await mine(all)).groups, null);
  await marie.post('/groups', { name: 'Collègues' });
  const tom = await invite(app, marie, 'Tom', 2);
  assert.deepEqual(await titles(tom), ['Partout']);

  await edit(one, 'Famille seulement', undefined, { note: 'Précision' });
  assert.deepEqual((await mine(one)).groups, [family], 'modifier le reste ne change pas la visibilité');
  await edit(one, 'Famille seulement', null);
  assert.deepEqual((await titles(tom)).length, 2);
  for (const id of [all, one]) await marie.del(`/items/${id}`);
});

test("restreindre une idée déjà réservée prévient qui l'offre, sans libérer le cadeau ni rien dire à Marie", async () => {
  const [taken, free] = [await addItem(marie, 'Vélo', { note: 'Rouge' }), await addItem(marie, 'Lampe', { note: 'Rouge' })];
  await lina.post(`/items/${taken}/reservation`);
  const [onTaken, onFree] = [await edit(taken, 'Vélo', [family], { note: 'Rouge' }), await edit(free, 'Lampe', [family], { note: 'Rouge' })];
  assert.equal(onTaken.text, onFree.text);

  assert.equal((await lina.home()).alerts, 1);
  const gift = await giftOf(lina, taken);
  assert.deepEqual([gift.removed, gift.unseen, gift.before], [true, true, null]);
  const forPaul = (await paul.get(`/people/${marieId}`)).body.items.find((i: any) => i.id === taken);
  assert.deepEqual([forPaul.reservation.by, forPaul.reservation.hidden], [null, 1], 'toujours pris pour la famille');

  // La suite des changements ne regarde plus Lina, même après « J'ai vu ».
  await edit(taken, 'Vélo électrique', undefined, { note: 'Pour les trajets avec Paul' });
  assert.equal((await giftOf(lina, taken)).title, 'Vélo');
  assert.equal((await lina.post(`/items/${taken}/reservation/seen`)).status, 200);
  assert.equal((await lina.home()).alerts, 0);
  assert.equal((await lina.get('/gifts')).text.includes('électrique'), false);

  // De nouveau visible, puis restreinte encore : il faut le signaler à nouveau.
  await edit(taken, 'Vélo', null, { note: 'Rouge' });
  assert.deepEqual([(await giftOf(lina, taken)).removed, (await lina.home()).alerts], [false, 0]);
  await edit(taken, 'Vélo', [family], { note: 'Rouge' });
  assert.equal((await lina.home()).alerts, 1);

  assert.equal((await lina.post(`/items/${taken}/reservation/given`)).status, 200);
  assert.equal((await lina.home()).alerts, 0);
  for (const id of [taken, free]) await marie.del(`/items/${id}`);
});

test('quitter un groupe libère les idées que seul ce groupe rendait visibles', async () => {
  const [onlyFriends, both] = [await addItem(marie, 'Pour les amis', { groups: [friends] }), await addItem(marie, 'Pour tous')];
  for (const id of [onlyFriends, both]) assert.equal((await zoe.post(`/items/${id}/reservation`)).status, 200);
  await zoe.del(`/groups/${friends}/members/${await idOf(zoe)}`);
  assert.deepEqual((await zoe.get('/gifts')).body.map((g: any) => g.title), ['Pour tous']);
  assert.equal((await lina.get(`/people/${marieId}`)).body.items.find((i: any) => i.id === onlyFriends).reservation, null);

  // Marie quitte à son tour : son idée n'est plus visible par personne, et elle le voit.
  await marie.del(`/groups/${friends}/members/${marieId}`);
  assert.deepEqual((await mine(onlyFriends)).groups, []);
  assert.deepEqual(await titles(paul), ['Pour tous']);
});
