import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

/** Marie gère Famille (avec Paul et Zoé) et Amis (avec Lina). Paul s'occupe de la liste de Léo. */
let app: App;
let marie: Device, paul: Device, zoe: Device, lina: Device;
let paulId: string, family: string, friends: string, leo: string;
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]).toString('base64')}`;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  await marie.post('/groups', { name: 'Amis' });
  paul = await invite(app, marie, 'Paul', 0);
  zoe = await invite(app, marie, 'Zoé', 0);
  lina = await invite(app, marie, 'Lina', 1);
  [family, friends] = (await marie.home()).groups.map((g: any) => g.id);
  paulId = await idOf(paul);
  leo = (await paul.post('/children', { name: 'Léo', birthday: '05-04', groups: [family, friends] })).body.id;
});
after(() => app.stop());

const listOf = async (device: Device, id: string) => (await device.get(`/people/${id}`)).body;
const childOfPaul = async () => (await paul.home()).children[0];

test("la liste d'un enfant : son parent s'en occupe et voit les réservations", async () => {
  assert.deepEqual((await childOfPaul()).groups, [family], 'seulement les groupes dont Paul fait partie');
  const id = (await paul.post('/items', { title: 'Trottinette', price: '60', pour: leo })).body.id;
  assert.equal((await zoe.post(`/items/${id}/reservation`)).status, 200);
  const seen = await listOf(paul, leo);
  assert.equal(seen.items[0].reservation.by.name, 'Zoé');
  assert.deepEqual([seen.managedBy.id, (await childOfPaul()).ideas, (await childOfPaul()).free], [paulId, 1, 0]);
  assert.equal((await paul.get('/items')).body.length, 0, 'rien ne se mélange à sa propre liste');
  assert.equal((await paul.get(`/children/${leo}/items`)).body[0].title, 'Trottinette');

  const member = (await zoe.home()).groups[0].members.find((m: any) => m.id === leo);
  assert.deepEqual([member.managedBy.name, member.ideas], ['Paul', 1]);
  assert.equal((await lina.get(`/people/${leo}`)).status, 404);
});

test("personne d'autre ne peut toucher à cette liste, ni se connecter à la place de l'enfant", async () => {
  const [item] = (await paul.get(`/children/${leo}/items`)).body;
  assert.equal((await zoe.post('/items', { title: 'x', pour: leo })).status, 404);
  assert.equal((await zoe.patch(`/items/${item.id}`, { title: 'x' })).status, 404);
  assert.equal((await zoe.del(`/items/${item.id}`)).status, 404);
  assert.equal((await zoe.get(`/children/${leo}/items`)).status, 404);
  assert.equal((await zoe.patch(`/children/${leo}`, { name: 'x', paper: 0 })).status, 404);
  assert.equal((await zoe.del(`/children/${leo}`)).status, 404);
  assert.equal((await app.device().post('/login', { name: 'Léo', code: 'sapin24' })).status, 401);
  assert.equal((await app.device().post('/login', { name: `enfant:${leo}`, code: 'sapin24' })).status, 400);
  assert.equal((await marie.post(`/accounts/${leo}/reset`)).status, 404);
  assert.equal((await marie.get('/accounts/all')).text.includes('Léo'), false);
  assert.equal((await marie.patch(`/groups/${family}/members/${leo}`, { canInvite: true })).status, 404);
});

test('deux enfants peuvent porter le même prénom', async () => {
  const other = await zoe.post('/children', { name: 'Léo', groups: [family] });
  assert.equal(other.status, 201);
  await zoe.del(`/children/${other.body.id}`);
  assert.deepEqual((await zoe.home()).children, []);
});

test("une demande d'idées pour un enfant arrive à son parent", async () => {
  assert.equal((await paul.post(`/people/${leo}/ask`)).status, 400);
  assert.equal((await zoe.post(`/people/${leo}/ask`)).status, 200);
  assert.deepEqual([(await paul.home()).asks, (await childOfPaul()).asks], [[], ['Zoé']]);
  await paul.post('/items', { title: 'Puzzle', pour: leo });
  assert.deepEqual((await childOfPaul()).asks, []);
});

test("bloquer un parent masque aussi les listes dont il s'occupe", async () => {
  await zoe.post(`/people/${leo}/block`);
  assert.deepEqual((await zoe.get('/blocks')).body.map((b: any) => b.name), ['Paul']);
  for (const id of [leo, paulId]) assert.equal((await zoe.get(`/people/${id}`)).status, 404);
  assert.deepEqual((await zoe.get('/gifts')).body, [], 'sa réservation pour Léo est annulée');
  assert.equal((await zoe.home()).groups[0].members.find((m: any) => m.id === leo).apart, true);
  await zoe.del(`/people/${paulId}/block`);
  assert.equal((await zoe.get(`/people/${leo}`)).status, 200);
  assert.equal((await paul.post(`/people/${leo}/block`)).status, 404);
});

test('un groupe ne peut pas revenir à un enfant, et la liste suit son parent', async () => {
  const tom = await invite(app, marie, 'Tom', 0);
  await tom.post('/groups', { name: 'Chez Tom' });
  const { groups } = await tom.home();
  const own = groups.find((g: any) => g.name === 'Chez Tom').id;
  const nina = (await tom.post('/children', { name: 'Nina', groups: [family, own] })).body.id;
  const doll = (await tom.post('/items', { title: 'Poupée', pour: nina })).body.id;
  await tom.post(`/items/${doll}/reservation`);

  await tom.del(`/groups/${own}/members/${await idOf(tom)}`);
  assert.deepEqual((await tom.home()).children[0].groups, [family]);
  assert.equal((await tom.get('/gifts')).body.length, 1, 'le parent garde sa réservation');
  await tom.patch(`/children/${nina}`, { name: 'Nina', paper: 3, groups: [] });
  assert.equal((await zoe.get(`/people/${nina}`)).status, 404);
  assert.equal((await tom.get(`/people/${nina}`)).status, 200, 'même sans groupe, le parent voit sa liste');
  assert.equal((await tom.get('/gifts')).body.length, 1);
  await tom.patch(`/children/${nina}`, { name: 'Nina', paper: 3, groups: [family] });
  await tom.post('/me/delete', { code: 'sapin24' });
  assert.equal((await zoe.home()).groups[0].members.some((m: any) => m.name === 'Nina'), false);
});

test('coups de cœur : visibles des autres, sans prévenir qui a réservé', async () => {
  const id = await addItem(marie, 'Livre');
  assert.equal((await marie.patch(`/items/${id}/favorite`, { favorite: true })).status, 200);
  await paul.post(`/items/${id}/reservation`);
  const alerts = (await paul.home()).alerts;
  assert.equal((await listOf(paul, await idOf(marie))).items[0].favorite, true);
  await marie.patch(`/items/${id}/favorite`, { favorite: false });
  await marie.patch(`/items/${id}`, { title: 'Livre', photo: JPEG });
  assert.equal((await paul.home()).alerts, alerts);
  assert.equal((await paul.patch(`/items/${id}/favorite`, { favorite: true })).status, 404);
});

test('photo : visible de ceux qui voient l\'idée, et de personne d\'autre', async () => {
  const id = await addItem(marie, 'Lampe', { groups: [family], photo: JPEG });
  const { photo } = (await marie.get('/items')).body.find((i: any) => i.id === id);
  assert.ok(photo > 0);
  for (const device of [marie, paul]) assert.equal((await device.raw(`/items/${id}/photo`)).type, 'image/jpeg');
  assert.match((await paul.raw(`/items/${id}/photo`)).cache!, /private.*immutable/);
  assert.equal((await lina.get(`/items/${id}/photo`)).status, 404);
  assert.equal((await app.device().get(`/items/${id}/photo`)).status, 401);
  await marie.patch(`/items/${id}`, { title: 'Lampe' });
  assert.ok((await marie.get('/items')).body.find((i: any) => i.id === id).photo, 'modifier le reste garde la photo');
  await marie.patch(`/items/${id}`, { title: 'Lampe', photo: null });
  assert.equal((await paul.get(`/items/${id}/photo`)).status, 404);
  for (const photo of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,PHN2Zz4=', `data:image/jpeg;base64,/9j/${'A'.repeat(300_000)}`, 'https://exemple.fr/x.jpg', 12]) {
    assert.equal((await marie.post('/items', { title: 'x', photo })).status, 400);
  }
});
