import { useSyncExternalStore } from 'react';
import { Icon } from './ui.tsx';

/** Émis par Chrome et Edge quand l'application peut être installée d'un geste. */
type InstallEvent = Event & { prompt: () => Promise<unknown> };

const { userAgent, maxTouchPoints } = navigator;
// Un iPad récent se présente comme un Mac, mais avec un écran tactile.
export const isApple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
const isAndroid = /Android/.test(userAgent);

let installed = matchMedia('(display-mode: standalone)').matches || 'standalone' in navigator && navigator.standalone === true;
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event as InstallEvent;
  changed();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  offer = null;
  changed();
});

export const isInstalled = () => installed;
const useInstalled = () => useSyncExternalStore(subscribe, () => installed);
const useOffer = () => useSyncExternalStore(subscribe, () => offer);

const AppleSteps = () => (
  <p>Dans Safari, touche <strong>Partager</strong> <Icon name="share" />, parfois rangé dans le menu « ··· », puis <strong>Sur l'écran d'accueil</strong>. À la première ouverture, reconnecte-toi avec ton prénom et ton code. C'est aussi ce qui permet de recevoir les notifications.</p>
);
const AndroidSteps = () => (
  <p>Dans Chrome, ouvre le menu <strong>⋮</strong>, puis touche <strong>Ajouter à l'écran d'accueil</strong>.</p>
);

function Steps() {
  const ready = useOffer();
  if (ready) {
    const install = async () => {
      // Une proposition ne sert qu'une fois : ensuite, on explique la marche à suivre.
      offer = null;
      await ready.prompt().catch(() => {});
      changed();
    };
    return <div className="actions"><button type="button" className="primary" onClick={() => void install()}>Installer</button></div>;
  }
  if (isApple) return <AppleSteps />;
  if (isAndroid) return <AndroidSteps />;
  return (
    <>
      <p>Ouvre {location.host} sur ton téléphone, puis :</p>
      <h3>iPhone</h3>
      <AppleSteps />
      <h3>Android</h3>
      <AndroidSteps />
    </>
  );
}

const DISMISSED = 'bolduc:installation-masquee';
function wasDismissed() {
  try { return localStorage.getItem(DISMISSED) === '1'; } catch { return false; }
}

let dismissed = wasDismissed();
export const useShowsInstall = () =>
  useSyncExternalStore(subscribe, () => !installed && !dismissed && (isApple || isAndroid));

/** Proposé sur téléphone tant que l'application n'est pas installée, et qu'on ne l'a pas écarté. */
export function InstallCard() {
  if (!useShowsInstall()) return null;
  const dismiss = () => {
    try { localStorage.setItem(DISMISSED, '1'); } catch { /* Navigation privée : on le reproposera. */ }
    dismissed = true;
    changed();
  };
  return (
    <aside className="callout" aria-labelledby="installer">
      <div className="dialog-head">
        <h2 id="installer">Garde Chut Cadeau sous la main</h2>
        <button type="button" className="quiet square" aria-label="Masquer" onClick={dismiss}><Icon name="close" /></button>
      </div>
      <Steps />
    </aside>
  );
}

/** Toujours disponible dans le profil, même après avoir écarté l'encart. */
export function InstallSection() {
  if (useInstalled()) return null;
  return <section><h2>Installer sur ton téléphone</h2><Steps /></section>;
}
