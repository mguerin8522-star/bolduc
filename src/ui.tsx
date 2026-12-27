import {
  type FormEvent, type InputHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore,
} from 'react';
import type { ApiFailure } from './api.ts';

// --- Icônes -------------------------------------------------------------------

const ICONS = {
  list: 'M4 9h16v11H4zM3 5h18v4H3zM12 5v15M12 5C9 5 7 4 7 2.8S9.500 1.500 12 5c2.500-3.500 5-3.400 5-2.200S15 5 12 5',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14.500c2.100.8 3.500 2.800 3.500 5.500',
  bag: 'M5 8h14l1 12.500H4zM8.500 10.500V7a3.500 3.500 0 0 1 7 0v3.500',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4 3.500-6.500 8-6.500s8 2.500 8 6.500',
  plus: 'M12 5v14M5 12h14',
  out: 'M8 16 17 7M9.500 7H17v7.500',
  edit: 'm4 20 1-4L16 5l3 3L8 19zM14 7l3 3',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  heart: 'M12 20.500C5.500 15.800 3 12.400 3 9a4.700 4.700 0 0 1 9-2 4.700 4.700 0 0 1 9 2c0 3.400-2.500 6.800-9 11.500',
  share: 'M12 15V3M8 6.500 12 3l4 3.500M8 10H5v11h14V10h-3',
};
export type IconName = keyof typeof ICONS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

// --- Papier cadeau --------------------------------------------------------------

export const PAPERS = ['Rayures', 'Pois', 'Vichy', 'Confettis', 'Chevrons', 'Losanges', 'Écailles', 'Étoiles'];

/** Pastille d'une personne : son papier et son initiale. */
export const Patch = ({ paper, name }: { paper: number; name: string }) => (
  <span className={`patch paper paper-${paper}`} aria-hidden="true"><span>{[...name][0]?.toUpperCase()}</span></span>
);

/** En-tête d'une liste : un paquet vu de dessus, avec son étiquette. */
/** `as` : quand ce n'est qu'une image de l'application, et pas le titre de la page. */
export const Parcel = ({ paper, title, as: Title = 'h1', children }: { paper: number; title: string; as?: 'h1' | 'p'; children?: ReactNode }) => (
  <header className={`parcel paper paper-${paper}`}>
    <div className="tag">
      <Title className="tag-title">{title}</Title>
      {children && <p>{children}</p>}
    </div>
  </header>
);

// --- Formulaires ----------------------------------------------------------------

export function Field({ label, hint, ...input }: { label: string; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

export function CodeField({ label, hint, name = 'code', autoComplete }: {
  label: string; hint?: string; name?: string; autoComplete: 'current-password' | 'new-password';
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="with-button">
        <input
          id={id} name={name} type={shown ? 'text' : 'password'} autoComplete={autoComplete} required
          autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <button type="button" className="quiet" aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? 'Masquer' : 'Afficher'}
        </button>
      </div>
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? <p className="problem" role="alert">{children}</p> : null;

/** Lit un formulaire sous forme de texte, sans recharger la page. */
export const onFormSubmit = (action: (values: Record<string, string>, form: HTMLFormElement) => void) =>
  (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    action(Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value)])), form);
  };

// --- États d'une page --------------------------------------------------------------

export function Pending({ error }: { error?: ApiFailure }) {
  if (error) return <p className="problem" role="alert">{error.message}</p>;
  return <p className="loading" role="status">Chargement…</p>;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title === 'Chut Cadeau' ? 'Chut Cadeau, listes de cadeaux entre proches' : `${title} · Chut Cadeau`;
  }, [title]);
}

// --- Fenêtres ---------------------------------------------------------------------

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // Certains navigateurs ferment d'eux-mêmes au deuxième appui sur Échap : la page doit le savoir.
    const closed = () => latest.current();
    dialog.addEventListener('close', closed);
    // Prêt à écrire dans un formulaire ; sinon, rien n'est présélectionné par erreur.
    (dialog.querySelector<HTMLElement>('input:not([readonly])') ?? dialog.querySelector('h2'))?.focus();
    return () => {
      dialog.removeEventListener('close', closed);
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="dialog-head">
        <h2 id={titleId} tabIndex={-1}>{title}</h2>
        <button type="button" className="quiet square" aria-label="Fermer" onClick={onClose}><Icon name="close" /></button>
      </div>
      {children}
    </dialog>
  );
}

/** Bouton qui explique la conséquence avant d'agir. */
export function ConfirmButton({ label, title, children, confirm, action }: {
  label: string; title: string; children: ReactNode; confirm: string; action: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    try {
      await action();
      setOpen(false);
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  }
  return (
    <>
      <button type="button" className="quiet danger" onClick={() => { setError(''); setOpen(true); }}>{label}</button>
      {open && (
        <Dialog title={title} onClose={() => setOpen(false)}>
          <p>{children}</p>
          <Problem>{error}</Problem>
          <div className="actions">
            <button type="button" className="primary danger" disabled={busy} onClick={go}>{confirm}</button>
            <button type="button" className="plain" onClick={() => setOpen(false)}>Annuler</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

// --- Messages brefs --------------------------------------------------------------

type Toast = { text: string; undo?: () => void };
let toast: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const toastListeners = new Set<() => void>();

export function notify(text: string, undo?: () => void) {
  setToast({ text, undo });
  timer = setTimeout(() => setToast(null), undo ? 8000 : 4000);
}

function setToast(next: Toast | null) {
  clearTimeout(timer);
  toast = next;
  for (const listener of toastListeners) listener();
}

export function Toaster() {
  const current = useSyncExternalStore(
    (listener) => { toastListeners.add(listener); return () => void toastListeners.delete(listener); },
    () => toast,
  );
  return (
    <div className="toaster" role="status">
      {current && (
        <div className="toast">
          <span>{current.text}</span>
          {current.undo && <button type="button" onClick={() => { current.undo!(); setToast(null); }}>Annuler</button>}
        </div>
      )}
    </div>
  );
}

// --- Lien à envoyer -----------------------------------------------------------------

/** Chargé seulement quand on l'affiche. Toujours noir sur blanc : c'est ce que les téléphones lisent le mieux. */
function QrCode({ url }: { url: string }) {
  const [code, setCode] = useState<{ size: number; path: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    import('uqr').then(({ encode }) => {
      const { data, size } = encode(url, { ecc: 'M', border: 4 });
      const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('');
      if (current) setCode({ size, path });
    }).catch(() => current && setFailed(true));
    return () => { current = false; };
  }, [url]);
  if (failed) return <Problem>Le QR code n'a pas pu s'afficher. Vérifie ta connexion, ou envoie le lien.</Problem>;
  if (!code) return <p className="loading" role="status">Chargement…</p>;
  return (
    <svg className="qr" viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label="QR code du lien, à scanner avec un téléphone" shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" /><path d={code.path} fill="#000" />
    </svg>
  );
}

export function ShareLink({ url, message }: { url: string; message: string }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Presse-papiers refusé : le lien reste sélectionné, prêt à être copié à la main.
      input.current?.select();
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }
  return (
    <div className="share">
      <input ref={input} readOnly value={url} aria-label="Lien à envoyer" onFocus={(event) => event.target.select()} />
      <div className="actions">
        {'share' in navigator && (
          <button type="button" className="primary" onClick={() => void navigator.share({ text: message, url }).catch(() => {})}>
            Envoyer le lien
          </button>
        )}
        <button type="button" className={'share' in navigator ? 'plain' : 'primary'} onClick={copy}>
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
        <button type="button" className="plain" aria-expanded={qr} onClick={() => setQr(!qr)}>
          {qr ? 'Masquer le QR code' : 'QR code'}
        </button>
      </div>
      {qr && <QrCode url={url} />}
    </div>
  );
}
