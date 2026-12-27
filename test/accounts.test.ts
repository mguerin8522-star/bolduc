import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, CODE, type Device, addItem, idOf, invite, setup, signUp, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device;

before(async () => {
  app = await startApp();
  assert.deepEqual(await app.device().home(), { state: 'out' });
  marie = await setup(app);
  paul = await invite(app, marie, 'Paul');
});
after(() => app.stop());

const login = (device: Device, email: string, code = CODE) => device.post('/login', { email, code });

test("n'importe qui peut ouvrir un compte, et n'y voit personne", async () => {
  const lina = await signUp(app, 'Lina');
  const home = await lina.home();
  assert.deepEqual([home.me.name, home.me.email, home.me.isAdmin, home.groups, home.followed], ['Lina', 'lina@exemple.fr', false, [], []]);
  assert.equal((await lina.get(`/people/${await idOf(marie)}`)).status, 404);
  assert.equal((await marie.home()).me.isAdmin, true, "le compte à l'adresse réglée administre");
});

test('sans session, rien ne sort', async () => {
  for (const path of ['/items', '/gifts', `/people/${await idOf(marie)}`, '/accounts/reports', '/accounts/totals']) {
    assert.equal((await app.device().get(path)).status, 401, path);
  }
  assert.equal((await paul.get('/accounts/totals')).status, 403);
});

test('sans contact ou sans e-mails, les inscriptions restent fermées', async () => {
  const closed = await startApp({ CONTACT_NAME: '' });
  const visitor = closed.device();
  assert.deepEqual((await visitor.get('/about')).body, { open: false, contact: null });
  assert.equal((await visitor.post('/signup', { name: 'Zoé', email: 'zoe@exemple.fr', code: CODE, accepted: true })).status, 503);
  await closed.stop();
  assert.deepEqual((await app.device().get('/about')).body, { open: true, contact: { name: 'Marie Exemple', email: 'contact@exemple.fr' } });
});

test('deux personnes peuvent porter le même prénom, pas la même adresse', async () => {
  const other = await signUp(app, 'Paul', 'paul.b@exemple.fr');
  assert.notEqual(await idOf(other), await idOf(paul));
  // Pour une adresse déjà prise, l'écran est le même : seul l'e-mail le dit, à la bonne personne.
  const reply = await app.device().post('/signup', { name: 'Paul', email: ' PAUL@exemple.fr ', code: CODE, accepted: true });
  assert.deepEqual([reply.status, Object.keys(reply.body)], [200, ['id']]);
  const letter = await app.mailTo('paul@exemple.fr', (mail) => /déjà un compte/.test(mail.subject));
  assert.match(letter.text, /https:\/\/chutcadeau\.test\/mot-de-passe/);
  for (const pin of ['', '000000']) assert.equal((await app.device().post('/signup/confirm', { id: reply.body.id, pin })).status, 400);
});

test("l'inscription demande une vraie adresse, un bon mot de passe et l'accord sur les conditions", async () => {
  const valid = { name: 'Léo', email: 'leo@exemple.fr', code: CODE, accepted: true };
  for (const bad of [
    { email: 'leo' }, { email: 'leo@exemple' }, { email: 'a b@exemple.fr' }, { email: '"><b>@exemple.fr' }, { email: undefined },
    { code: 'court7!' }, { code: '12345678' }, { code: 'azerty123' }, { code: 'motdepasse' }, { code: 'leo@exemple.fr' },
    { accepted: false }, { accepted: 'true' }, { name: ' ' },
  ]) assert.equal((await app.device().post('/signup', { ...valid, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal(app.mails.some((mail) => mail.to.startsWith('leo')), false, "aucun e-mail n'est parti");
});

test('le code reçu par e-mail : cinq essais, une seule fois, et seulement sur la bonne demande', async () => {
  const device = app.device();
  const ask = async () => (await device.post('/signup', { name: 'Hugo', email: 'hugo@exemple.fr', code: CODE, accepted: true })).body.id;
  const first = await ask();
  const pin = await app.pinFor('hugo@exemple.fr');
  const wrong = pin === '000 000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await device.post('/signup/confirm', { id: first, pin: wrong })).status, 400);
  assert.equal((await device.post('/signup/confirm', { id: first, pin })).status, 404, 'trop tard, même avec le bon');

  app.mails.length = 0;
  const second = await ask();
  const fresh = await app.pinFor('hugo@exemple.fr');
  assert.equal((await device.post('/recover/confirm', { id: second, pin: fresh, code: 'autre-chose' })).status, 404, "ne sert qu'à ce pour quoi il est parti");
  assert.equal((await device.post('/signup/confirm', { id: first, pin: fresh })).status, 404);
  assert.equal((await device.post('/signup/confirm', { id: second, pin: fresh })).status, 200);
  assert.equal((await device.post('/signup/confirm', { id: second, pin: fresh })).status, 404);
  assert.equal((await device.home()).me.name, 'Hugo');
});

test("personne ne peut bloquer le compte de quelqu'un d'autre", async () => {
  const attacker = app.device();
  const statuses = await Promise.all(Array.from({ length: 12 }, (_, i) => login(attacker, 'hugo@exemple.fr', `mauvais${i}`).then((r) => r.status)));
  assert.equal(statuses.filter((s) => s === 401).length, 8);
  assert.equal(statuses.filter((s) => s === 429).length, 4);
  assert.equal((await login(attacker, 'hugo@exemple.fr')).status, 429, "l'attaquant est arrêté, même avec le bon mot de passe");
  assert.equal((await login(app.device(), 'hugo@exemple.fr')).status, 200, 'la vraie personne entre chez elle');
});

test('une adresse inconnue et un mauvais mot de passe donnent la même réponse', async () => {
  const [unknown, wrong] = [await login(app.device(), 'personne@exemple.fr'), await login(app.device(), 'paul@exemple.fr', 'mauvais-mot')];
  assert.deepEqual([unknown.status, unknown.text], [wrong.status, wrong.text]);
});

test('mot de passe oublié : chacun le change seul, sans révéler qui a un compte', async () => {
  app.mails.length = 0;
  const [phone, stranger] = [app.device(), app.device()];
  const known = await phone.post('/recover', { email: 'paul@exemple.fr' });
  const unknown = await stranger.post('/recover', { email: 'personne@exemple.fr' });
  assert.deepEqual([known.status, Object.keys(known.body)], [unknown.status, Object.keys(unknown.body)]);
  const pin = await app.pinFor('paul@exemple.fr');
  assert.equal(app.mails.some((mail) => mail.to === 'personne@exemple.fr'), false);

  assert.equal((await phone.post('/recover/confirm', { id: known.body.id, pin, code: 'court' })).status, 400);
  assert.equal((await phone.post('/recover/confirm', { id: known.body.id, pin, code: 'nouveau-mot' })).status, 200, 'un mot de passe refusé ne fait pas perdre le code');
  assert.equal((await phone.home()).me.name, 'Paul');
  assert.equal((await paul.home()).state, 'out', 'les autres appareils sont déconnectés');
  assert.equal((await login(app.device(), 'paul@exemple.fr')).status, 401);
  assert.equal((await login(paul, 'paul@exemple.fr', 'nouveau-mot')).status, 200);
  assert.equal((await marie.post(`/accounts/${await idOf(paul)}/reset`)).status, 404, "l'administration ne peut plus entrer chez quelqu'un");
});

test("on n'inonde pas la boîte de quelqu'un", async () => {
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await app.device().post('/recover', { email: 'cible@exemple.fr' })).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 429, 429]);
});

test("changer d'adresse demande le mot de passe et le code reçu à la nouvelle", async () => {
  const change = (body: object) => paul.post('/me/email', { email: 'paul.neuf@exemple.fr', code: 'nouveau-mot', ...body });
  assert.equal((await change({ code: 'faux-mot-ici' })).status, 400);
  const { id } = (await change({})).body;
  const pin = await app.pinFor('paul.neuf@exemple.fr');
  assert.equal((await marie.post('/me/email/confirm', { id, pin })).status, 404, "la demande d'un autre");
  assert.equal((await paul.home()).me.email, 'paul@exemple.fr');
  assert.equal((await paul.post('/me/email/confirm', { id, pin })).status, 200);
  assert.equal((await paul.home()).me.email, 'paul.neuf@exemple.fr');
  await app.mailTo('paul@exemple.fr', (mail) => /changé d'adresse/.test(mail.subject));
  assert.equal((await login(app.device(), 'paul@exemple.fr', 'nouveau-mot')).status, 401);
});

test("l'administration ne perd pas son accès en changeant d'adresse", async () => {
  const reply = await marie.post('/me/email', { email: 'marie.neuve@exemple.fr', code: CODE });
  assert.deepEqual([reply.status, /ADMIN_EMAIL/.test(reply.text)], [400, true]);
});

test('changer son mot de passe déconnecte les autres appareils', async () => {
  const phone = app.device();
  await login(phone, 'paul.neuf@exemple.fr', 'nouveau-mot');
  assert.equal((await paul.post('/me/code', { current: 'faux-mot-ici', next: 'encore-un-autre' })).status, 400);
  assert.equal((await paul.post('/me/code', { current: 'nouveau-mot', next: 'encore-un-autre' })).status, 200);
  assert.deepEqual([(await phone.home()).state, (await paul.home()).state], ['out', 'in']);
});

test("les écritures venues d'un autre site sont refusées", async () => {
  assert.equal((await marie.post('/items', { title: 'Piège' }, { origin: 'https://ailleurs.test' })).status, 403);
});

test('les idées sont nettoyées et vérifiées', async () => {
  const id = await addItem(marie, '  Livre   de cuisine ', { url: 'www.librairie.fr/livre', price: '24,90 €', note: 'Broché' });
  const item = (await marie.get('/items')).body.find((i: any) => i.id === id);
  assert.deepEqual(item, { id, title: 'Livre de cuisine', url: 'https://www.librairie.fr/livre', priceCents: 2490, note: 'Broché', favorite: false, photo: null, received: false, groups: null });
  for (const bad of [{ title: '' }, { title: 'x', url: 'javascript:alert(1)' }, { title: 'x', url: 'pas un lien' }, { title: 'x', price: 'cher' }]) {
    assert.equal((await marie.post('/items', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await paul.patch(`/items/${id}`, { title: 'Volé' })).status, 404);
});

test("l'anniversaire doit exister", async () => {
  const profile = { name: 'Marie', paper: 2 };
  assert.equal((await marie.patch('/me', { ...profile, birthday: '02-29' })).status, 200);
  assert.equal((await marie.patch('/me', { ...profile, birthday: '02-30' })).status, 400);
  assert.equal((await marie.home()).me.birthday, '02-29');
});

test('les données et les sessions survivent à un redémarrage', async () => {
  const before = await marie.get('/home');
  await app.restart();
  assert.equal((await marie.get('/home')).text, before.text);
});
