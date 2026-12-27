import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { drawNames } from '../worker/draw.ts';
import { type App, type Device, idOf, invite, setup, startApp } from './helpers.ts';

test('chacun offre à une personne, chacun reçoit une fois, jamais de soi-même', () => {
  const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const pairs = drawNames(people, () => true)!;
    assert.deepEqual([[...pairs.keys()].sort(), [...pairs.values()].sort()], [people, people]);
    assert.ok([...pairs].every(([giver, receiver]) => giver !== receiver));
    seen.add(pairs.get('a')!);
  }
  assert.equal(seen.size, 6, 'tout le monde peut tomber sur tout le monde');
});

test('les exclusions sont respectées, même quand il ne reste presque rien', () => {
  // Une seule combinaison possible : a → b → c → … → a.
  const people = Array.from({ length: 40 }, (_, i) => `p${i}`);
  const only = (giver: string, receiver: string) => people.indexOf(receiver) === (people.indexOf(giver) + 1) % people.length;
  assert.ok([...drawNames(people, only)!].every(([giver, receiver]) => only(giver, receiver)));
  assert.equal(drawNames(['a', 'b', 'c'], (giver, receiver) => receiver !== 'c' || giver === 'c'), null);
});

let app: App;
let marie: Device, paul: Device, zoe: Device, tom: Device;
let ids: Record<string, string>, group: string;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  [paul, zoe, tom] = [await invite(app, marie, 'Paul'), await invite(app, marie, 'Zoé'), await invite(app, marie, 'Tom')];
  group = (await marie.home()).groups[0].id;
  const leo = (await paul.post('/children', { name: 'Léo', groups: [group] })).body.id;
  ids = { marie: await idOf(marie), paul: await idOf(paul), zoe: await idOf(zoe), tom: await idOf(tom), leo };
});
after(() => app.stop());

const draw = (device: Device, body: object = {}) => device.post(`/groups/${group}/draw`, { name: 'Noël', budget: '20', people: Object.values(ids), ...body });
const drawOf = async (device: Device) => (await device.home()).groups[0].draw;

test('seule la personne qui gère le groupe tire au sort, avec de vrais membres', async () => {
  assert.equal((await draw(paul)).status, 403);
  assert.equal((await draw(marie, { people: [ids.marie, ids.paul] })).status, 400);
  assert.equal((await draw(marie, { people: [ids.marie, ids.paul, 'inconnu'] })).status, 409);
  assert.equal((await draw(marie, { name: '' })).status, 400);
  const impossible = await draw(marie, { people: [ids.marie, ids.paul, ids.zoe], apart: [[ids.marie, ids.paul], [ids.marie, ids.zoe]] });
  assert.equal(impossible.status, 400);
  assert.equal(await drawOf(marie), null, "un essai raté n'enregistre rien");
});

test('chacun ne voit que sa pioche, et celle de son enfant', async () => {
  assert.equal((await draw(marie, { apart: [[ids.marie, ids.paul], [ids.paul, ids.leo]] })).status, 201);
  const homes = { marie, paul, zoe, tom };
  const received: string[] = [];
  for (const [name, device] of Object.entries(homes)) {
    const { mine, people, budgetCents } = await drawOf(device);
    assert.deepEqual([people.length, budgetCents], [5, 2000]);
    assert.deepEqual(mine.map((one: any) => one.for).sort(), name === 'paul' ? ['Léo', null].sort() : [null], name);
    for (const one of mine) {
      received.push(one.to.id);
      const giver = one.for ? ids.leo : ids[name];
      assert.notEqual(one.to.id, giver);
      if (giver === ids.marie) assert.notEqual(one.to.id, ids.paul);
      if (giver === ids.paul) assert.ok(![ids.marie, ids.leo].includes(one.to.id));
    }
  }
  assert.deepEqual(received.sort(), Object.values(ids).sort());
});

test('quand quelqu\'un part, la personne qui devait lui offrir reprend sa pioche', async () => {
  await draw(marie);
  const before = new Map<string, string>();
  for (const [name, device] of Object.entries({ marie, paul, zoe, tom })) for (const one of (await drawOf(device)).mine) before.set(one.for ? ids.leo : ids[name], one.to.id);
  await marie.del(`/groups/${group}/members/${ids.tom}`);
  const giver = [...before].find(([, to]) => to === ids.tom)![0];
  const inherited = before.get(ids.tom)!;
  const device = giver === ids.marie ? marie : giver === ids.zoe ? zoe : paul;
  const result = await drawOf(device);
  if (giver === inherited) assert.equal(result.broken, true, 'à deux, il ne reste personne : à refaire');
  else {
    const now = result.mine.find((one: any) => (one.for ? ids.leo : giver) === giver && one.changed);
    assert.deepEqual([now.to.id, result.broken, result.people.length], [inherited, false, 4]);
  }
});

test('annuler efface le tirage', async () => {
  assert.equal((await zoe.del(`/groups/${group}/draw`)).status, 403);
  await marie.del(`/groups/${group}/draw`);
  assert.equal(await drawOf(zoe), null);
});
