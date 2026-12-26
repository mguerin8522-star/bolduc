import { useEffect, useState, useSyncExternalStore } from 'react';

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

type Entry = { data?: unknown; error?: ApiFailure; request: number; mounted: number };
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
  try {
    const data = await request('GET', path);
    if (isLatest()) update(path, { data, error: undefined });
  } catch (error) {
    if (isLatest()) update(path, { error: error as ApiFailure });
  }
}

/** Recharge tout ce qui est affiché. */
export const refresh = () =>
  Promise.all([...cache].filter(([, entry]) => entry.mounted > 0).map(([path]) => load(path)));

/** Oublie tout, par exemple au changement de compte sur le même appareil. */
export function forget() {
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

// --- Écritures ----------------------------------------------------------------

export const post = <T = unknown>(path: string, body: unknown = {}) => request<T>('POST', path, body);
export const patch = (path: string, body: unknown) => request('PATCH', path, body);
export const del = (path: string) => request('DELETE', path);

/** Exécute une action une seule fois à la fois, puis rafraîchit l'écran. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
      return true;
    } catch (failure) {
      setError(failure instanceof ApiFailure ? failure.message : 'Un problème est survenu. Réessaie dans un instant.');
      if (failure instanceof ApiFailure && [404, 409].includes(failure.status)) void refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error };
}
