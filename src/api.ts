import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Home } from '../shared/types.ts';
import { dropCopies, readCopy, saveCopy } from './copies.ts';
import { dropAllDrafts } from './drafts.ts';

export type Session = Extract<Home, { state: 'in' }>;

export class ApiFailure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure(0, 'Pas de connexion internet. Réessaie dans un instant.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Session expirée ou compte supprimé : on revient à l'écran de connexion.
    if (response.status === 401 && path !== '/login') void load('/home');
    throw new ApiFailure(response.status, data?.error ?? 'Un problème est survenu. Réessaie dans un instant.');
  }
  return data as T;
}

// --- Lectures : gardées en mémoire et rafraîchies après chaque action ---------

type Entry = {
  data?: unknown; error?: ApiFailure; request: number; mounted: number;
  /** Quand le serveur a donné ces données. */
  at?: number;
  /** Le réseau manque ou tarde : ce qui est affiché n'est peut-être plus à jour. */
  late?: boolean;
};
const SLOW = 2500;
const EMPTY: Entry = { request: 0, mounted: 0 };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();

function update(path: string, change: Partial<Entry>) {
  cache.set(path, { ...(cache.get(path) ?? EMPTY), ...change });
  for (const listener of listeners) listener();
}

async function load(path: string) {
  const ticket = (cache.get(path)?.request ?? 0) + 1;
  update(path, { request: ticket });
  // Une réponse partie avant la dernière demande est périmée : on l'ignore.
  const isLatest = () => cache.get(path)?.request === ticket;
  function fallBack() {
    if (!isLatest()) return;
    if (cache.get(path)?.data !== undefined) return update(path, { late: true });
    const copy = readCopy(path);
    if (copy) update(path, { ...copy, late: true });
  }
  const timer = setTimeout(fallBack, SLOW);
  try {
    const data = await request('GET', path);
    if (!isLatest()) return;
    const copy = { data, at: Date.now() };
    if (path === '/home') tidyCopies(data as Home);
    if (path !== '/home' || (data as Home).state === 'in') saveCopy(path, copy);
    update(path, { ...copy, error: undefined, late: false });
  } catch (failure) {
    const error = failure as ApiFailure;
    if (error.status === 0) fallBack();
    else if (error.status === 404) dropCopies((kept) => kept !== path);
    if (isLatest()) update(path, { error });
  } finally {
    clearTimeout(timer);
  }
}

/** Ne garde sur l'appareil que ce que la personne connectée peut encore voir. */
function tidyCopies(home: Home) {
  if (home.state !== 'in') {
    dropCopies();
    dropAllDrafts();
    return;
  }
  const previous = readCopy('/home')?.data as Home | undefined;
  if (previous?.state === 'in' && previous.me.id !== home.me.id) {
    dropCopies();
    dropAllDrafts();
  }
  const visible = new Set(listsOf(home));
  dropCopies((path) => !/^\/(people|children)\//.test(path) || visible.has(path));
}

/** Les adresses de toutes les listes que cette personne peut ouvrir, à part la sienne. */
const listsOf = (home: Session) => [
  ...home.children.flatMap(({ id }) => [`/people/${id}`, `/children/${id}/items`]),
  ...home.followed.map(({ id }) => `/people/${id}`),
  ...new Set(home.groups.flatMap((group) => group.members)
    .filter((member) => !member.apart && member.id !== home.me.id && member.managedBy?.id !== home.me.id).map((member) => `/people/${member.id}`)),
];

/** Recharge tout ce qui est affiché. */
export const refresh = () =>
  Promise.all([...cache].filter(([, entry]) => entry.mounted > 0).map(([path]) => load(path)));

/** Oublie tout, par exemple au changement de compte sur le même appareil. */
export function forget() {
  dropCopies();
  dropAllDrafts();
  for (const [path, entry] of cache) if (path !== '/home') cache.set(path, { ...EMPTY, mounted: entry.mounted, request: entry.request + 1 });
  return load('/home');
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useApi<T>(path: string) {
  const entry = useSyncExternalStore(subscribe, () => cache.get(path) ?? EMPTY);
  useEffect(() => {
    update(path, { mounted: (cache.get(path)?.mounted ?? 0) + 1 });
    void load(path);
    return () => update(path, { mounted: cache.get(path)!.mounted - 1 });
  }, [path]);
  return { data: entry.data as T | undefined, error: entry.error };
}

/** De quand date ce qui est affiché, si le réseau manque. null quand tout est à jour. */
export const useLateSince = () =>
  useSyncExternalStore(subscribe, () => {
    const dates = [...cache.values()].filter((entry) => entry.mounted > 0 && entry.late && entry.at).map((entry) => entry.at!);
    return dates.length ? Math.min(...dates) : null;
  });

let preparedAt = 0;
/** Charge d'avance toutes les listes : elles s'ouvrent aussitôt, et restent lisibles sans réseau. */
export async function prepare(home: Home) {
  if (home.state !== 'in' || Date.now() - preparedAt < 30 * 60 * 1000) return;
  preparedAt = Date.now();
  // L'une après l'autre, pour ne pas gêner ce que la personne est en train de faire.
  for (const path of ['/items', '/gifts', ...listsOf(home)]) {
    if (!cache.get(path)?.mounted) await load(path);
  }
}

// On retrouve l'application à jour en revenant dessus.
let lastReturn = 0;
function onReturn() {
  // Le navigateur signale souvent le même retour deux fois (visibilité, puis focus) : un seul chargement suffit.
  if (document.visibilityState !== 'visible' || Date.now() - lastReturn < 1000) return;
  lastReturn = Date.now();
  void refresh();
}
document.addEventListener('visibilitychange', onReturn);
window.addEventListener('focus', onReturn);
window.addEventListener('online', () => void refresh());

// --- Écritures ----------------------------------------------------------------

export const get = <T>(path: string) => request<T>('GET', path);
export const post = <T = unknown>(path: string, body: unknown = {}) => request<T>('POST', path, body);
export const patch = (path: string, body: unknown) => request('PATCH', path, body);
export const del = (path: string) => request('DELETE', path);

/** Montre tout de suite le résultat attendu. Renvoie de quoi revenir en arrière si le serveur refuse. */
export function preview<T>(path: string, change: (data: T) => T) {
  const entry = cache.get(path);
  if (entry?.data === undefined) return () => {};
  const before = entry.data;
  // Une réponse déjà en route ne connaît pas encore cette action : elle sera ignorée.
  const ticket = entry.request + 1;
  update(path, { data: change(before as T), request: ticket });
  return () => {
    if (cache.get(path)?.request === ticket) update(path, { data: before });
  };
}

/** Exécute une action une seule fois à la fois, puis rafraîchit l'écran. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<unknown>, show?: () => () => void) {
    if (busy) return false;
    setBusy(true);
    setError('');
    const undo = show?.();
    try {
      await action();
      await refresh();
      return true;
    } catch (failure) {
      undo?.();
      setError(failure instanceof ApiFailure ? failure.message : 'Un problème est survenu. Réessaie dans un instant.');
      if (failure instanceof ApiFailure && (undo ? failure.status > 0 : [404, 409].includes(failure.status))) void refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error };
}
