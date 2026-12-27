import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, CODE, type Device, addItem, idOf, invite, setup, signUp, startApp } from './helpers.ts';

/** Marie ouvre sa liste par un lien. Paul est dans son groupe ; Lina a un compte sans la connaître ; Jeanne n'a pas de compte. */
let app: App;
let marie: Device, paul: Device, lina: Device, jeanne: Device;
let marieId: string, link: string, scarf: string, secret: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  await marie.post('/groups', { name: 'Amis' });
  paul = await invite(app, marie, 'Paul');
  lina = await signUp(app, 'Lina');
  jeanne = app.device();
  marieId = await idOf(marie);
  scarf = await addItem(marie, 'Écharpe', { price: '30' });
  secret = await addItem(marie, 'Seulement pour les amis', { groups: [(await marie.home()).groups[1].id] });
  await marie.patch('/me', { name: 'Marie', birthday: '05-04', paper: 1 });
});
after(() => app.stop());

const states = async (device: Device) => (await device.get(`/shared/${link}/states`)).body;
const seenByPaul = async (id: string) => (await paul.get(`/people/${marieId}`)).body.items.find((i: any) => i.id === id).reservation;

test("aucun lien n'existe tant qu'on ne l'a pas demandé", async () => {
  assert.equal((await marie.home()).me.shareToken, null);
  for (const guess of ['null', 'undefined', marieId]) assert.equal((await jeanne.get(`/shared/${guess}`)).status, 404);
  await marie.post('/share', { on: true });
  link = (await marie.home()).me.shareToken;
  assert.match(link, /^[\w-]{22}$/);
});

test('le lien montre les idées visibles partout, et rien de plus', async () => {
  const { status, body, text } = await jeanne.get(`/shared/${link}`);
  assert.equal(status, 200);
  assert.deepEqual([body.name, body.you, body.guest, body.items.map((i: any) => i.title)], ['Marie', 'visitor', null, ['Écharpe']]);
  assert.equal(/amis|05-04|exemple\.fr|Paul/i.test(text) || text.includes(marieId), false, 'ni groupe, ni anniversaire, ni adresse');
  assert.equal((await jeanne.home()).state, 'out');
});

test("un visiteur réserve avec son prénom ; les proches le voient, la personne concernée jamais", async () => {
  const [home, list] = [(await marie.get('/home')).text, (await marie.get('/items')).text];
  assert.equal((await jeanne.post(`/shared/${link}/items/${scarf}/reservation`, { name: ' ' })).status, 400);
  assert.equal((await jeanne.post(`/shared/${link}/items/${secret}/reservation`, { name: 'Jeanne' })).status, 409);
  assert.equal((await jeanne.post(`/shared/${link}/items/${scarf}/reservation`, { name: 'Mamie Jeanne' })).status, 200);
  assert.deepEqual(await states(jeanne), [{ id: scarf, title: 'Écharpe', state: 'mine', gone: false }]);
  assert.equal((await seenByPaul(scarf)).by.name, 'Mamie Jeanne');

  assert.equal((await marie.get(`/shared/${link}/states`)).status, 403);
  assert.deepEqual([(await marie.get('/home')).text, (await marie.get('/items')).text], [home, list], 'rien ne change pour Marie');
  assert.equal(JSON.stringify((await marie.get(`/shared/${link}`)).body).includes('Jeanne'), false);
});

test('un autre visiteur voit que c\'est pris, sans savoir par qui', async () => {
  const other = app.device();
  const reply = await other.get(`/shared/${link}/states`);
  assert.deepEqual(reply.body, [{ id: scarf, title: 'Écharpe', state: 'taken', gone: false }]);
  assert.equal((await other.post(`/shared/${link}/items/${scarf}/reservation`, { name: 'Luc' })).status, 409);
  assert.equal((await other.home()).state, 'out');
  await other.del(`/shared/${link}/items/${scarf}/reservation`);
  assert.ok(await seenByPaul(scarf), "on n'annule que ses propres réservations");
});

test("un visiteur n'a accès à rien d'autre", async () => {
  for (const path of ['/items', '/gifts', `/people/${marieId}`, '/blocks', '/push/key', `/items/${scarf}/photo`]) assert.equal((await jeanne.get(path)).status, 401, path);
  assert.equal((await jeanne.post('/groups', { name: 'x' })).status, 401);
  assert.equal((await jeanne.post(`/items/${scarf}/reservation`)).status, 401);
});

test('avec un compte, la liste rejoint les siennes, sans ouvrir le reste', async () => {
  assert.equal((await lina.get(`/shared/${link}`)).body.you, 'account');
  assert.deepEqual((await lina.post(`/shared/${link}/follow`)).body, { id: marieId });
  assert.deepEqual((await lina.home()).followed, [{ id: marieId, name: 'Marie', paper: 1, managedBy: null, ideas: 1, free: 0 }]);
  const seen = (await lina.get(`/people/${marieId}`)).body;
  assert.deepEqual([seen.followed, seen.birthday, seen.items.map((i: any) => i.title)], [true, null, ['Écharpe']]);
  assert.deepEqual([seen.items[0].reservation.by, seen.items[0].reservation.hidden], [null, 1], 'le prénom reste entre proches');
  assert.equal((await marie.get(`/people/${await idOf(lina)}`)).status, 404, "l'inverse n'est pas vrai");
  // Paul la voit déjà dans son groupe.
  await paul.post(`/shared/${link}/follow`);
  assert.deepEqual((await paul.home()).followed, []);
  assert.equal((await marie.post(`/shared/${link}/follow`)).status, 400);
  const book = await addItem(marie, 'Livre');
  await lina.post(`/items/${book}/reservation`);
  assert.equal((await lina.get('/gifts')).body[0].title, 'Livre');
  assert.deepEqual([(await seenByPaul(book)).by, (await seenByPaul(book)).hidden], [null, 1]);
});

test('ouvrir un compte garde ce qu\'on avait réservé sans compte', async () => {
  await signUp(app, 'Jeanne', undefined, jeanne);
  assert.deepEqual((await jeanne.get('/gifts')).body.map((g: any) => g.title), ['Écharpe']);
  assert.deepEqual((await jeanne.home()).followed.map((f: any) => f.name), ['Marie']);

  // De même en se connectant à un compte qui existe déjà.
  const [tablet, lamp] = [app.device(), await addItem(marie, 'Lampe')];
  await tablet.post(`/shared/${link}/items/${lamp}/reservation`, { name: 'Lina' });
  await tablet.post('/login', { email: 'lina@exemple.fr', code: CODE });
  assert.deepEqual((await lina.get('/gifts')).body.map((g: any) => g.title).sort(), ['Lampe', 'Livre']);
  // La personne concernée qui se connecte après avoir réservé chez elle : la réservation disparaît, sans bruit.
  const [phone, bowl] = [app.device(), await addItem(marie, 'Bol')];
  await phone.post(`/shared/${link}/items/${bowl}/reservation`, { name: 'Moi' });
  await phone.post('/login', { email: 'marie@exemple.fr', code: CODE });
  assert.equal(await seenByPaul(bowl), null);
  assert.deepEqual((await phone.get('/gifts')).body, []);
});

test("un visiteur apprend que l'idée réservée n'est plus dans la liste", async () => {
  const [visitor, cup] = [app.device(), await addItem(marie, 'Tasse')];
  await visitor.post(`/shared/${link}/items/${cup}/reservation`, { name: 'Luc' });
  await marie.del(`/items/${cup}`);
  assert.deepEqual((await states(visitor)).find((s: any) => s.id === cup), { id: cup, title: 'Tasse', state: 'mine', gone: true });
  assert.equal((await states(app.device())).some((s: any) => s.id === cup), false);
});

test('changer le lien ferme la porte, sauf à ceux qui partagent un groupe', async () => {
  const [old, gifts] = [link, async (device: Device) => (await device.get('/gifts')).body.map((g: any) => g.title)];
  const mug = await addItem(marie, 'Plateau');
  await paul.post(`/items/${mug}/reservation`);
  await marie.post('/share', { on: true });
  link = (await marie.home()).me.shareToken;
  assert.notEqual(link, old);
  assert.equal((await app.device().get(`/shared/${old}`)).status, 404);
  assert.deepEqual([await gifts(lina), (await lina.home()).followed], [[], []]);
  assert.equal((await lina.get(`/people/${marieId}`)).status, 404);
  assert.equal(await seenByPaul(scarf), null, 'ce qui était réservé par le lien redevient libre');
  assert.deepEqual(await gifts(paul), ['Plateau']);
  await marie.post('/share', { on: false });
  assert.equal((await marie.home()).me.shareToken, null);
  assert.equal((await app.device().get(`/shared/${link}`)).status, 404);
});

test("un parent ouvre la liste d'un enfant ; ne plus suivre libère ce qu'on y offrait", async () => {
  const leo = (await paul.post('/children', { name: 'Léo', groups: [] })).body.id;
  const kite = (await paul.post('/items', { title: 'Cerf-volant', pour: leo })).body.id;
  assert.equal((await lina.post('/share', { pour: leo, on: true })).status, 404);
  await paul.post('/share', { pour: leo, on: true });
  const token = (await paul.home()).children[0].shareToken;
  assert.deepEqual([(await app.device().get(`/shared/${token}`)).body.managedBy, (await paul.home()).me.shareToken], ['Paul', null]);
  await lina.post(`/shared/${token}/follow`);
  await lina.post(`/items/${kite}/reservation`);
  const reservation = async () => (await paul.get(`/people/${leo}`)).body.items[0].reservation;
  assert.equal((await reservation()).hidden, 1);
  await lina.del(`/people/${leo}/follow`);
  assert.deepEqual([await reservation(), (await lina.home()).followed], [null, []]);
});

test('bloquer ferme aussi le chemin du lien', async () => {
  await marie.post('/share', { on: true });
  link = (await marie.home()).me.shareToken;
  await lina.post(`/shared/${link}/follow`);
  assert.equal((await lina.post(`/people/${marieId}/block`)).status, 200);
  assert.deepEqual([(await lina.get(`/people/${marieId}`)).status, (await lina.home()).followed], [404, []]);
});
