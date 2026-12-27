/**
 * Dernière version connue des listes, gardée sur l'appareil pour les consulter sans réseau.
 * Change le numéro quand la forme des données change : les anciennes copies seront oubliées.
 */
const PREFIX = 'chutcadeau:copie:';
const CURRENT = `${PREFIX}6:`;

/** Uniquement les listes : ni liens d'invitation à part, ni comptes. */
const isKept = (path: string) => /^\/(home|items|gifts|people\/[^/]+|children\/[^/]+\/items)$/.test(path);

export type Copy = { at: number; data: unknown };

export function readCopy(path: string): Copy | undefined {
  if (!isKept(path)) return undefined;
  try { return JSON.parse(localStorage.getItem(CURRENT + path) ?? 'null') ?? undefined; } catch { return undefined; }
}

export function saveCopy(path: string, copy: Copy) {
  if (!isKept(path)) return;
  try { localStorage.setItem(CURRENT + path, JSON.stringify(copy)); } catch { /* Stockage plein ou refusé : tant pis pour le hors connexion. */ }
}

/** Efface les copies, sauf celles des chemins à garder. */
export function dropCopies(keep: (path: string) => boolean = () => false) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX) && !(key.startsWith(CURRENT) && keep(key.slice(CURRENT.length)))) localStorage.removeItem(key);
    }
  } catch { /* Rien à effacer si le stockage est refusé. */ }
}
