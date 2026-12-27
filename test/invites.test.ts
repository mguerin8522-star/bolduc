import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type App, type Device, idOf, invite, setup, startApp } from './helpers.ts';

let app: App;
let marie: Device, paul: Device;

before(async () => {
  app = await startApp();
  marie = await setup(app);
  paul = await invite(app, marie, 'Paul');
});
after(() => app.stop());

test("une invitation inconnue ou changée ne mène nulle part", async () => {
  const [group] = (await marie.home()).groups;
  assert.deepEqual((await app.device().get(`/invites/${group.inviteToken}`)).body, { id: group.id, groupName: 'Famille', ownerName: 'Marie' });
  for (const guess of ['null', 'undefined', 'invite']) assert.equal((await app.device().get(`/invites/${guess}`)).status, 404);
  assert.equal((await app.device().post(`/invites/${group.inviteToken}/join`)).status, 401, 'il faut un compte');
});

test("le lien d'un groupe ne se voit qu'avec l'autorisation de la personne qui le gère", async () => {
  const julie = await invite(app, marie, 'Julie');
  const [group] = (await marie.home()).groups;
  const [paulId, julieId] = [await idOf(paul), await idOf(julie)];
  const path = `/groups/${group.id}/members/${paulId}`;
  const tokenFor = async (device: Device) => (await device.home()).groups[0].inviteToken;
  const allowed = async () => (await julie.home()).groups[0].members.filter((m: any) => m.canInvite).map((m: any) => m.name);

  assert.equal(await tokenFor(paul), undefined);
  assert.deepEqual(await allowed(), ['Marie']);
  assert.equal((await paul.patch(path, { canInvite: true })).status, 403, "on ne s'autorise pas soi-même");
  assert.equal((await marie.patch(path, { canInvite: 'oui' })).status, 400);
  assert.equal((await marie.patch(`/groups/${group.id}/members/inconnu`, { canInvite: true })).status, 404);

  assert.equal((await marie.patch(path, { canInvite: true })).status, 200);
  assert.equal(await tokenFor(paul), group.inviteToken);
  assert.equal(await tokenFor(julie), undefined, 'les autres membres ne voient toujours rien');
  assert.deepEqual(await allowed(), ['Marie', 'Paul']);

  // Inviter ne donne aucun autre pouvoir sur le groupe.
  assert.equal((await paul.post(`/groups/${group.id}/invite`)).status, 403);
  assert.equal((await paul.patch(`/groups/${group.id}`, { name: 'Pris' })).status, 403);
  assert.equal((await paul.patch(`/groups/${group.id}/members/${julieId}`, { canInvite: true })).status, 403);
  assert.equal((await paul.del(`/groups/${group.id}/members/${julieId}`)).status, 403);

  // Un nouveau lien parvient aussi aux personnes autorisées.
  await marie.post(`/groups/${group.id}/invite`);
  const renewed = await tokenFor(marie);
  assert.notEqual(renewed, group.inviteToken);
  assert.equal(await tokenFor(paul), renewed);

  await marie.patch(path, { canInvite: false });
  assert.equal(await tokenFor(paul), undefined);
});

test("quitter puis rejoindre un groupe ne rend pas l'autorisation d'inviter", async () => {
  const [group] = (await marie.home()).groups;
  const paulId = await idOf(paul);
  await marie.patch(`/groups/${group.id}/members/${paulId}`, { canInvite: true });
  await paul.del(`/groups/${group.id}/members/${paulId}`);
  await paul.post(`/invites/${group.inviteToken}/join`);
  assert.equal((await paul.home()).groups.find((g: any) => g.id === group.id).inviteToken, undefined);
});
