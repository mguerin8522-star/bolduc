import { useState, useSyncExternalStore } from 'react';
import { type Session, get, patch, post, refresh, useAction } from './api.ts';
import { isApple, isInstalled, useShowsInstall } from './install.tsx';
import { navigate } from './router.tsx';
import { Icon, Problem } from './ui.tsx';

/** « ailleurs » : iPhone hors de l'écran d'accueil, où Apple ne permet pas les notifications. */
type State = 'inconnu' | 'impossible' | 'ailleurs' | 'refusé' | 'inactif' | 'actif';

const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let state: State = supported ? 'inconnu' : isApple && !isInstalled() ? 'ailleurs' : 'impossible';
const listeners = new Set<() => void>();
const useNotifications = () =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => void listeners.delete(listener); }, () => state);

function setState(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

/** Le service qui reçoit les notifications peut manquer, par exemple en navigation privée. */
const registration = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Les notifications ne sont pas disponibles pour l'instant. Recharge la page et réessaie.")), 8000)),
]);

const register = (subscription: PushSubscription) => {
  const { endpoint, keys } = subscription.toJSON();
  return post('/push/devices', { endpoint, keys });
};

/** À l'ouverture : l'appareil inscrit prévient bien la personne connectée. */
export async function syncDevice() {
  if (!supported) return;
  if (Notification.permission === 'denied') return setState('refusé');
  try {
    const subscription = await (await registration()).pushManager.getSubscription();
    if (subscription && Notification.permission === 'granted') await register(subscription);
    setState(subscription ? 'actif' : 'inactif');
  } catch {
    // Sans réseau, on réessaiera à la prochaine ouverture.
  }
}

async function enable() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    setState(permission === 'denied' ? 'refusé' : 'inactif');
    if (permission === 'denied') return;
    throw new Error("Rien n'est activé : il faut accepter la demande du navigateur.");
  }
  const { pushManager } = await registration();
  const options = { userVisibleOnly: true, applicationServerKey: (await get<{ key: string }>('/push/key')).key };
  const subscription = await pushManager.subscribe(options).catch(async (error: Error) => {
    // Une ancienne inscription, faite avec une autre clé, bloque la nouvelle.
    const old = await pushManager.getSubscription();
    if (!old) throw new Error('Ce navigateur a refusé d\'activer les notifications.', { cause: error });
    await old.unsubscribe();
    return pushManager.subscribe(options);
  });
  await register(subscription);
  // Annoncé juste avant l'activation ; se décoche ensuite dans le profil.
  await patch('/me/reminders', { on: true });
  setState('actif');
  await refresh();
}

async function disable() {
  const subscription = await (await registration()).pushManager.getSubscription();
  if (subscription) {
    await post('/push/devices/remove', { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  setState('inactif');
}

/** Après une déconnexion : cet appareil ne doit plus rien recevoir pour la personne qui le quitte. */
export async function forgetDevice() {
  if (!supported || state !== 'actif') return;
  try {
    await (await (await registration()).pushManager.getSubscription())?.unsubscribe();
    setState('inactif');
  } catch { /* Le serveur oubliera l'appareil au premier envoi refusé. */ }
}

if (supported) {
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    void refresh();
    // Un formulaire ouvert passe avant : on ne change pas de page sous les doigts.
    if (typeof data?.open === 'string' && !document.querySelector('dialog[open]')) navigate(data.open);
  });
}

function Switch({ children, action, primary }: { children: string; action: () => Promise<void>; primary?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    await action().catch((failure: Error) => setError(failure.message));
    setBusy(false);
  }
  return (
    <>
      <div className="actions"><button type="button" className={primary ? 'primary' : 'plain'} disabled={busy} onClick={() => void go()}>{children}</button></div>
      <Problem>{error}</Problem>
    </>
  );
}

const DISMISSED = 'chutcadeau:notifications-masquees';
function wasDismissed() {
  try { return localStorage.getItem(DISMISSED) === '1'; } catch { return false; }
}

/** Proposé une fois, et jamais en même temps que l'installation. */
export function NotificationsCard() {
  const current = useNotifications();
  const installing = useShowsInstall();
  const [hidden, setHidden] = useState(wasDismissed);
  if (current !== 'inactif' || installing || hidden) return null;
  const dismiss = () => {
    try { localStorage.setItem(DISMISSED, '1'); } catch { /* Navigation privée : on le reproposera. */ }
    setHidden(true);
  };
  return (
    <aside className="callout" aria-labelledby="prevenir">
      <div className="dialog-head">
        <h2 id="prevenir">Être prévenu au bon moment</h2>
        <button type="button" className="quiet square" aria-label="Masquer" onClick={dismiss}><Icon name="close" /></button>
      </div>
      <p>Seulement quand un proche te demande des idées ou répond à ta demande, et avant chaque anniversaire (2 semaines, puis 3 jours).</p>
      <Switch primary action={enable}>Activer les notifications</Switch>
    </aside>
  );
}

function RemindersSwitch({ on }: { on: boolean }) {
  const { run, busy, error } = useAction();
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={on} disabled={busy} onChange={(event) => { const next = event.target.checked; void run(() => patch('/me/reminders', { on: next })); }} />
        Me rappeler les anniversaires, 2 semaines puis 3 jours avant
      </label>
      <Problem>{error}</Problem>
    </>
  );
}

export function NotificationsSection({ me }: { me: Session['me'] }) {
  const current = useNotifications();
  if (current === 'inconnu') return null;
  return (
    <section>
      <h2>Notifications</h2>
      {current === 'actif' && <><p>Cet appareil te prévient quand un proche te demande des idées, ou répond à ta demande.</p><RemindersSwitch on={me.reminders} /><Switch action={disable}>Désactiver sur cet appareil</Switch></>}
      {current === 'inactif' && <><p>Sois prévenu sur cet appareil quand un proche te demande des idées ou répond à ta demande, et avant chaque anniversaire.</p><Switch action={enable}>Activer les notifications</Switch></>}
      {current === 'refusé' && <p>Les notifications de Chut Cadeau sont bloquées sur cet appareil. Pour les recevoir, autorise-les dans les réglages du navigateur ou du téléphone, puis rouvre Chut Cadeau.</p>}
      {current === 'ailleurs' && <p>Sur iPhone et iPad, elles ne marchent que depuis l'écran d'accueil : installe Chut Cadeau comme indiqué ci-dessus, ouvre-le par son icône, puis reviens ici.</p>}
      {current === 'impossible' && <p>Ce navigateur ne permet pas de recevoir les notifications.</p>}
    </section>
  );
}
