/// <reference types="@cloudflare/workers-types" />
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { MIGRATIONS, migrate } from '../worker/schema.ts';

/** Juste ce que `migrate` attend du stockage de Cloudflare. */
function storageOf(db: DatabaseSync) {
  const exec = (query: string, ...values: any[]) => {
    if (/^SELECT/.test(query)) return { toArray: () => db.prepare(query).all(...values) };
    if (values.length) db.prepare(query).run(...values);
    else db.exec(query);
    return { toArray: () => [] };
  };
  return { sql: { exec }, transactionSync: (action: () => void) => action() } as unknown as Parameters<typeof migrate>[0];
}

test('passer de la première version à la suivante garde idées et réservations', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (1);');
  db.exec(MIGRATIONS[0]);
  db.exec(`
    INSERT INTO people (id, name, name_key, code_hash, created_at) VALUES ('m', 'Marie', 'marie', '', 0), ('p', 'Paul', 'paul', '', 0);
    INSERT INTO items (id, person_id, title, url, price_cents, note, created_at) VALUES
      ('a', 'm', 'Montre « d''or »', 'https://exemple.fr', 90000, NULL, 1), ('b', 'm', 'Livre', NULL, NULL, 'Broché', 2);
    INSERT INTO reservations VALUES ('a', 'p', 3);
  `);
  const items = db.prepare('SELECT id, title, url, price_cents, note, created_at, removed_at FROM items').all();
  migrate(storageOf(db));
  migrate(storageOf(db));
  assert.deepEqual(db.prepare('SELECT id, title, url, price_cents, note, created_at, removed_at FROM items').all(), items);
  const [row, ...rest] = db.prepare('SELECT * FROM reservations').all() as any[];
  assert.equal(rest.length, 0);
  assert.deepEqual([row.item_id, row.person_id, row.created_at, row.shared, row.given_at], ['a', 'p', 3, 0, null]);
  assert.deepEqual(JSON.parse(row.seen), {
    title: "Montre « d'or »", url: 'https://exemple.fr', priceCents: 90000, note: null, removed: 0, received: 0,
  });
  assert.deepEqual(db.prepare('SELECT DISTINCT everywhere FROM items').all().map((i: any) => i.everywhere), [1]);
  assert.equal((db.prepare('SELECT version FROM schema_version').get() as any).version, MIGRATIONS.length);
});
