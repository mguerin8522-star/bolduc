import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device, julie: Device, lina: Device;
let marieId: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  paul = await invite(app, marie, 'Paul');
  julie = await invite(app, marie, 'Julie');
  await marie.post('/groups', { name: 'Amis' });
  lina = await invite(app, marie, 'Lina', 1);
  marieId = await idOf(marie);
});
after(() => app.stop());

const seenOn = async (device: Device, id: string) =>
  (await device.get(`/people/${marieId}`)).body.items.find((i: any) => i.id === id);
const giftOf = async (device: Device, id: string) => (await device.get('/gifts')).body.find((g: any) => g.id === id);
const alerts = async (device: Device) => (await device.home()).alerts;

test('rien de ce que font les autres ne transparaît chez la personne qui reçoit', async () => {
  const id = await addItem(marie, 'Lampe', { price: '80' });
  const everything = async () =>
    (await Promise.all(['/home', '/items', '/gifts', `/people/${marieId}`].map((p) => marie.get(p)))).map((r) => r.text);
  const before = await everything();
  await paul.post(`/items/${id}/reservation`, { shared: true });
  assert.deepEqual(await everything(), before);
  await julie.post(`/items/${id}/reservation`, { shared: true });
  assert.deepEqual(await everything(), before);
  await paul.post(`/items/${id}/reservation/given`);
  assert.deepEqual(await everything(), before);
  for (const path of ['given', 'seen']) {
    const free = await addItem(marie, 'Libre');
    const [onTaken, onFree] = [await marie.post(`/items/${id}/reservation/${path}`), await marie.post(`/items/${free}/reservation/${path}`)];
    assert.equal(onTaken.status, 404);
    assert.equal(onTaken.text, onFree.text);
    await marie.del(`/items/${free}`);
  }
});

test('à plusieurs : chacun participe, et les inconnus restent sans nom', async () => {
  const id = await addItem(marie, 'Montre', { price: '900' });
  assert.equal((await paul.post(`/items/${id}/reservation`, { shared: true })).status, 200);
  assert.equal((await julie.post(`/items/${id}/reservation`)).status, 409, 'on ne prend pas seul un cadeau ouvert à plusieurs');
  assert.equal((await julie.post(`/items/${id}/reservation`, { shared: true })).status, 200);
  assert.equal((await lina.post(`/items/${id}/reservation`, { shared: true })).status, 200);
  const { reservation } = await seenOn(paul, id);
  assert.deepEqual([reservation.mine, reservation.shared, reservation.others, reservation.hidden], [true, true, ['Julie'], 1]);
  const forLina = (await seenOn(lina, id)).reservation;
  assert.deepEqual([forLina.others, forLina.hidden], [[], 2]);
  assert.equal((await lina.get('/gifts')).text.includes('Paul'), false);

  // Avec les autres déjà là, personne ne peut reprendre le cadeau pour soi seul.
  assert.equal((await paul.post(`/items/${id}/reservation`)).status, 409);
  await paul.del(`/items/${id}/reservation`);
  assert.deepEqual((await seenOn(julie, id)).reservation.mine, true);
});

test('un cadeau réservé seul peut être ouvert aux autres, mais seulement par qui l\'offre', async () => {
  const id = await addItem(marie, 'Vélo');
  await paul.post(`/items/${id}/reservation`);
  assert.equal((await julie.post(`/items/${id}/reservation`, { shared: true })).status, 409);
  assert.equal((await paul.post(`/items/${id}/reservation`, { shared: true })).status, 200);
  assert.equal((await julie.post(`/items/${id}/reservation`, { shared: true })).status, 200);
});

test('le nombre d\'idées libres reste juste quand plusieurs participent', async () => {
  const members = (await paul.home()).groups[0].members;
  const items = (await paul.get(`/people/${marieId}`)).body.items;
  const row = members.find((m: any) => m.id === marieId);
  assert.equal(row.ideas, items.length);
  assert.equal(row.free, items.filter((i: any) => !i.reservation).length);
});

test('modifier une idée réservée prévient qui l\'offre, jusqu\'à ce que ce soit vu', async () => {
  const id = await addItem(marie, 'Pull', { price: '40', note: 'Taille M' });
  await paul.post(`/items/${id}/reservation`);
  const start = await alerts(paul);
  assert.equal((await giftOf(paul, id)).before, null);

  await marie.patch(`/items/${id}`, { title: 'Pull', price: '40', note: 'Taille M' });
  assert.equal(await alerts(paul), start, 'enregistrer sans rien changer ne prévient personne');

  await marie.patch(`/items/${id}`, { title: 'Pull', price: '40', note: 'Taille L' });
  const gift = await giftOf(paul, id);
  assert.deepEqual([gift.before.note, gift.note, gift.unseen], ['Taille M', 'Taille L', true]);
  assert.equal(await alerts(paul), start + 1);

  await paul.post(`/items/${id}/reservation/seen`);
  assert.equal((await giftOf(paul, id)).before, null);
  assert.equal(await alerts(paul), start);

  await marie.del(`/items/${id}`);
  assert.equal(await alerts(paul), start + 1);
  await paul.post(`/items/${id}/reservation/seen`);
  const removed = await giftOf(paul, id);
  assert.deepEqual([removed.removed, removed.unseen], [true, false]);
});

test('offert : le cadeau reste pris, sans plus rien signaler', async () => {
  const id = await addItem(marie, 'Livre');
  await paul.post(`/items/${id}/reservation`, { shared: true });
  await julie.post(`/items/${id}/reservation`, { shared: true });
  assert.equal((await lina.post(`/items/${id}/reservation/given`)).status, 404);
  assert.equal((await paul.post(`/items/${id}/reservation/given`)).status, 200);
  assert.equal((await giftOf(julie, id)).reservation.given, true, 'offert pour tous les participants');
  assert.equal((await lina.post(`/items/${id}/reservation`, { shared: true })).status, 409);
  await marie.del(`/items/${id}`);
  assert.equal((await giftOf(paul, id)).unseen, false);
  await julie.del(`/items/${id}/reservation/given`);
  assert.equal((await giftOf(paul, id)).reservation.given, false);
});

test('reçu : l\'idée quitte la liste, et la réponse ne trahit rien', async () => {
  const taken = await addItem(marie, 'Bougie');
  const free = await addItem(marie, 'Vase');
  await paul.post(`/items/${taken}/reservation`);
  const [onTaken, onFree] = [await marie.post(`/items/${taken}/received`), await marie.post(`/items/${free}/received`)];
  assert.equal(onTaken.text, onFree.text);
  assert.equal(await seenOn(julie, taken), undefined);
  assert.equal((await julie.post(`/items/${free}/reservation`)).status, 409);
  assert.equal((await giftOf(paul, taken)).received, true);
  assert.equal((await marie.get('/items')).body.find((i: any) => i.id === taken).received, true);
  assert.equal((await paul.post(`/items/${taken}/received`)).status, 404);
  await marie.del(`/items/${taken}/received`);
  assert.equal((await seenOn(julie, taken)).reservation.by.name, 'Paul');
});

test('quitter le groupe libère ce qui reste à offrir, pas ce qui est déjà offert', async () => {
  const given = await addItem(marie, 'Offert');
  const pending = await addItem(marie, 'Pas encore');
  await julie.post(`/items/${given}/reservation`);
  await julie.post(`/items/${given}/reservation/given`);
  await julie.post(`/items/${pending}/reservation`);
  const [group] = (await julie.home()).groups;
  await julie.del(`/groups/${group.id}/members/${await idOf(julie)}`);
  assert.equal((await seenOn(paul, given)).reservation.given, true);
  assert.equal((await seenOn(paul, pending)).reservation, null);
  assert.deepEqual((await julie.get('/gifts')).body, []);
});
