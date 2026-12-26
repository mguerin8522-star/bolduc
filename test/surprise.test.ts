import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device, julie: Device;
let marieId: string, item: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  paul = await invite(app, marie, 'Paul');
  julie = await invite(app, marie, 'Julie');
  marieId = await idOf(marie);
  item = await addItem(marie, 'Théière en fonte');
});
after(() => app.stop());

test('réserver ne change rien à ce que voit la personne qui recevra le cadeau', async () => {
  const everything = async () => {
    const replies = await Promise.all(['/home', '/items', '/gifts', `/people/${marieId}`].map((p) => marie.get(p)));
    return replies.map((r) => r.text);
  };
  const beforeReservation = await everything();
  assert.equal((await paul.post(`/items/${item}/reservation`)).status, 200);
  assert.deepEqual(await everything(), beforeReservation);
});

test('les autres voient que le cadeau est pris, et par qui', async () => {
  const [seenByJulie] = (await julie.get(`/people/${marieId}`)).body.items;
  assert.equal(seenByJulie.reservation.mine, false);
  assert.equal(seenByJulie.reservation.by.name, 'Paul');
  const [seenByPaul] = (await paul.get(`/people/${marieId}`)).body.items;
  assert.equal(seenByPaul.reservation.mine, true);
});

test('un cadeau ne peut être réservé que par une seule personne', async () => {
  assert.equal((await julie.post(`/items/${item}/reservation`)).status, 409);
  await julie.del(`/items/${item}/reservation`);
  assert.equal((await paul.get('/gifts')).body.length, 1, "Julie ne peut pas annuler la réservation de Paul");
});

test('deux réservations simultanées : une seule passe', async () => {
  const contested = await addItem(marie, 'Écharpe');
  const statuses = await Promise.all([paul, julie].map(async (p) => (await p.post(`/items/${contested}/reservation`)).status));
  assert.deepEqual(statuses.sort(), [200, 409]);
});

test('on ne peut pas réserver dans sa propre liste, et la réponse ne trahit rien', async () => {
  const free = await addItem(marie, 'Bougie');
  const [onTaken, onFree] = [await marie.post(`/items/${item}/reservation`), await marie.post(`/items/${free}/reservation`)];
  assert.equal(onTaken.status, 404);
  assert.equal(onTaken.text, onFree.text);
});

test("retirer une idée réservée se passe normalement, et la personne qui offre est prévenue", async () => {
  const free = await addItem(marie, 'Livre');
  const [onTaken, onFree] = [await marie.del(`/items/${item}`), await marie.del(`/items/${free}`)];
  assert.equal(onTaken.text, onFree.text);
  const gift = (await paul.get('/gifts')).body.find((g: any) => g.id === item);
  assert.equal(gift.removed, true);

  await marie.post(`/items/${item}/restore`);
  const again = (await paul.get('/gifts')).body.find((g: any) => g.id === item);
  assert.equal(again.removed, false);
});
