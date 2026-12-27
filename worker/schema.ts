/**
 * Chaque entrée est appliquée une seule fois, dans l'ordre. Pour faire évoluer la
 * base, ajoute une entrée à la fin : ne modifie jamais celles qui sont déjà en ligne.
 */
export const MIGRATIONS = [
  `
  CREATE TABLE people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    code_hash TEXT NOT NULL,
    paper INTEGER NOT NULL DEFAULT 0,
    birthday TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES people(id),
    invite_token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE memberships (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, person_id)
  );
  CREATE INDEX memberships_by_person ON memberships(person_id);
  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    url TEXT,
    price_cents INTEGER,
    note TEXT,
    created_at INTEGER NOT NULL,
    removed_at INTEGER
  );
  CREATE INDEX items_by_person ON items(person_id, removed_at);
  -- item_id en clé primaire : un cadeau ne peut être réservé qu'une fois.
  CREATE TABLE reservations (
    item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX reservations_by_person ON reservations(person_id);
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    renewed_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_by_person ON sessions(person_id);
  CREATE TABLE code_resets (
    token_hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE attempts (
    key TEXT PRIMARY KEY,
    hits INTEGER NOT NULL,
    resets_at INTEGER NOT NULL
  );
  `,
  // Cadeaux reçus, offerts, à plusieurs, et prévenus en cas de modification.
  `
  ALTER TABLE items ADD COLUMN received_at INTEGER;
  CREATE TABLE new_reservations (
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    shared INTEGER NOT NULL DEFAULT 0,
    given_at INTEGER,
    -- L'idée telle que la personne qui l'offre l'a vue en dernier (JSON).
    seen TEXT NOT NULL,
    PRIMARY KEY (item_id, person_id)
  );
  INSERT INTO new_reservations (item_id, person_id, created_at, seen)
    SELECT r.item_id, r.person_id, r.created_at, json_object(
      'title', i.title, 'url', i.url, 'priceCents', i.price_cents, 'note', i.note, 'removed', 0, 'received', 0
    ) FROM reservations r JOIN items i ON i.id = r.item_id;
  DROP TABLE reservations;
  ALTER TABLE new_reservations RENAME TO reservations;
  CREATE INDEX reservations_by_person ON reservations(person_id);
  -- Offert par une seule personne, sauf si le cadeau est ouvert à plusieurs.
  CREATE UNIQUE INDEX reservations_alone ON reservations(item_id) WHERE shared = 0;
  `,
  // Réglages de l'application : le lien d'invitation sans groupe.
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // Les membres à qui la personne qui gère le groupe confie le lien d'invitation.
  `
  ALTER TABLE memberships ADD COLUMN can_invite INTEGER NOT NULL DEFAULT 0;
  `,
  // Une idée est visible partout, y compris dans les futurs groupes, sauf si on choisit lesquels.
  `
  ALTER TABLE items ADD COLUMN everywhere INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE item_groups (
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, group_id)
  );
  CREATE INDEX item_groups_by_group ON item_groups(group_id);
  `,
  // Demandes d'idées, et appareils qui acceptent les notifications.
  `
  CREATE TABLE asks (
    from_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    to_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    asked_at INTEGER NOT NULL,
    closed_at INTEGER,
    PRIMARY KEY (from_id, to_id)
  );
  CREATE INDEX asks_by_recipient ON asks(to_id);
  CREATE TABLE push_devices (
    endpoint TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX push_devices_by_person ON push_devices(person_id);
  `,
  // Blocages entre membres, et signalements pour la personne qui administre.
  `
  CREATE TABLE blocks (
    blocker_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (blocker_id, blocked_id)
  );
  CREATE INDEX blocks_by_blocked ON blocks(blocked_id);
  CREATE TABLE reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT REFERENCES people(id) ON DELETE SET NULL,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    item_id TEXT,
    -- L'idée telle qu'elle était au moment du signalement (JSON).
    item TEXT,
    reason TEXT NOT NULL,
    details TEXT,
    created_at INTEGER NOT NULL,
    closed_at INTEGER
  );
  CREATE INDEX reports_by_person ON reports(person_id);
  `,
  // Coups de cœur, photos, listes gérées pour quelqu'un sans compte, et rappels d'anniversaire.
  `
  ALTER TABLE items ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE photos (
    item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    data BLOB NOT NULL,
    added_at INTEGER NOT NULL
  );
  -- Rempli : un enfant, ou un proche sans compte. Personne ne peut se connecter à sa place.
  ALTER TABLE people ADD COLUMN managed_by TEXT REFERENCES people(id) ON DELETE CASCADE;
  ALTER TABLE people ADD COLUMN reminders INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX people_by_manager ON people(managed_by);
  `,
  // Réponses aux demandes d'idées. unread : la personne qui a demandé n'a pas encore ouvert la liste.
  `
  ALTER TABLE asks ADD COLUMN answered_at INTEGER;
  ALTER TABLE asks ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;
  `,
  // Version publique : comptes par adresse e-mail, listes ouvertes par lien, tirages au sort.
  `
  ALTER TABLE people ADD COLUMN email TEXT;
  CREATE UNIQUE INDEX people_by_email ON people(email) WHERE email IS NOT NULL;
  -- Quand les conditions d'utilisation ont été acceptées.
  ALTER TABLE people ADD COLUMN accepted_at INTEGER;
  -- Dernière visite, à une semaine près, et e-mail envoyé avant d'effacer un compte abandonné.
  ALTER TABLE people ADD COLUMN seen_at INTEGER;
  ALTER TABLE people ADD COLUMN warned_at INTEGER;
  -- Venu par le lien d'une liste, sans compte : un prénom, et ce qu'il y réserve.
  ALTER TABLE people ADD COLUMN guest INTEGER NOT NULL DEFAULT 0;
  -- Le lien qui ouvre cette liste sans compte. NULL : aucun.
  ALTER TABLE people ADD COLUMN share_token TEXT;
  CREATE UNIQUE INDEX people_by_share ON people(share_token) WHERE share_token IS NOT NULL;
  CREATE TABLE follows (
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (person_id, owner_id)
  );
  CREATE INDEX follows_by_owner ON follows(owner_id);
  -- Ce qui attend le code à 6 chiffres envoyé par e-mail. Une demande sans code (pin_hash vide) n'aboutit jamais.
  CREATE TABLE confirmations (
    token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    email TEXT NOT NULL,
    person_id TEXT REFERENCES people(id) ON DELETE CASCADE,
    name TEXT,
    code_hash TEXT,
    pin_hash TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL
  );
  DROP TABLE code_resets;
  -- Retirée après un signalement : elle ne peut pas être remise.
  ALTER TABLE items ADD COLUMN banned INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE draws (
    group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    budget_cents INTEGER,
    created_at INTEGER NOT NULL,
    -- Quelqu'un est parti et le tirage ne tombe plus juste : il faut le refaire.
    broken INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE draw_pairs (
    group_id TEXT NOT NULL REFERENCES draws(group_id) ON DELETE CASCADE,
    giver_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    receiver_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    -- La personne tirée au départ a quitté le groupe.
    changed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, giver_id)
  );
  `,
];

export function migrate(storage: DurableObjectStorage) {
  storage.sql.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = storage.sql.exec<{ version: number }>('SELECT version FROM schema_version').toArray()[0];
  const current = row?.version ?? 0;
  if (current >= MIGRATIONS.length) return;
  storage.transactionSync(() => {
    for (const sql of MIGRATIONS.slice(current)) storage.sql.exec(sql);
    storage.sql.exec('DELETE FROM schema_version');
    storage.sql.exec('INSERT INTO schema_version (version) VALUES (?)', MIGRATIONS.length);
  });
}
