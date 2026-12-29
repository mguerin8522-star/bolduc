import { type Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type {
  Account, Blocked, Child, Gift, Group, Home, Invite, Item, ItemText, Member, MyItem, PersonList, Report, ReportReason, ReservableItem, Reservation,
} from '../shared/types.ts';
import { PAPER_COUNT } from '../shared/types.ts';
import { preview } from './preview.ts';
import {
  type Body, UserError, nameKey, readAudience, readBirthday, readCode, readEndpoint, readGroupName, readItem, readName, readPaper, readPhoto,
  readPushDevice, readReport,
} from './input.ts';
import { type PushDevice, type PushKeys, type PushMessage, createPushKeys, sendPush } from './push.ts';
import { DECOY_HASH, hashCode, hashToken, randomToken, verifyCode } from './security.ts';

const DAY = 24 * 60 * 60 * 1000;
const COOKIE = 'bolduc_session';
/** On ne redemande pas des idées à la même personne plus souvent. */
const ASK_EVERY = 7 * DAY;
const MAX_DEVICES = 8;
const MAX_CHILDREN = 12;
/** Durée maximale acceptée par les navigateurs pour un cookie. */
const SESSION_DAYS = 400;

type PersonRow = {
  id: string; name: string; code_hash: string; paper: number; birthday: string | null; is_admin: number;
  managed_by: string | null; reminders: number;
};
type ItemRow = {
  id: string; title: string; url: string | null; price_cents: number | null; note: string | null; favorite: number; photo: number | null;
};
type GroupRow = { id: string; name: string; owner_id: string; invite_token: string };
type GiverRow = {
  item_id: string; person_id: string; name: string; paper: number; shared: number; given_at: number | null;
};
type Seen = ItemText & { removed: number; received: number };
type AppEnv = { Variables: { me: PersonRow } };
type Ctx = Context<AppEnv>;

const PERSON = 'id, name, code_hash, paper, birthday, is_admin, managed_by, reminders';
const ITEM = 'i.id, i.title, i.url, i.price_cents, i.note, i.favorite, (SELECT ph.added_at FROM photos ph WHERE ph.item_id = i.id) AS photo';
const GIVER = 'r.item_id, r.person_id, g.name, g.paper, r.shared, r.given_at';
/** L'état d'une idée, gardé avec la réservation pour repérer ce qui change ensuite. */
const SNAPSHOT = `json_object(
  'title', i.title, 'url', i.url, 'priceCents', i.price_cents, 'note', i.note,
  'removed', i.removed_at IS NOT NULL, 'received', i.received_at IS NOT NULL
)`;

/** Condition SQL : aucun des deux n'a bloqué l'autre. Une liste gérée suit la personne qui s'en occupe. */
const notApart = (a: string, b: string) => `NOT EXISTS (
  SELECT 1 FROM blocks bl JOIN people pa ON pa.id = ${a} JOIN people pb ON pb.id = ${b}
  WHERE (bl.blocker_id = COALESCE(pa.managed_by, pa.id) AND bl.blocked_id = COALESCE(pb.managed_by, pb.id))
    OR (bl.blocker_id = COALESCE(pb.managed_by, pb.id) AND bl.blocked_id = COALESCE(pa.managed_by, pa.id))
)`;

/** Condition SQL : l'idée « i » est visible par cette personne, dans un groupe commun ou parce qu'elle gère cette liste. */
const visibleTo = (viewer: string) => `((EXISTS (
  SELECT 1 FROM memberships vx JOIN memberships vy ON vy.group_id = vx.group_id
  WHERE vx.person_id = ${viewer} AND vy.person_id = i.person_id AND (
    i.everywhere = 1 OR EXISTS (SELECT 1 FROM item_groups ig WHERE ig.item_id = i.id AND ig.group_id = vx.group_id)
  )
) AND ${notApart(viewer, 'i.person_id')}) OR EXISTS (
  SELECT 1 FROM people vc WHERE vc.id = i.person_id AND vc.managed_by = ${viewer}
))`;

const toItem = (row: ItemRow): Item => ({
  id: row.id, title: row.title, url: row.url, priceCents: row.price_cents, note: row.note, favorite: !!row.favorite, photo: row.photo,
});

/** `web` : l'accès à internet, remplacé dans les tests. */
export function createApi(storage: DurableObjectStorage, rescueCode?: string, web: typeof fetch = (...args) => fetch(...args)) {
  const run = (query: string, ...values: SqlStorageValue[]) => storage.sql.exec(query, ...values).rowsWritten;
  const all = <T extends Record<string, SqlStorageValue>>(query: string, ...values: SqlStorageValue[]) =>
    storage.sql.exec<T>(query, ...values).toArray();
  const one = <T extends Record<string, SqlStorageValue>>(query: string, ...values: SqlStorageValue[]) =>
    all<T>(query, ...values)[0] as T | undefined;

  // --- Règles communes -----------------------------------------------------

  const sameGroup = (a: string, b: string) =>
    !!one(
      `SELECT 1 AS ok FROM memberships x JOIN memberships y ON y.group_id = x.group_id
       WHERE x.person_id = ? AND y.person_id = ? LIMIT 1`, a, b,
    );
  /** S'occupe de la liste de cette personne, qui n'a pas de compte. */
  const manages = (managerId: string, personId: string) =>
    !!one('SELECT 1 AS ok FROM people WHERE id = ? AND managed_by = ?', personId, managerId);
  /** La première voit la liste de la seconde : elle la gère, ou elles ont un groupe commun et aucun blocage. */
  const shareGroup = (a: string, b: string) => manages(a, b) || sameGroup(a, b) && !!one(`SELECT 1 AS ok WHERE ${notApart('?1', '?2')}`, a, b);

  /** Efface ce qui n'a plus lieu d'être gardé. Lancé à chaque réveil du serveur. */
  function cleanUp() {
    const now = Date.now();
    run('DELETE FROM items WHERE removed_at < ? AND id NOT IN (SELECT item_id FROM reservations)', now - 30 * DAY);
    run('DELETE FROM reports WHERE closed_at < ?', now - 180 * DAY);
    run('DELETE FROM code_resets WHERE expires_at < ?', now);
    run('DELETE FROM attempts WHERE resets_at < ?', now);
    run('DELETE FROM sessions WHERE renewed_at < ?', now - SESSION_DAYS * DAY);
  }
  cleanUp();

  /** Compte l'essai avant de vérifier le code, pour que des essais simultanés soient tous comptés. */
  function throttle(key: string, max: number) {
    const now = Date.now();
    run('DELETE FROM attempts WHERE resets_at < ?', now);
    const row = one<{ hits: number }>('SELECT hits FROM attempts WHERE key = ?', key);
    if (row && row.hits >= max) {
      throw new UserError(429, "Trop d'essais. Attends un quart d'heure avant de recommencer.");
    }
    run(
      `INSERT INTO attempts (key, hits, resets_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET hits = hits + 1`, key, now + 15 * 60 * 1000,
    );
  }
  const throttleIp = (c: Ctx) => throttle(`ip:${c.req.header('cf-connecting-ip') ?? 'local'}`, 40);

  async function matchesCode(person: PersonRow | undefined, code: string) {
    const ok = await verifyCode(code, person?.code_hash ?? DECOY_HASH);
    if (!person) return false;
    return ok || (!!person.is_admin && !!rescueCode && rescueCode.length >= 12 && code === rescueCode);
  }

  async function openSession(c: Ctx, personId: string) {
    const token = randomToken();
    const tokenHash = await hashToken(token);
    run('DELETE FROM sessions WHERE renewed_at < ?', Date.now() - SESSION_DAYS * DAY);
    run('INSERT INTO sessions (token_hash, person_id, renewed_at) VALUES (?, ?, ?)', tokenHash, personId, Date.now());
    writeCookie(c, token);
  }

  const writeCookie = (c: Ctx, token: string) =>
    setCookie(c, COOKIE, token, {
      path: '/', httpOnly: true, sameSite: 'Lax', maxAge: SESSION_DAYS * 86400,
      secure: new URL(c.req.url).protocol === 'https:',
    });

  async function currentPerson(c: Ctx) {
    const token = getCookie(c, COOKIE);
    if (!token) return undefined;
    const tokenHash = await hashToken(token);
    const session = one<{ person_id: string; renewed_at: number }>(
      'SELECT person_id, renewed_at FROM sessions WHERE token_hash = ? AND renewed_at > ?',
      tokenHash, Date.now() - SESSION_DAYS * DAY,
    );
    if (!session) return undefined;
    if (session.renewed_at < Date.now() - 7 * DAY) {
      run('UPDATE sessions SET renewed_at = ? WHERE token_hash = ?', Date.now(), tokenHash);
      writeCookie(c, token);
    }
    return one<PersonRow>(`SELECT ${PERSON} FROM people WHERE id = ?`, session.person_id);
  }

  function assertNameFree(name: string, exceptId = '') {
    if (one('SELECT 1 AS ok FROM people WHERE name_key = ? AND id <> ?', nameKey(name), exceptId)) {
      throw new UserError(409, `« ${name} » est déjà pris. Ajoute une initiale, par exemple « ${name} B. ».`);
    }
  }

  /** Le papier le moins utilisé, pour que chacun ait le sien tant qu'il en reste. */
  function leastUsedPaper() {
    const used = new Map(all<{ paper: number; n: number }>('SELECT paper, COUNT(*) AS n FROM people GROUP BY paper').map((r) => [r.paper, r.n]));
    return Array.from({ length: PAPER_COUNT }, (_, i) => i).sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0))[0];
  }

  function createPerson(name: string, codeHash: string, isAdmin: boolean) {
    assertNameFree(name);
    const id = crypto.randomUUID();
    const paper = leastUsedPaper();
    run(
      'INSERT INTO people (id, name, name_key, code_hash, paper, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, name, nameKey(name), codeHash, paper, isAdmin ? 1 : 0, Date.now(),
    );
    return id;
  }

  function createGroup(name: string, ownerId: string) {
    const id = crypto.randomUUID();
    run(
      'INSERT INTO groups (id, name, owner_id, invite_token, created_at) VALUES (?, ?, ?, ?, ?)',
      id, name, ownerId, randomToken(16), Date.now(),
    );
    joinGroup(id, ownerId);
    return id;
  }

  const joinGroup = (groupId: string, personId: string) =>
    run('INSERT OR IGNORE INTO memberships (group_id, person_id, joined_at) VALUES (?, ?, ?)', groupId, personId, Date.now());

  function leaveGroup(group: GroupRow, personId: string) {
    // Les listes dont cette personne s'occupe partent avec elle.
    for (const child of all<{ id: string }>(
      'SELECT p.id FROM people p JOIN memberships m ON m.person_id = p.id WHERE p.managed_by = ? AND m.group_id = ?', personId, group.id,
    )) leaveGroup(group, child.id);
    const seenBefore = all<{ item_id: string; person_id: string }>(
      `SELECT r.item_id, r.person_id FROM reservations r JOIN items i ON i.id = r.item_id
       WHERE r.given_at IS NULL AND (r.person_id = ?1 OR i.person_id = ?1) AND ${visibleTo('r.person_id')}`, personId,
    );
    run('DELETE FROM memberships WHERE group_id = ? AND person_id = ?', group.id, personId);
    if (group.owner_id === personId) {
      const heir = one<{ person_id: string }>(
        `SELECT m.person_id FROM memberships m JOIN people p ON p.id = m.person_id
         WHERE m.group_id = ? AND p.managed_by IS NULL ORDER BY m.joined_at, m.person_id LIMIT 1`, group.id,
      );
      if (heir) run('UPDATE groups SET owner_id = ? WHERE id = ?', heir.person_id, group.id);
      else run('DELETE FROM groups WHERE id = ?', group.id);
    }
    // Libère les réservations entre personnes qui ne se voient plus. Un cadeau déjà offert le reste.
    run(
      `DELETE FROM reservations
       WHERE given_at IS NULL AND (person_id = ? OR item_id IN (SELECT id FROM items WHERE person_id = ?))
         AND NOT EXISTS (
           SELECT 1 FROM items i
           JOIN memberships owner ON owner.person_id = i.person_id
           JOIN memberships giver ON giver.group_id = owner.group_id
           WHERE i.id = reservations.item_id AND giver.person_id = reservations.person_id
         ) AND NOT EXISTS (
           SELECT 1 FROM items i JOIN people p ON p.id = i.person_id
           WHERE i.id = reservations.item_id AND p.managed_by = reservations.person_id
         )`, personId, personId,
    );
    // De même pour une idée que seul ce groupe rendait visible.
    for (const row of seenBefore) {
      run(
        `DELETE FROM reservations WHERE item_id = ? AND person_id = ? AND NOT EXISTS (
           SELECT 1 FROM items i WHERE i.id = reservations.item_id AND ${visibleTo('reservations.person_id')}
         )`, row.item_id, row.person_id,
      );
    }
  }

  const groupsWith = (personId: string) =>
    all<GroupRow>(
      `SELECT g.id, g.name, g.owner_id, g.invite_token FROM groups g JOIN memberships m ON m.group_id = g.id
       WHERE m.person_id = ? ORDER BY m.joined_at, g.id`, personId,
    );

  /** Efface une personne et tout ce qui la concerne. Ses groupes passent au plus ancien membre. */
  function deletePerson(personId: string) {
    storage.transactionSync(() => {
      for (const group of groupsWith(personId)) leaveGroup(group, personId);
      run('DELETE FROM people WHERE id = ?', personId);
    });
  }

  /** Le lien d'invitation sans groupe. Il n'existe pas tant qu'on ne l'a pas créé. */
  const siteInvite = () => one<{ value: string }>("SELECT value FROM settings WHERE key = 'invite'")?.value ?? null;

  /** Le groupe où mène un lien, ou null pour le lien sans groupe. */
  const groupByInvite = (token: string) => {
    const group = one<GroupRow>('SELECT id, name, owner_id, invite_token FROM groups WHERE invite_token = ?', token);
    if (!group && token === siteInvite()) return null;
    if (!group) throw new UserError(404, "Ce lien d'invitation n'est plus valable. Demande-en un nouveau.");
    return group;
  };

  const groupOwnedBy = (groupId: string, personId: string) => {
    const group = one<GroupRow>('SELECT id, name, owner_id, invite_token FROM groups WHERE id = ?', groupId);
    if (!group || group.owner_id !== personId) throw new UserError(403, 'Seule la personne qui gère le groupe peut faire ça.');
    return group;
  };

  const resetByToken = async (token: string) => {
    const row = one<{ token_hash: string; person_id: string; name: string }>(
      `SELECT r.token_hash, r.person_id, p.name FROM code_resets r JOIN people p ON p.id = r.person_id
       WHERE r.token_hash = ? AND r.expires_at > ?`, await hashToken(token), Date.now(),
    );
    if (!row) throw new UserError(404, "Ce lien n'est plus valable. Demande-en un nouveau.");
    return row;
  };

  /** L'idée d'une autre personne, si on a le droit de la voir. */
  const visibleItem = (itemId: string, viewerId: string) => {
    const item = one<{ person_id: string; removed_at: number | null; received_at: number | null }>(
      `SELECT i.person_id, i.removed_at, i.received_at FROM items i WHERE i.id = ?1 AND ${visibleTo('?2')}`, itemId, viewerId,
    );
    if (!item || item.person_id === viewerId) {
      throw new UserError(404, "Cette idée n'existe plus.");
    }
    return item;
  };

  /** Les réservations de chaque idée, vues par quelqu'un : un prénom n'apparaît que si on partage un groupe. */
  function seenBy(viewerId: string, rows: GiverRow[]) {
    const known = new Map<string, boolean>([[viewerId, true]]);
    const knows = (id: string) => {
      if (!known.has(id)) known.set(id, shareGroup(viewerId, id));
      return known.get(id)!;
    };
    const byItem = new Map<string, GiverRow[]>();
    for (const row of rows) byItem.set(row.item_id, [...(byItem.get(row.item_id) ?? []), row]);
    return new Map([...byItem].map(([itemId, givers]): [string, Reservation] => {
      const others = givers.filter((giver) => giver.person_id !== viewerId);
      const visible = others.filter((giver) => knows(giver.person_id));
      const mine = givers.find((giver) => giver.person_id === viewerId);
      const first = mine ?? visible[0];
      return [itemId, {
        mine: !!mine,
        shared: !!givers[0].shared,
        given: givers.some((giver) => giver.given_at !== null),
        by: first ? { name: first.name, paper: first.paper } : null,
        others: visible.map((giver) => giver.name),
        hidden: others.length - visible.length,
      }];
    }));
  }

  /** Ce que quelqu'un offre. Ne dit jamais rien de ce qu'il va recevoir. */
  function giftsOf(personId: string): Gift[] {
    const rows = all<ItemRow & {
      removed_at: number | null; received_at: number | null; seen: string; visible: number;
      person_id: string; person_name: string; person_paper: number;
    }>(
      `SELECT ${ITEM}, i.removed_at, i.received_at, r.seen, ${visibleTo('?1')} AS visible, p.id AS person_id, p.name AS person_name, p.paper AS person_paper
       FROM reservations r JOIN items i ON i.id = r.item_id JOIN people p ON p.id = i.person_id
       WHERE r.person_id = ?1 AND (p.managed_by = ?1 OR EXISTS (
         SELECT 1 FROM memberships x JOIN memberships y ON y.group_id = x.group_id
         WHERE x.person_id = ?1 AND y.person_id = i.person_id
       )) AND ${notApart('?1', 'i.person_id')} ORDER BY p.name_key, r.created_at`, personId,
    );
    const reservations = seenBy(personId, all<GiverRow>(
      `SELECT ${GIVER} FROM reservations r JOIN people g ON g.id = r.person_id
       WHERE r.item_id IN (SELECT item_id FROM reservations WHERE person_id = ?) ORDER BY r.created_at, r.rowid`, personId,
    ));
    return rows.map((row) => {
      const { removed: sawRemoved, received: sawReceived, ...before } = JSON.parse(row.seen) as Seen;
      // Une idée devenue invisible reste telle qu'on l'avait vue : ses changements ne nous regardent plus.
      const item = row.visible ? toItem(row) : { id: row.id, ...before, favorite: false, photo: null };
      const changed = (['title', 'url', 'priceCents', 'note'] as const).some((key) => before[key] !== item[key]);
      const removed = row.removed_at !== null || !row.visible;
      const received = row.received_at !== null;
      const reservation = reservations.get(row.id)!;
      return {
        ...item,
        person: { id: row.person_id, name: row.person_name, paper: row.person_paper },
        reservation, removed, received,
        before: changed ? before : null,
        unseen: !reservation.given && (changed || (removed && !sawRemoved) || (received && !sawReceived)),
      };
    });
  }

  // --- Demandes d'idées et notifications -------------------------------------

  /** Qui attend des idées de cette personne. Une demande oubliée s'efface au bout d'un mois. */
  const asksFor = (personId: string) =>
    all<{ id: string; name: string }>(
      `SELECT p.id, p.name FROM asks a JOIN people p ON p.id = a.from_id
       WHERE a.to_id = ? AND a.closed_at IS NULL AND a.asked_at > ? ORDER BY a.asked_at`, personId, Date.now() - 30 * DAY,
    ).filter((from) => shareGroup(from.id, personId)).map((from) => from.name);

  /** Condition SQL : la demande « a » a reçu une idée que la personne qui a demandé peut encore voir. */
  const ANSWERED = `a.answered_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM items i WHERE i.person_id = a.to_id AND i.created_at >= a.asked_at
      AND i.removed_at IS NULL AND i.received_at IS NULL AND ${visibleTo('a.from_id')}
  )`;

  /** Les listes où des idées sont arrivées depuis ma demande, et que je n'ai pas encore ouvertes. */
  const answersFor = (personId: string) =>
    all<{ to_id: string }>(`SELECT a.to_id FROM asks a WHERE a.from_id = ? AND a.unread = 1 AND ${ANSWERED}`, personId)
      .map((row) => row.to_id).filter((id) => shareGroup(personId, id));

  /** Une idée vient d'arriver dans cette liste : renvoie ceux qui l'attendaient et peuvent la voir. Une seule fois par demande. */
  function answerAsks(ownerId: string, itemId: string) {
    const now = Date.now();
    const from = all<{ from_id: string }>(
      `SELECT a.from_id FROM asks a WHERE a.to_id = ?1 AND a.answered_at IS NULL AND a.asked_at > ?2
         AND EXISTS (SELECT 1 FROM items i WHERE i.id = ?3 AND ${visibleTo('a.from_id')})`, ownerId, now - 30 * DAY, itemId,
    ).map((row) => row.from_id);
    for (const id of from) {
      run('UPDATE asks SET answered_at = ?1, unread = 1, closed_at = COALESCE(closed_at, ?1) WHERE from_id = ?2 AND to_id = ?3', now, id, ownerId);
    }
    return from;
  }

  const openReports = () => one<{ n: number }>('SELECT COUNT(*) AS n FROM reports WHERE closed_at IS NULL')!.n;

  const recentAsk = (fromId: string, toId: string) =>
    one<{ asked_at: number }>(
      'SELECT asked_at FROM asks WHERE from_id = ? AND to_id = ? AND asked_at > ?', fromId, toId, Date.now() - ASK_EVERY,
    )?.asked_at ?? null;

  async function pushKeys(): Promise<PushKeys> {
    const read = () => one<{ value: string }>("SELECT value FROM settings WHERE key = 'push'")?.value;
    // Créées une seule fois : en changer rendrait muets tous les appareils déjà inscrits.
    if (!read()) run("INSERT INTO settings (key, value) VALUES ('push', ?) ON CONFLICT(key) DO NOTHING", JSON.stringify(await createPushKeys()));
    return JSON.parse(read()!);
  }

  /** Prévient tous les appareils d'une personne. Renvoie vrai si au moins un a été joint. */
  async function notifyPerson(personId: string, message: PushMessage, contact: string) {
    const devices = all<PushDevice>('SELECT endpoint, p256dh, auth FROM push_devices WHERE person_id = ?', personId);
    if (!devices.length) return false;
    const keys = await pushKeys();
    const results = await Promise.all(devices.map(async (device) => {
      const result = await sendPush(device, message, keys, contact, web);
      if (result === 'parti') run('DELETE FROM push_devices WHERE endpoint = ?', device.endpoint);
      return result;
    }));
    return results.includes('envoyé');
  }

  // --- Application ---------------------------------------------------------

  const app = new Hono<AppEnv>().basePath('/api');

  app.onError((error, c) => {
    if (error instanceof UserError) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: "Un problème est survenu. Réessaie dans un instant." }, 500);
  });
  app.notFound((c) => c.json({ error: 'Adresse inconnue.' }, 404));

  app.use(async (c, next) => {
    // Refuse les écritures déclenchées depuis un autre site.
    if (c.req.method !== 'GET') {
      const origin = c.req.header('origin');
      if (origin && origin !== new URL(c.req.url).origin) throw new UserError(403, 'Requête refusée.');
    }
    await next();
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  });

  const readBody = async (c: Ctx): Promise<Body> => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new UserError(400, 'Requête incomplète.');
    return body as Body;
  };

  // --- Sans être connecté --------------------------------------------------

  app.get('/home', async (c) => {
    const me = await currentPerson(c);
    if (me) {
      const alerts = giftsOf(me.id).filter((gift) => gift.unseen).length;
      return c.json<Home>({
        state: 'in', me: toMe(me), groups: groupsOf(me.id), alerts, asks: asksFor(me.id), answers: answersFor(me.id), children: childrenOf(me.id),
        reports: me.is_admin ? openReports() : 0,
      });
    }
    const started = one('SELECT 1 AS ok FROM people LIMIT 1');
    return c.json<Home>({ state: started ? 'out' : 'setup' });
  });

  app.post('/setup', async (c) => {
    const body = await readBody(c);
    const name = readName(body.name);
    const groupName = readGroupName(body.groupName);
    const codeHash = await hashCode(readCode(body.code));
    const id = storage.transactionSync(() => {
      if (one('SELECT 1 AS ok FROM people LIMIT 1')) throw new UserError(409, "L'application est déjà configurée.");
      const personId = createPerson(name, codeHash, true);
      createGroup(groupName, personId);
      return personId;
    });
    await openSession(c, id);
    return c.json({ ok: true });
  });

  app.post('/login', async (c) => {
    const body = await readBody(c);
    const key = nameKey(readName(body.name));
    const code = typeof body.code === 'string' ? body.code.normalize('NFC').trim().slice(0, 100) : '';
    throttleIp(c);
    throttle(`nom:${key}`, 8);
    const person = one<PersonRow>(`SELECT ${PERSON} FROM people WHERE name_key = ? AND managed_by IS NULL`, key);
    if (!(await matchesCode(person, code)) || !person) throw new UserError(401, 'Prénom ou code incorrect.');
    run('DELETE FROM attempts WHERE key = ?', `nom:${key}`);
    await openSession(c, person.id);
    return c.json({ ok: true });
  });

  app.post('/logout', async (c) => {
    const token = getCookie(c, COOKIE);
    if (token) run('DELETE FROM sessions WHERE token_hash = ?', await hashToken(token));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/invites/:token', (c) => {
    const group = groupByInvite(c.req.param('token'));
    const owner = group
      ? one<{ name: string }>('SELECT name FROM people WHERE id = ?', group.owner_id)
      : one<{ name: string }>('SELECT name FROM people WHERE is_admin = 1 LIMIT 1');
    return c.json<Invite>({ id: group?.id ?? null, groupName: group?.name ?? null, ownerName: owner?.name ?? '' });
  });

  app.post('/invites/:token/register', async (c) => {
    const body = await readBody(c);
    const token = c.req.param('token');
    throttleIp(c);
    groupByInvite(token);
    const name = readName(body.name);
    const code = readCode(body.code);
    assertNameFree(name);
    const codeHash = await hashCode(code);
    const id = storage.transactionSync(() => {
      const group = groupByInvite(token);
      const personId = createPerson(name, codeHash, false);
      if (group) joinGroup(group.id, personId);
      return personId;
    });
    await openSession(c, id);
    return c.json({ ok: true });
  });

  app.get('/resets/:token', async (c) => c.json({ name: (await resetByToken(c.req.param('token'))).name }));

  app.post('/resets/:token', async (c) => {
    const code = readCode((await readBody(c)).code);
    throttleIp(c);
    const codeHash = await hashCode(code);
    const reset = await resetByToken(c.req.param('token'));
    storage.transactionSync(() => {
      run('UPDATE people SET code_hash = ? WHERE id = ?', codeHash, reset.person_id);
      run('DELETE FROM code_resets WHERE person_id = ?', reset.person_id);
      run('DELETE FROM sessions WHERE person_id = ?', reset.person_id);
      run('DELETE FROM push_devices WHERE person_id = ?', reset.person_id);
      run('DELETE FROM attempts WHERE key = ?', `nom:${nameKey(reset.name)}`);
    });
    await openSession(c, reset.person_id);
    return c.json({ ok: true });
  });

  // --- Tout ce qui suit exige d'être connecté ------------------------------

  app.use(async (c, next) => {
    const me = await currentPerson(c);
    if (!me) throw new UserError(401, 'Reconnecte-toi pour continuer.');
    c.set('me', me);
    await next();
  });

  const toMe = (row: PersonRow) => ({
    id: row.id, name: row.name, paper: row.paper, birthday: row.birthday, isAdmin: !!row.is_admin, reminders: !!row.reminders,
  });

  function groupsOf(personId: string): Group[] {
    const groups = all<GroupRow & { can_invite: number }>(
      `SELECT g.id, g.name, g.owner_id, g.invite_token, m.can_invite FROM groups g
       JOIN memberships m ON m.group_id = g.id WHERE m.person_id = ? ORDER BY m.joined_at, g.id`, personId,
    );
    return groups.map((group) => ({
      id: group.id,
      name: group.name,
      ownerId: group.owner_id,
      ...(group.owner_id === personId || group.can_invite ? { inviteToken: group.invite_token } : {}),
      members: all<{ id: string; name: string; paper: number; birthday: string | null; can_invite: number; manager_id: string | null; manager: string | null; ideas: number; taken: number }>(
        `SELECT p.id, p.name, p.paper, p.birthday, m.can_invite, pm.id AS manager_id, pm.name AS manager, COUNT(DISTINCT i.id) AS ideas, COUNT(DISTINCT r.item_id) AS taken
         FROM memberships m JOIN people p ON p.id = m.person_id LEFT JOIN people pm ON pm.id = p.managed_by
         LEFT JOIN items i ON i.person_id = p.id AND i.removed_at IS NULL AND i.received_at IS NULL AND ${visibleTo('?2')}
         LEFT JOIN reservations r ON r.item_id = i.id
         WHERE m.group_id = ?1 GROUP BY p.id ORDER BY p.name_key`, group.id, personId,
      ).map(({ taken, can_invite, manager_id, manager, ...person }): Member => {
        const member = {
          ...person, ...(manager_id && manager ? { managedBy: { id: manager_id, name: manager } } : {}), canInvite: person.id === group.owner_id || !!can_invite,
        };
        // Toujours nommé, pour que chacun sache qui est dans le groupe, mais sans rien de sa liste.
        if (member.id !== personId && !shareGroup(personId, member.id)) return { ...member, birthday: null, ideas: 0, free: 0, apart: true };
        // Jamais le nombre d'idées réservées sur sa propre ligne : la surprise serait éventée.
        return member.id === personId ? member : { ...member, free: member.ideas - taken, ...(recentAsk(personId, member.id) ? { asked: true as const } : {}) };
      }),
    }));
  }

  app.patch('/me', async (c) => {
    const me = c.get('me');
    const body = await readBody(c);
    const name = readName(body.name);
    const birthday = readBirthday(body.birthday);
    const paper = readPaper(body.paper);
    assertNameFree(name, me.id);
    run('UPDATE people SET name = ?, name_key = ?, birthday = ?, paper = ? WHERE id = ?', name, nameKey(name), birthday, paper, me.id);
    return c.json({ ok: true });
  });

  app.post('/me/code', async (c) => {
    const me = c.get('me');
    const body = await readBody(c);
    const next = readCode(body.next);
    throttle(`code:${me.id}`, 8);
    const current = typeof body.current === 'string' ? body.current.normalize('NFC').trim().slice(0, 100) : '';
    if (!(await matchesCode(me, current))) throw new UserError(400, 'Ton code actuel est incorrect.');
    run('UPDATE people SET code_hash = ? WHERE id = ?', await hashCode(next), me.id);
    // Déconnecte les autres appareils, puis rouvre une session sur celui-ci.
    run('DELETE FROM sessions WHERE person_id = ?', me.id);
    run('DELETE FROM push_devices WHERE person_id = ?', me.id);
    run('DELETE FROM attempts WHERE key = ?', `code:${me.id}`);
    await openSession(c, me.id);
    return c.json({ ok: true });
  });

  app.post('/me/delete', async (c) => {
    const me = c.get('me');
    const { code } = await readBody(c);
    throttle(`code:${me.id}`, 8);
    if (!(await matchesCode(me, typeof code === 'string' ? code.normalize('NFC').trim().slice(0, 100) : ''))) {
      throw new UserError(400, 'Ce code est incorrect.');
    }
    if (me.is_admin && one('SELECT 1 AS ok FROM people WHERE id <> ? AND managed_by IS NULL LIMIT 1', me.id)) {
      throw new UserError(400, "Tu administres Chut Cadeau : ton compte ne peut pas être supprimé tant que d'autres personnes l'utilisent.");
    }
    deletePerson(me.id);
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  // --- Ma liste ------------------------------------------------------------

  const itemsOf = (ownerId: string) =>
    all<ItemRow & { received_at: number | null; everywhere: number; groups: string }>(
      `SELECT ${ITEM}, i.received_at, i.everywhere, (
         SELECT json_group_array(ig.group_id) FROM item_groups ig
         JOIN memberships m ON m.group_id = ig.group_id AND m.person_id = i.person_id WHERE ig.item_id = i.id
       ) AS groups FROM items i WHERE i.person_id = ? AND i.removed_at IS NULL
       ORDER BY i.received_at DESC, i.created_at DESC, i.rowid DESC`, ownerId,
    ).map((row): MyItem => ({
      ...toItem(row), received: row.received_at !== null, groups: row.everywhere ? null : JSON.parse(row.groups),
    }));

  app.get('/items', (c) => c.json(itemsOf(c.get('me').id)));

  function setAudience(itemId: string, personId: string, groups: string[] | null | undefined) {
    if (groups === undefined) return;
    const mine = all<{ group_id: string }>('SELECT group_id FROM memberships WHERE person_id = ?', personId).map((row) => row.group_id);
    const chosen = mine.filter((id) => !groups || groups.includes(id));
    if (groups && !chosen.length) throw new UserError(400, 'Choisis au moins un groupe qui verra cette idée.');
    const everywhere = chosen.length === mine.length;
    run('UPDATE items SET everywhere = ? WHERE id = ?', everywhere ? 1 : 0, itemId);
    run('DELETE FROM item_groups WHERE item_id = ?', itemId);
    if (!everywhere) for (const groupId of chosen) run('INSERT INTO item_groups (item_id, group_id) VALUES (?, ?)', itemId, groupId);
  }

  /** Quand une idée redevient visible, sa prochaine disparition devra de nouveau être signalée. */
  const reappear = (itemId: string) =>
    run(
      `UPDATE reservations SET seen = json_set(seen, '$.removed', 0) WHERE item_id = ?1 AND EXISTS (
         SELECT 1 FROM items i WHERE i.id = ?1 AND i.removed_at IS NULL AND ${visibleTo('reservations.person_id')}
       )`, itemId,
    );

  app.post('/items', async (c) => {
    const body = await readBody(c);
    const item = readItem(body);
    const groups = readAudience(body.groups);
    const photo = readPhoto(body.photo);
    // « pour » : la liste d'un enfant dont je m'occupe.
    const owner = body.pour === undefined ? c.get('me').id : childOf(c, body.pour).id;
    const id = crypto.randomUUID();
    const waiting = storage.transactionSync(() => {
      run(
        'INSERT INTO items (id, person_id, title, url, price_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id, owner, item.title, item.url, item.priceCents, item.note, Date.now(),
      );
      setAudience(id, owner, groups);
      setPhoto(id, photo);
      return answerAsks(owner, id);
    });
    if (waiting.length) {
      const me = c.get('me');
      const child = owner === me.id ? null : one<{ name: string }>('SELECT name FROM people WHERE id = ?', owner)!.name;
      // Sans attendre l'envoi : la personne qui note ses idées n'a pas à patienter.
      void Promise.all(waiting.map((personId) => notifyPerson(personId, {
        title: child ? `${me.name} a ajouté une idée pour ${child}` : `${me.name} a ajouté une idée à sa liste`,
        body: `Tu attendais des idées : « ${item.title} ».`,
        url: `/listes/${owner}`, tag: `reponse-${owner}`,
      }, new URL(c.req.url).origin))).catch((error) => console.error(error));
    }
    return c.json({ id }, 201);
  });

  /** Vérifie que l'idée est à moi, ou à un enfant dont je m'occupe. Renvoie à qui est la liste. */
  const assertMine = (c: Ctx, itemId: string) => {
    const row = one<{ owner: string }>(
      `SELECT i.person_id AS owner FROM items i JOIN people p ON p.id = i.person_id
       WHERE i.id = ?1 AND (p.id = ?2 OR p.managed_by = ?2)`, itemId, c.get('me').id,
    );
    if (!row) throw new UserError(404, "Cette idée n'existe plus.");
    return row.owner;
  };

  function setPhoto(itemId: string, photo: Uint8Array<ArrayBuffer> | null | undefined) {
    if (photo === undefined) return;
    if (photo === null) run('DELETE FROM photos WHERE item_id = ?', itemId);
    else {
      run(
        `INSERT INTO photos (item_id, data, added_at) VALUES (?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET data = excluded.data, added_at = excluded.added_at`, itemId, photo.buffer, Date.now(),
      );
    }
  }

  const sendPhoto = (c: Ctx, itemId: string) => {
    const row = one<{ data: ArrayBuffer }>('SELECT data FROM photos WHERE item_id = ?', itemId);
    if (!row) throw new UserError(404, "Cette photo n'existe plus.");
    // L'adresse change avec la photo : l'appareil peut la garder.
    return c.body(row.data, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
  };

  app.get('/items/:id/photo', (c) => {
    const id = c.req.param('id');
    if (!one(`SELECT 1 AS ok FROM items i WHERE i.id = ?1 AND (i.person_id = ?2 OR ${visibleTo('?2')})`, id, c.get('me').id)) {
      throw new UserError(404, "Cette photo n'existe plus.");
    }
    return sendPhoto(c, id);
  });

  app.post('/preview', async (c) => {
    const { url } = await readBody(c);
    throttle(`apercu:${c.get('me').id}`, 60);
    return c.json(await preview(url, web));
  });

  app.patch('/items/:id/favorite', async (c) => {
    const { favorite } = await readBody(c);
    const id = c.req.param('id');
    assertMine(c, id);
    run('UPDATE items SET favorite = ? WHERE id = ?', favorite === true ? 1 : 0, id);
    return c.json({ ok: true });
  });

  app.patch('/items/:id', async (c) => {
    const id = c.req.param('id');
    const body = await readBody(c);
    const item = readItem(body);
    const groups = readAudience(body.groups);
    const photo = readPhoto(body.photo);
    const owner = assertMine(c, id);
    storage.transactionSync(() => {
      run('UPDATE items SET title = ?, url = ?, price_cents = ?, note = ? WHERE id = ?', item.title, item.url, item.priceCents, item.note, id);
      setAudience(id, owner, groups);
      setPhoto(id, photo);
      reappear(id);
    });
    return c.json({ ok: true });
  });

  app.delete('/items/:id', (c) => {
    const id = c.req.param('id');
    assertMine(c, id);
    // Gardée en base : on peut annuler, et la personne qui l'avait réservée doit être prévenue.
    run('UPDATE items SET removed_at = ? WHERE id = ? AND removed_at IS NULL', Date.now(), id);
    run(
      'DELETE FROM items WHERE removed_at < ? AND id NOT IN (SELECT item_id FROM reservations)', Date.now() - 30 * DAY,
    );
    return c.json({ ok: true });
  });

  app.post('/items/:id/restore', (c) => {
    const id = c.req.param('id');
    assertMine(c, id);
    run('UPDATE items SET removed_at = NULL WHERE id = ?', id);
    reappear(id);
    return c.json({ ok: true });
  });

  // Reçu : l'idée quitte la liste, sans rien dire de qui l'avait réservée ni même si elle l'était.
  app.post('/items/:id/received', (c) => {
    const id = c.req.param('id');
    assertMine(c, id);
    run('UPDATE items SET received_at = ? WHERE id = ? AND received_at IS NULL', Date.now(), id);
    return c.json({ ok: true });
  });

  app.delete('/items/:id/received', (c) => {
    const id = c.req.param('id');
    assertMine(c, id);
    run('UPDATE items SET received_at = NULL WHERE id = ?', id);
    return c.json({ ok: true });
  });

  // --- Listes d'enfants, ou de proches sans compte ---------------------------

  function childOf(c: Ctx, id: unknown) {
    const child = typeof id === 'string' && one<PersonRow>(`SELECT ${PERSON} FROM people WHERE id = ? AND managed_by = ?`, id, c.get('me').id);
    if (!child) throw new UserError(404, "Tu ne t'occupes plus de cette liste.");
    return child;
  }

  const childrenOf = (managerId: string): Child[] =>
    all<{ id: string; name: string; paper: number; birthday: string | null; ideas: number; taken: number }>(
      `SELECT p.id, p.name, p.paper, p.birthday, COUNT(DISTINCT i.id) AS ideas, COUNT(DISTINCT r.item_id) AS taken
       FROM people p LEFT JOIN items i ON i.person_id = p.id AND i.removed_at IS NULL AND i.received_at IS NULL
       LEFT JOIN reservations r ON r.item_id = i.id
       WHERE p.managed_by = ? GROUP BY p.id ORDER BY p.created_at, p.id`, managerId,
    ).map(({ taken, ...child }) => ({
      ...child, free: child.ideas - taken, groups: groupsWith(child.id).map((group) => group.id), asks: asksFor(child.id),
    }));

  /** Seulement des groupes dont je fais partie. */
  function setChildGroups(managerId: string, childId: string, wanted: string[]) {
    const mine = groupsWith(managerId).filter((group) => wanted.includes(group.id));
    for (const group of groupsWith(childId)) if (!mine.some((other) => other.id === group.id)) leaveGroup(group, childId);
    for (const group of mine) joinGroup(group.id, childId);
  }

  app.post('/children', async (c) => {
    const me = c.get('me');
    const body = await readBody(c);
    const name = readName(body.name);
    const birthday = readBirthday(body.birthday);
    const groups = readAudience(body.groups) ?? [];
    if (one<{ n: number }>('SELECT COUNT(*) AS n FROM people WHERE managed_by = ?', me.id)!.n >= MAX_CHILDREN) {
      throw new UserError(400, `Tu gères déjà ${MAX_CHILDREN} listes, c'est le maximum.`);
    }
    const id = crypto.randomUUID();
    storage.transactionSync(() => {
      // Pas de code, et une clé trop longue pour être un prénom : deux enfants peuvent s'appeler pareil.
      run(
        'INSERT INTO people (id, name, name_key, code_hash, paper, birthday, managed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, name, `enfant:${id}`, '', leastUsedPaper(), birthday, me.id, Date.now(),
      );
      setChildGroups(me.id, id, groups);
    });
    return c.json({ id }, 201);
  });

  app.patch('/children/:id', async (c) => {
    const child = childOf(c, c.req.param('id'));
    const body = await readBody(c);
    const [name, birthday, paper] = [readName(body.name), readBirthday(body.birthday), readPaper(body.paper)];
    const groups = readAudience(body.groups) ?? [];
    storage.transactionSync(() => {
      run('UPDATE people SET name = ?, birthday = ?, paper = ? WHERE id = ?', name, birthday, paper, child.id);
      setChildGroups(c.get('me').id, child.id, groups);
    });
    return c.json({ ok: true });
  });

  app.delete('/children/:id', (c) => {
    deletePerson(childOf(c, c.req.param('id')).id);
    return c.json({ ok: true });
  });

  app.get('/children/:id/items', (c) => c.json(itemsOf(childOf(c, c.req.param('id')).id)));

  // --- Les listes des autres -----------------------------------------------

  app.get('/people/:id', (c) => {
    const me = c.get('me');
    const id = c.req.param('id');
    const person = one<PersonRow>(`SELECT ${PERSON} FROM people WHERE id = ?`, id);
    // Sa propre liste passe par /items, qui ne contient aucune réservation.
    if (!person || id === me.id || !shareGroup(me.id, id)) throw new UserError(404, "Cette liste n'est pas visible.");

    const reservations = seenBy(me.id, all<GiverRow>(
      `SELECT ${GIVER} FROM reservations r JOIN people g ON g.id = r.person_id JOIN items i ON i.id = r.item_id
       WHERE i.person_id = ? ORDER BY r.created_at, r.rowid`, id,
    ));
    const items = all<ItemRow>(
      `SELECT ${ITEM} FROM items i WHERE i.person_id = ?1 AND i.removed_at IS NULL AND i.received_at IS NULL
         AND ${visibleTo('?2')} ORDER BY i.created_at DESC, i.rowid DESC`, id, me.id,
    ).map((row): ReservableItem => ({ ...toItem(row), reservation: reservations.get(row.id) ?? null }));
    return c.json<PersonList>({
      id, name: person.name, paper: person.paper, birthday: person.birthday, items, askedAt: recentAsk(me.id, id),
      answered: !!one(`SELECT 1 AS ok FROM asks a WHERE a.from_id = ? AND a.to_id = ? AND ${ANSWERED}`, me.id, id),
      managedBy: managerOf(person),
      // Pour la liste d'un enfant, c'est la personne qui s'en occupe qui compte.
      isAdmin: !!one('SELECT 1 AS ok FROM people WHERE id = ? AND is_admin = 1', person.managed_by ?? id),
    });
  });

  const managerOf = (person: PersonRow) =>
    person.managed_by ? one<{ id: string; name: string }>('SELECT id, name FROM people WHERE id = ?', person.managed_by) ?? null : null;

  // Toujours possible, même quand la liste est pleine : une demande ne doit pas laisser deviner que tout est réservé.
  app.post('/people/:id/ask', async (c) => {
    const me = c.get('me');
    const id = c.req.param('id');
    const person = one<PersonRow>(`SELECT ${PERSON} FROM people WHERE id = ?`, id);
    if (!person || id === me.id || !shareGroup(me.id, id)) throw new UserError(404, "Cette liste n'est pas visible.");
    if (person.managed_by === me.id) throw new UserError(400, "C'est toi qui t'occupes de cette liste.");
    if (recentAsk(me.id, id)) throw new UserError(409, `Tu as déjà demandé des idées à ${person.name} cette semaine.`);
    run(
      `INSERT INTO asks (from_id, to_id, asked_at) VALUES (?, ?, ?)
       ON CONFLICT(from_id, to_id) DO UPDATE SET asked_at = excluded.asked_at, closed_at = NULL, answered_at = NULL, unread = 0`, me.id, id, Date.now(),
    );
    // Pour un enfant, c'est la personne qui s'occupe de sa liste qui est prévenue.
    const notified = await notifyPerson(person.managed_by ?? id, {
      title: person.managed_by ? `${me.name} aimerait des idées pour ${person.name}` : `${me.name} aimerait des idées pour ta liste`,
      body: person.managed_by ? 'Note ce qui lui ferait plaisir, même en deux mots.' : 'Note ce qui te ferait plaisir, même en deux mots.',
      url: person.managed_by ? `/listes/${id}` : '/', tag: `demande-${me.id}-${id}`,
    }, new URL(c.req.url).origin);
    return c.json({ notified });
  });

  /** J'ai ouvert cette liste : la réponse à ma demande n'est plus une nouveauté. */
  app.post('/people/:id/seen', (c) => {
    run('UPDATE asks SET unread = 0 WHERE from_id = ? AND to_id = ?', c.get('me').id, c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/asks/close', async (c) => {
    const { pour } = await readBody(c);
    const to = pour === undefined ? c.get('me').id : childOf(c, pour).id;
    run('UPDATE asks SET closed_at = ? WHERE to_id = ? AND closed_at IS NULL', Date.now(), to);
    return c.json({ ok: true });
  });

  // --- Bloquer et signaler ---------------------------------------------------

  app.get('/blocks', (c) =>
    c.json(all<Blocked>(
      'SELECT p.id, p.name, p.paper FROM blocks b JOIN people p ON p.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY p.name_key', c.get('me').id,
    )));

  app.post('/people/:id/block', (c) => {
    const me = c.get('me').id;
    const target = c.req.param('id');
    // Bloquer depuis la liste d'un enfant bloque la personne qui s'en occupe, et toutes ses listes.
    const id = one<{ id: string }>('SELECT COALESCE(managed_by, id) AS id FROM people WHERE id = ?', target)?.id;
    if (!id || id === me || !sameGroup(me, target)) throw new UserError(404, "Cette liste n'est pas visible.");
    storage.transactionSync(() => {
      run('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', me, id, Date.now());
      // Comme en quittant un groupe : ce qui restait à offrir entre ces deux personnes est libéré.
      run(
        `DELETE FROM reservations WHERE given_at IS NULL AND (
           (person_id = ?1 AND item_id IN (SELECT i.id FROM items i JOIN people p ON p.id = i.person_id WHERE p.id = ?2 OR p.managed_by = ?2))
           OR (person_id = ?2 AND item_id IN (SELECT i.id FROM items i JOIN people p ON p.id = i.person_id WHERE p.id = ?1 OR p.managed_by = ?1))
         )`, me, id,
      );
    });
    return c.json({ ok: true });
  });

  app.delete('/people/:id/block', (c) => {
    run('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', c.get('me').id, c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/reports', async (c) => {
    const me = c.get('me').id;
    const report = readReport(await readBody(c));
    if (report.personId === me || manages(me, report.personId) || !shareGroup(me, report.personId)) throw new UserError(404, "Cette liste n'est pas visible.");
    if (report.itemId && visibleItem(report.itemId, me).person_id !== report.personId) throw new UserError(404, "Cette idée n'existe plus.");
    throttle(`signalement:${me}`, 10);
    run(
      `INSERT INTO reports (id, reporter_id, person_id, item_id, item, reason, details, created_at) VALUES (?1, ?2, ?3, ?4, (
         SELECT json_object('title', title, 'url', url, 'note', note) FROM items WHERE id = ?4
       ), ?5, ?6, ?7)`,
      crypto.randomUUID(), me, report.personId, report.itemId, report.reason, report.details, Date.now(),
    );
    return c.json({ ok: true }, 201);
  });

  // --- Notifications ---------------------------------------------------------

  app.patch('/me/reminders', async (c) => {
    const { on } = await readBody(c);
    run('UPDATE people SET reminders = ? WHERE id = ?', on === true ? 1 : 0, c.get('me').id);
    return c.json({ ok: true });
  });

  app.get('/push/key', async (c) => c.json({ key: (await pushKeys()).publicKey }));

  // Un appareil prévient la dernière personne qui s'y est inscrite.
  app.post('/push/devices', async (c) => {
    const me = c.get('me').id;
    const device = readPushDevice(await readBody(c));
    // Les rappels partent sans qu'une page soit ouverte : on garde l'adresse du site, exigée par ces services.
    run("INSERT INTO settings (key, value) VALUES ('origin', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", new URL(c.req.url).origin);
    run(
      `INSERT INTO push_devices (endpoint, person_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET person_id = excluded.person_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      device.endpoint, me, device.p256dh, device.auth, Date.now(),
    );
    run(
      `DELETE FROM push_devices WHERE person_id = ?1 AND endpoint NOT IN (
         SELECT endpoint FROM push_devices WHERE person_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2
       )`, me, MAX_DEVICES,
    );
    return c.json({ ok: true });
  });

  app.post('/push/devices/remove', async (c) => {
    run('DELETE FROM push_devices WHERE endpoint = ? AND person_id = ?', readEndpoint((await readBody(c)).endpoint), c.get('me').id);
    return c.json({ ok: true });
  });

  // « shared » : ouvrir le cadeau à plusieurs, ou participer s'il l'est déjà.
  app.post('/items/:id/reservation', async (c) => {
    const me = c.get('me');
    const id = c.req.param('id');
    const { shared } = await readBody(c);
    // Aucune attente à partir d'ici : deux réservations simultanées passent l'une après l'autre.
    const item = visibleItem(id, me.id);
    if (item.removed_at) throw new UserError(409, "Cette idée vient d'être retirée de la liste.");
    if (item.received_at) throw new UserError(409, "Ce cadeau vient d'être reçu.");
    const rows = all<{ person_id: string; shared: number; given_at: number | null }>(
      'SELECT person_id, shared, given_at FROM reservations WHERE item_id = ?', id,
    );
    if (rows.some((row) => row.given_at !== null)) throw new UserError(409, 'Ce cadeau a déjà été offert.');
    const others = rows.filter((row) => row.person_id !== me.id);
    if (others.some((row) => !row.shared)) throw new UserError(409, "Quelqu'un vient de réserver cette idée.");
    if (others.length && shared !== true) throw new UserError(409, 'Ce cadeau se fait maintenant à plusieurs. Tu peux participer.');
    run(
      `INSERT INTO reservations (item_id, person_id, created_at, shared, seen)
       SELECT i.id, ?, ?, ?, ${SNAPSHOT} FROM items i WHERE i.id = ?
       ON CONFLICT(item_id, person_id) DO UPDATE SET shared = excluded.shared`,
      me.id, Date.now(), shared === true ? 1 : 0, id,
    );
    return c.json({ ok: true });
  });

  app.delete('/items/:id/reservation', (c) => {
    run('DELETE FROM reservations WHERE item_id = ? AND person_id = ?', c.req.param('id'), c.get('me').id);
    return c.json({ ok: true });
  });

  const assertGiving = (c: Ctx, itemId: string) => {
    const me = c.get('me').id;
    // L'idée a pu disparaître de la liste entre-temps : il suffit d'avoir encore un groupe commun.
    const row = one<{ owner: string }>(
      `SELECT i.person_id AS owner FROM reservations r JOIN items i ON i.id = r.item_id
       WHERE r.item_id = ? AND r.person_id = ?`, itemId, me,
    );
    if (!row || !shareGroup(me, row.owner)) throw new UserError(404, "Tu n'offres plus ce cadeau.");
  };

  // Un cadeau à plusieurs est offert une seule fois : pour tous les participants d'un coup.
  app.post('/items/:id/reservation/given', (c) => {
    const id = c.req.param('id');
    assertGiving(c, id);
    run('UPDATE reservations SET given_at = ? WHERE item_id = ? AND given_at IS NULL', Date.now(), id);
    return c.json({ ok: true });
  });

  app.delete('/items/:id/reservation/given', (c) => {
    const id = c.req.param('id');
    assertGiving(c, id);
    run('UPDATE reservations SET given_at = NULL WHERE item_id = ?', id);
    return c.json({ ok: true });
  });

  /** « J'ai vu » : la version actuelle de l'idée devient la référence. */
  app.post('/items/:id/reservation/seen', (c) => {
    const id = c.req.param('id');
    assertGiving(c, id);
    run(
      `UPDATE reservations SET seen = (
         SELECT CASE WHEN ${visibleTo('?2')} THEN ${SNAPSHOT} ELSE json_set(reservations.seen, '$.removed', 1) END
         FROM items i WHERE i.id = reservations.item_id
       ) WHERE item_id = ?1 AND person_id = ?2`, id, c.get('me').id,
    );
    return c.json({ ok: true });
  });

  app.get('/gifts', (c) => c.json(giftsOf(c.get('me').id)));

  // --- Groupes -------------------------------------------------------------

  app.post('/groups', async (c) => {
    const name = readGroupName((await readBody(c)).name);
    const id = storage.transactionSync(() => createGroup(name, c.get('me').id));
    return c.json({ id }, 201);
  });

  app.patch('/groups/:id', async (c) => {
    const name = readGroupName((await readBody(c)).name);
    const group = groupOwnedBy(c.req.param('id'), c.get('me').id);
    run('UPDATE groups SET name = ? WHERE id = ?', name, group.id);
    return c.json({ ok: true });
  });

  app.post('/groups/:id/invite', (c) => {
    const group = groupOwnedBy(c.req.param('id'), c.get('me').id);
    run('UPDATE groups SET invite_token = ? WHERE id = ?', randomToken(16), group.id);
    return c.json({ ok: true });
  });

  // Confier le lien d'invitation à un membre, ou le lui reprendre. Seule la personne qui gère peut changer le lien.
  app.patch('/groups/:id/members/:personId', async (c) => {
    const { canInvite } = await readBody(c);
    if (typeof canInvite !== 'boolean') throw new UserError(400, 'Requête incomplète.');
    const group = groupOwnedBy(c.req.param('id'), c.get('me').id);
    const personId = c.req.param('personId');
    if (!one('SELECT 1 AS ok FROM memberships m JOIN people p ON p.id = m.person_id WHERE m.group_id = ? AND p.id = ? AND p.managed_by IS NULL', group.id, personId)) {
      throw new UserError(404, 'Cette personne ne fait plus partie du groupe.');
    }
    run('UPDATE memberships SET can_invite = ? WHERE group_id = ? AND person_id = ?', canInvite ? 1 : 0, group.id, personId);
    return c.json({ ok: true });
  });

  app.delete('/groups/:id/members/:personId', (c) => {
    const me = c.get('me');
    const personId = c.req.param('personId');
    const group = one<GroupRow>(
      `SELECT g.id, g.name, g.owner_id, g.invite_token FROM groups g JOIN memberships m ON m.group_id = g.id
       WHERE g.id = ? AND m.person_id = ?`, c.req.param('id'), me.id,
    );
    if (!group) throw new UserError(404, "Ce groupe n'existe plus.");
    if (personId !== me.id && group.owner_id !== me.id) {
      throw new UserError(403, 'Seule la personne qui gère le groupe peut faire ça.');
    }
    storage.transactionSync(() => leaveGroup(group, personId));
    return c.json({ ok: true });
  });

  app.post('/invites/:token/join', (c) => {
    const group = groupByInvite(c.req.param('token'));
    if (group) joinGroup(group.id, c.get('me').id);
    return c.json({ ok: true });
  });

  // --- Administration des comptes ------------------------------------------

  app.use('/accounts/*', async (c, next) => {
    if (!c.get('me').is_admin) throw new UserError(403, "Réservé à la personne qui administre l'application.");
    await next();
  });

  app.get('/accounts/invite', (c) => c.json({ token: siteInvite() }));

  // Crée le lien sans groupe, ou le remplace : l'ancien ne marche plus.
  app.post('/accounts/invite', (c) => {
    run(
      `INSERT INTO settings (key, value) VALUES ('invite', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`, randomToken(16),
    );
    return c.json({ ok: true });
  });

  app.get('/accounts/reports', (c) =>
    c.json(all<{
      id: string; reporter: string | null; person_id: string; person: string; manager: string | null; reason: string; details: string | null;
      created_at: number; item: string | null; present: number; photo: number;
    }>(
      `SELECT r.id, f.name AS reporter, r.person_id, p.name AS person, pm.name AS manager, r.reason, r.details, r.created_at, r.item,
         EXISTS (SELECT 1 FROM items i WHERE i.id = r.item_id AND i.removed_at IS NULL) AS present,
         EXISTS (SELECT 1 FROM photos ph WHERE ph.item_id = r.item_id) AS photo
       FROM reports r JOIN people p ON p.id = r.person_id LEFT JOIN people pm ON pm.id = p.managed_by LEFT JOIN people f ON f.id = r.reporter_id
       WHERE r.closed_at IS NULL ORDER BY r.created_at`,
    ).map((row): Report => ({
      id: row.id, from: row.reporter, person: { id: row.person_id, name: row.person, manager: row.manager }, reason: row.reason as ReportReason,
      details: row.details, at: row.created_at, item: row.item ? { ...JSON.parse(row.item), present: !!row.present, photo: !!row.photo } : null,
    }))));

  app.post('/accounts/reports/:id/close', (c) => {
    run('UPDATE reports SET closed_at = ? WHERE id = ? AND closed_at IS NULL', Date.now(), c.req.param('id'));
    return c.json({ ok: true });
  });

  app.get('/accounts/reports/:id/photo', (c) =>
    sendPhoto(c, one<{ item_id: string }>('SELECT item_id FROM reports WHERE id = ? AND item_id IS NOT NULL', c.req.param('id'))?.item_id ?? ''));

  // Retire l'idée signalée. Seulement par un signalement : on ne parcourt pas les listes des autres.
  app.post('/accounts/reports/:id/remove-item', (c) => {
    run(
      'UPDATE items SET removed_at = ? WHERE removed_at IS NULL AND id = (SELECT item_id FROM reports WHERE id = ?)', Date.now(), c.req.param('id'),
    );
    return c.json({ ok: true });
  });

  app.get('/accounts/all', (c) =>
    c.json(all<{ id: string; name: string; paper: number; is_admin: number; groups: string | null }>(
      `SELECT p.id, p.name, p.paper, p.is_admin,
         (SELECT json_group_array(g.name) FROM memberships m JOIN groups g ON g.id = m.group_id WHERE m.person_id = p.id) AS groups
       FROM people p WHERE p.managed_by IS NULL ORDER BY p.name_key`,
    ).map((row): Account => ({
      id: row.id, name: row.name, paper: row.paper, isAdmin: !!row.is_admin, groups: JSON.parse(row.groups ?? '[]'),
    }))));

  app.post('/accounts/:id/reset', async (c) => {
    const id = c.req.param('id');
    const token = randomToken();
    const tokenHash = await hashToken(token);
    if (!one('SELECT 1 AS ok FROM people WHERE id = ? AND managed_by IS NULL', id)) throw new UserError(404, "Ce compte n'existe plus.");
    storage.transactionSync(() => {
      run('DELETE FROM code_resets WHERE person_id = ? OR expires_at < ?', id, Date.now());
      run('INSERT INTO code_resets (token_hash, person_id, expires_at) VALUES (?, ?, ?)', tokenHash, id, Date.now() + 7 * DAY);
    });
    return c.json({ token });
  });

  app.delete('/accounts/:id', (c) => {
    const id = c.req.param('id');
    if (id === c.get('me').id) throw new UserError(400, 'Tu ne peux pas supprimer ton propre compte administrateur.');
    deletePerson(id);
    return c.json({ ok: true });
  });

  /** Une fois par jour : prévient deux semaines, puis trois jours avant chaque anniversaire. */
  async function remindBirthdays(now = Date.now()) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(now);
    const read = (key: string) => one<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value;
    if (read('reminded') === today) return 0;
    run("INSERT INTO settings (key, value) VALUES ('reminded', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", today);

    let sent = 0;
    for (const { days, when } of [{ days: 14, when: 'dans 2 semaines' }, { days: 3, when: 'dans 3 jours' }]) {
      const date = new Date(Date.parse(today) + days * DAY);
      const key = date.toISOString().slice(5, 10);
      const leap = new Date(Date.UTC(date.getUTCFullYear(), 1, 29)).getUTCMonth() === 1;
      // Sans 29 février cette année-là, on le fête le 28.
      const dates = key === '02-28' && !leap ? [key, '02-29'] : [key];
      for (const birthday of dates) {
        for (const person of all<PersonRow>(`SELECT ${PERSON} FROM people WHERE birthday = ?`, birthday)) {
          for (const watcher of all<{ id: string }>(
            `SELECT p.id FROM people p WHERE p.reminders = 1 AND p.id <> ?1 AND p.id <> COALESCE(?2, '')
               AND EXISTS (SELECT 1 FROM push_devices d WHERE d.person_id = p.id)`, person.id, person.managed_by,
          )) {
            if (!shareGroup(watcher.id, person.id)) continue;
            const { planned, free } = one<{ planned: number; free: number }>(
              `SELECT COUNT(DISTINCT CASE WHEN r.person_id = ?2 AND r.given_at IS NULL THEN i.id END) AS planned,
                 COUNT(DISTINCT CASE WHEN r.item_id IS NULL THEN i.id END) AS free
               FROM items i LEFT JOIN reservations r ON r.item_id = i.id
               WHERE i.person_id = ?1 AND i.removed_at IS NULL AND i.received_at IS NULL AND ${visibleTo('?2')}`, person.id, watcher.id,
            )!;
            const reached = await notifyPerson(watcher.id, {
              title: `Anniversaire ${/^[aeiouàâäéèêëîïôöùûü]/i.test(person.name) ? "d'" : 'de '}${person.name} ${when}`,
              body: planned ? 'Tu as déjà réservé un cadeau.'
                : free ? `Il reste ${free} ${free > 1 ? 'idées libres' : 'idée libre'} dans sa liste.`
                : 'Regarde sa liste, ou demande des idées.',
              url: `/listes/${person.id}`, tag: `anniversaire-${person.id}`,
            }, read('origin') ?? 'https://github.com/mguerin8522-star/bolduc');
            if (reached) sent++;
          }
        }
      }
    }
    return sent;
  }

  return { app, remindBirthdays };
}
