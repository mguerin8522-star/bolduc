/**
 * Une demande qui attend le code reçu par e-mail. Gardée sur l'appareil : le téléphone peut fermer
 * Chut Cadeau pendant qu'on lit ses e-mails, et il faut pouvoir taper le code en revenant.
 */
export type Waiting = { kind: 'inscription' | 'oubli'; id: string; email: string; until: number };

const KEY = 'chutcadeau:code-attendu';
const MINUTES = 30;
let memory: Waiting | null = null;

export function waitingFor(kind: Waiting['kind']): Waiting | null {
  let waiting = memory;
  try { waiting = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? memory; } catch { /* Le double en mémoire suffit. */ }
  return waiting?.kind === kind && waiting.until > Date.now() ? waiting : null;
}

export function keepWaiting(waiting: Omit<Waiting, 'until'>) {
  memory = { ...waiting, until: Date.now() + MINUTES * 60_000 };
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* Navigation privée : il faudra rester sur la page. */ }
  return memory;
}

export function stopWaiting() {
  memory = null;
  try { localStorage.removeItem(KEY); } catch { /* Rien à effacer. */ }
}
