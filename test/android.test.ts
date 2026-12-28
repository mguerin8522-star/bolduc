import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './helpers.ts';

const PRINT = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(':');
const OTHER = Array(32).fill('AB').join(':');

async function linksWith(vars: Record<string, string>) {
  const app = await startApp(vars);
  try { return await app.fetch('/.well-known/assetlinks.json'); } finally { await app.stop(); }
}

test("l'application Android est reconnue par le site, avec chaque empreinte réglée", async () => {
  const reply = await linksWith({ ANDROID_PACKAGE: 'fr.exemple.app', ANDROID_FINGERPRINTS: `${PRINT}, ${OTHER}` });
  assert.equal(reply.status, 200);
  assert.match(reply.type!, /^application\/json/);
  assert.deepEqual(JSON.parse(reply.text), [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'fr.exemple.app', sha256_cert_fingerprints: [PRINT.toUpperCase(), OTHER] },
  }]);
});

test('sans réglage, ou avec une empreinte mal copiée, rien n\'est annoncé', async () => {
  assert.equal((await linksWith({})).status, 404);
  assert.equal((await linksWith({ ANDROID_PACKAGE: 'fr.exemple.app' })).status, 404);
  assert.equal((await linksWith({ ANDROID_PACKAGE: 'fr.exemple.app', ANDROID_FINGERPRINTS: PRINT.slice(3) })).status, 404);
});
