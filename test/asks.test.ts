import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device, lina: Device;
let marieId: string, paulId: string, linaId: string, friends: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  await marie.post('/groups', { name: 'Amis' });
  paul = await invite(app, marie, 'Paul', 0);
  lina = await invite(app, marie, 'Lina', 1);
  friends = (await marie.home()).groups[1].id;
  [marieId, paulId, linaId] = await Promise.all([marie, paul, lina].map(idOf));
});
after(() => app.stop());

const asks = async (device: Device) => (await device.home()).asks;
const KEYS = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

test('une demande arrive à la bonne personne, une fois par semaine', async () => {
  assert.deepEqual(await asks(marie), []);
  assert.deepEqual((await paul.post(`/people/${marieId}/ask`)).body, { notified: false });
  assert.deepEqual(await asks(marie), ['Paul']);
  assert.deepEqual(await asks(lina), []);
  assert.ok((await paul.get(`/people/${marieId}`)).body.askedAt > Date.now() - 60_000);
  assert.equal((await lina.get(`/people/${marieId}`)).body.askedAt, null, 'les demandes des autres ne se voient pas');
  const asked = async (device: Device) => (await device.home()).groups[0].members.find(({ id }: { id: string }) => id === marieId).asked;
  assert.deepEqual([await asked(paul), await asked(lina)], [true, undefined], 'ma demande se voit dans mes groupes, pas dans ceux des autres');
  const again = await paul.post(`/people/${marieId}/ask`);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /cette semaine/);
});

test("on ne demande rien à soi-même ni à quelqu'un qu'on ne voit pas", async () => {
  assert.equal((await paul.post(`/people/${paulId}/ask`)).status, 404);
  const [toStranger, toNobody] = [await paul.post(`/people/${linaId}/ask`), await paul.post('/people/inconnu/ask')];
  assert.equal(toStranger.status, 404);
  assert.equal(toStranger.text, toNobody.text);
});

test("ajouter une idée répond à ceux qui la voient ; fermer la demande l'efface", async () => {
  await lina.post(`/people/${marieId}/ask`);
  assert.deepEqual(await asks(marie), ['Paul', 'Lina']);
  await addItem(marie, 'Livre', { groups: [friends] });
  assert.deepEqual(await asks(marie), ['Paul'], 'Paul ne voit pas cette idée : il attend toujours');
  await marie.post('/asks/close');
  assert.deepEqual(await asks(marie), []);
  assert.equal((await paul.post(`/people/${marieId}/ask`)).status, 409, "la fermer ne permet pas d'insister");
});

test("la personne qui a demandé apprend qu'on lui a répondu, jusqu'à ce qu'elle ouvre la liste", async () => {
  const [ana, bob] = [await invite(app, marie, 'Ana', 0), await invite(app, marie, 'Bob', 0)];
  const [bobId, answers] = [await idOf(bob), async (device: Device) => (await device.home()).answers];
  const answered = async (device: Device) => (await device.get(`/people/${bobId}`)).body.answered;
  await addItem(bob, 'Ancienne idée');
  await ana.post(`/people/${bobId}/ask`);
  assert.deepEqual([await answers(ana), await answered(ana)], [[], false], "ce qui était déjà là n'est pas une réponse");

  await addItem(bob, 'Secret', { groups: [] });
  assert.deepEqual([await answers(ana), await asks(bob)], [[], ['Ana']], "une idée qu'Ana ne voit pas ne se devine pas");
  // Même demande fermée sans répondre : une idée ajoutée ensuite l'intéresse toujours.
  await bob.post('/asks/close');
  const id = await addItem(bob, 'Écharpe');
  assert.deepEqual([await answers(ana), await answered(ana)], [[bobId], true]);
  assert.deepEqual([await answers(paul), await answered(paul)], [[], false], "les autres n'en savent rien");

  await bob.del(`/items/${id}`);
  assert.deepEqual([await answers(ana), await answered(ana)], [[], false], 'plus rien à montrer si elle est retirée');
  await bob.post(`/items/${id}/restore`);
  await ana.post(`/people/${bobId}/seen`);
  assert.deepEqual([await answers(ana), await answered(ana)], [[], true]);
  await addItem(bob, 'Gants');
  assert.deepEqual(await answers(ana), [], 'une seule fois par demande');

  await ana.post(`/people/${bobId}/block`);
  assert.deepEqual(await answers(ana), []);
});

test("une demande se présente pareil, que la liste soit libre ou toute réservée", async () => {
  const [zoe, tom] = [await invite(app, marie, 'Zoé', 0), await invite(app, marie, 'Tom', 0)];
  const zoeId = await idOf(zoe);
  const item = await addItem(zoe, 'Bougie');
  const strip = (home: any) => JSON.stringify({ ...home, asks: home.asks });
  const before = strip(await zoe.home());
  await tom.post(`/items/${item}/reservation`);
  const reply = await tom.post(`/people/${zoeId}/ask`);
  assert.deepEqual(reply.body, { notified: false });
  assert.equal(strip({ ...(await zoe.home()), asks: [] }), before);
});

test("quitter le groupe retire la demande", async () => {
  const eva = await invite(app, marie, 'Eva', 0);
  await eva.post(`/people/${paulId}/ask`);
  assert.deepEqual(await asks(paul), ['Eva']);
  const family = (await eva.home()).groups[0].id;
  await eva.del(`/groups/${family}/members/${await idOf(eva)}`);
  assert.deepEqual(await asks(paul), []);
});

test('les appareils : une clé stable, et seulement les vrais services de notification', async () => {
  const { key } = (await paul.get('/push/key')).body;
  assert.match(key, /^B[\w-]{86}$/);
  assert.equal((await marie.get('/push/key')).body.key, key);
  await app.restart();
  assert.equal((await paul.get('/push/key')).body.key, key);
  assert.equal((await app.device().get('/push/key')).status, 401);

  const register = (endpoint: string, keys: object = KEYS) => paul.post('/push/devices', { endpoint, keys });
  for (const bad of [
    'https://exemple.fr/', 'http://fcm.googleapis.com/x', 'https://localhost/', 'https://fcm.googleapis.com.exemple.fr/', 'https://faux-push.apple.com.fr/',
    'https://fcm.googleapis.com:8080/x', 'https://moi@fcm.googleapis.com/x', 'https://evilpush.apple.com/', 'nimporte quoi',
  ]) assert.equal((await register(bad)).status, 400, bad);
  assert.equal((await register('https://fcm.googleapis.com/fcm/send/a', { ...KEYS, auth: 'court' })).status, 400);
  for (const good of [
    'https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/QAbc', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-par02p.notify.windows.com/w/?token=a',
  ]) assert.equal((await register(good)).status, 200, good);
  assert.equal((await marie.post('/push/devices/remove', { endpoint: 'https://web.push.apple.com/QAbc' })).status, 200);
  assert.equal((await paul.post('/push/devices/remove', { endpoint: 'https://web.push.apple.com/QAbc' })).status, 200);
});
