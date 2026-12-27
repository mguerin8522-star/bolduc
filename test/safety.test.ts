import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, CODE, type Device, addItem, idOf, invite, setup, startApp } from './helpers.ts';

/** Marie administre et gère Famille, avec Paul, Julie et Zoé. */
let app: App;
let marie: Device, paul: Device, julie: Device, zoe: Device;
let marieId: string, paulId: string, julieId: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  paul = await invite(app, marie, 'Paul');
  julie = await invite(app, marie, 'Julie');
  zoe = await invite(app, marie, 'Zoé');
  [marieId, paulId, julieId] = await Promise.all([marie, paul, julie].map(idOf));
});
after(() => app.stop());

const memberOf = async (device: Device, id: string) => (await device.home()).groups[0].members.find((m: any) => m.id === id);
const itemFor = async (device: Device, owner: string, id: string) =>
  (await device.get(`/people/${owner}`)).body.items?.find((i: any) => i.id === id);

test('bloquer rend les deux listes invisibles, dans les deux sens, sans rien libérer ailleurs', async () => {
  const forPaul = await addItem(julie, 'Livre de Julie');
  const forJulie = await addItem(paul, 'Disque de Paul');
  const given = await addItem(julie, 'Déjà offert');
  const zoeItem = await addItem(zoe, 'Bougie');
  await paul.post(`/items/${forPaul}/reservation`);
  await paul.post(`/items/${given}/reservation`);
  await paul.post(`/items/${given}/reservation/given`);
  await julie.post(`/items/${forJulie}/reservation`);
  await paul.post(`/items/${zoeItem}/reservation`);
  await paul.post(`/people/${julieId}/ask`);
  assert.deepEqual((await julie.home()).asks, ['Paul']);

  assert.equal((await julie.post(`/people/${paulId}/block`)).status, 200);
  for (const [device, other] of [[julie, paulId], [paul, julieId]] as const) {
    assert.equal((await device.get(`/people/${other}`)).status, 404);
    assert.equal((await device.post(`/people/${other}/ask`)).status, 404);
    const member = await memberOf(device, other);
    assert.deepEqual([member.apart, member.ideas, member.free, member.birthday], [true, 0, 0, null]);
  }
  assert.equal((await paul.post(`/items/${forPaul}/reservation`)).status, 404);
  assert.deepEqual((await julie.home()).asks, []);
  assert.deepEqual((await paul.get('/gifts')).body.map((g: any) => g.title), ['Bougie']);
  assert.deepEqual((await julie.get('/gifts')).body, []);

  // Pour les autres : la réservation libérée l'est vraiment, le cadeau offert le reste.
  assert.equal((await itemFor(zoe, julieId, forPaul)).reservation, null);
  assert.equal((await itemFor(zoe, julieId, given)).reservation.given, true);
  // Le prénom de Paul n'apparaît plus à Julie, même sur la liste d'une autre.
  const seen = (await itemFor(julie, await idOf(zoe), zoeItem)).reservation;
  assert.deepEqual([seen.by, seen.hidden], [null, 1]);
});

test('la personne bloquée ne peut ni le savoir ni débloquer ; débloquer rétablit les listes', async () => {
  assert.deepEqual((await julie.get('/blocks')).body.map((b: any) => b.name), ['Paul']);
  assert.deepEqual((await paul.get('/blocks')).body, []);
  await paul.del(`/people/${julieId}/block`);
  assert.equal((await paul.get(`/people/${julieId}`)).status, 404);
  await julie.del(`/people/${paulId}/block`);
  assert.equal((await paul.get(`/people/${julieId}`)).status, 200);
  assert.equal((await memberOf(paul, julieId)).apart, undefined);
  assert.equal((await paul.post(`/people/${paulId}/block`)).status, 404);
  assert.equal((await paul.post('/people/inconnu/block')).status, 404);
});

test("un signalement arrive à l'administration seulement, avec l'idée telle qu'elle était", async () => {
  const id = await addItem(paul, 'Idée déplacée', { note: 'Très déplacée' });
  const report = (body: object) => julie.post('/reports', { personId: paulId, reason: 'contenu', ...body });
  assert.equal((await report({ reason: 'toString' })).status, 400);
  assert.equal((await report({ personId: julieId })).status, 404);
  assert.equal((await report({ itemId: await addItem(zoe, 'Autre') })).status, 404, "l'idée doit être celle de la personne signalée");
  assert.equal((await report({ itemId: id, details: 'Voilà.' })).status, 201);

  assert.deepEqual([(await marie.home()).reports, (await paul.home()).reports, (await julie.home()).reports], [1, 0, 0]);
  for (const device of [paul, julie]) assert.equal((await device.get('/accounts/reports')).status, 403);
  await paul.patch(`/items/${id}`, { title: 'Innocente' });
  const [entry] = (await marie.get('/accounts/reports')).body;
  assert.deepEqual([entry.from, entry.person.name, entry.reason, entry.details, entry.item],
    ['Julie', 'Paul', 'contenu', 'Voilà.', { title: 'Idée déplacée', url: null, note: 'Très déplacée', present: true, photo: false }]);

  assert.equal((await julie.post(`/accounts/reports/${entry.id}/remove-item`)).status, 403);
  await marie.post(`/accounts/reports/${entry.id}/remove-item`);
  assert.equal((await paul.get('/items')).body.some((i: any) => i.id === id), false);
  assert.equal((await marie.get('/accounts/reports')).body[0].item.present, false);
  assert.equal((await paul.post(`/items/${id}/restore`)).status, 403, "elle ne revient pas en touchant « Annuler »");
  const letter = await app.mailTo('paul@exemple.fr', (mail) => /retirée de ta liste/.test(mail.subject));
  assert.match(letter.text, /Contenu choquant.*[\s\S]*contact@exemple\.fr/, 'la décision est expliquée et peut être contestée');
  await marie.post(`/accounts/reports/${entry.id}/close`);
  assert.equal((await marie.home()).reports, 0);
});

test("on sait si la personne signalée est celle qui recevra le signalement", async () => {
  assert.equal((await julie.get(`/people/${marieId}`)).body.isAdmin, true);
  assert.equal((await julie.get(`/people/${paulId}`)).body.isAdmin, false);
});

test('supprimer son compte demande le code et efface tout', async () => {
  const tom = await invite(app, marie, 'Tom');
  await tom.post('/groups', { name: 'Chez Tom' });
  const lea = await invite(app, tom, 'Léa', 1);
  const tomId = await idOf(tom);
  await addItem(tom, 'Casquette de Tom');
  const wish = await addItem(lea, 'Lampe');
  await tom.post(`/items/${wish}/reservation`);
  await tom.post('/reports', { personId: paulId, reason: 'autre' });

  assert.equal((await tom.post('/me/delete', { code: 'mauvais' })).status, 400);
  assert.equal((await tom.post('/me/delete')).status, 400);
  assert.equal((await tom.home()).state, 'in');
  assert.equal((await tom.post('/me/delete', { code: CODE })).status, 200);
  assert.equal((await tom.home()).state, 'out');
  assert.equal((await app.device().post('/login', { email: 'tom@exemple.fr', code: CODE })).status, 401);

  const everything = (await Promise.all([marie.get('/home'), marie.get('/accounts/reports'), lea.get('/home')])).map((r) => r.text).join();
  assert.equal(everything.includes('Casquette') || everything.includes(tomId), false);
  assert.equal((await marie.get('/accounts/reports')).body[0].from, null, 'le signalement reste, sans son auteur');
  const { groups, me } = await lea.home();
  assert.deepEqual([groups[0].name, groups[0].ownerId], ['Chez Tom', me.id], 'le groupe continue avec le plus ancien membre');
});

test("l'administration ne peut pas disparaître tant que d'autres utilisent l'application", async () => {
  const refused = await marie.post('/me/delete', { code: CODE });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /administres/);
  assert.equal((await marie.home()).state, 'in');
});

test("l'administration peut fermer un compte signalé, et lui seul", async () => {
  const [max, eva] = [await invite(app, marie, 'Max'), await invite(app, marie, 'Eva')];
  const child = (await max.post('/children', { name: 'Mini', groups: [(await max.home()).groups[0].id] })).body.id;
  await eva.post('/reports', { personId: child, reason: 'contenu' });
  const report = (await marie.get('/accounts/reports')).body.find((r: any) => r.person.name === 'Mini');
  assert.equal((await eva.post(`/accounts/reports/${report.id}/remove-account`)).status, 403);
  assert.equal((await marie.post(`/accounts/reports/inconnu/remove-account`)).status, 404);
  assert.equal((await marie.post(`/accounts/reports/${report.id}/remove-account`)).status, 200);
  assert.equal((await max.home()).state, 'out');
  assert.match((await app.mailTo('max@exemple.fr', (mail) => /compte Chut Cadeau a été supprimé/.test(mail.subject))).text, /après un signalement/);
  assert.equal((await eva.home()).state, 'in');
});
