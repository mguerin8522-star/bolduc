import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Group, MyItem, Preview } from '../../shared/types.ts';
import { patch, post, useAction } from '../api.ts';
import { type Draft, dropDraft, keepDraft, keptDraft } from '../drafts.ts';
import { de, siteName } from '../format.ts';
import { photoUrl } from '../ItemDetails.tsx';
import { shrink } from '../photo.ts';
import { Dialog, Field, Icon, Problem, notify, onFormSubmit } from '../ui.tsx';

/** Des pistes pour démarrer une liste : seulement des exemples, rien n'est rempli à la place de la personne. */
export type Hint = { label: string; title: string; note: string };

/** Ce que le formulaire ouvre : une idée à écrire, et l'adresse de la photo qu'elle a déjà. */
export type Opened = Draft & { current?: string };
export const EMPTY: Opened = { title: '', url: '', price: '', note: '' };

export const openItem = (item: MyItem, pour?: string): Opened => ({
  id: item.id, pour, title: item.title, url: item.url ?? '', note: item.note ?? '',
  price: item.priceCents === null ? '' : String(item.priceCents / 100).replace('.', ','),
  groups: item.groups ?? undefined,
  current: item.photo === null ? undefined : photoUrl(item),
});

const TEXTS = ['title', 'url', 'price', 'note'] as const;
const sameGroups = (a?: string[], b?: string[]) => a === b || (!!a && !!b && a.length === b.length && a.every((id) => b.includes(id)));
/** L'adresse d'une page, tapée ou collée en entier. */
const readLink = (text: string) => {
  const address = text.trim();
  try { return /^\S+\.\S+$/.test(address) ? new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`).href : undefined; } catch { return undefined; }
};

/** Combien de caractères sont apparus d'un coup, où qu'ils soient dans le texte. */
function inserted(before: string, after: string) {
  const shortest = Math.min(before.length, after.length);
  let [start, end] = [0, 0];
  while (start < shortest && before[start] === after[start]) start++;
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  return after.length - start - end;
}

/** Pour ma liste, ou celle d'un enfant dont je m'occupe (`forName`). */
export function ItemForm({ draft, forName, hint, groups, onClose }: {
  draft: Opened; forName?: string; hint?: Hint; groups: Group[]; onClose: () => void;
}) {
  const { run, busy, error } = useAction();
  const form = useRef<HTMLFormElement>(null);
  // Une page partagée depuis une boutique passe avant un ancien brouillon.
  const [kept, setKept] = useState(() => (draft.id || !(draft.title || draft.url) ? keptDraft(draft) : undefined));
  const start = kept ?? draft;
  /** undefined : visible dans tous les groupes. */
  const [audience, setAudience] = useState(start.groups);
  const [photo, setPhoto] = useState(start.photo);
  const everyone = groups.map((group) => group.id);
  const chosen = audience ?? everyone;

  /** Ce qui est écrit, ou undefined si rien n'a bougé. */
  function written(): Draft | undefined {
    if (!form.current) return undefined;
    const values = new FormData(form.current);
    const next: Draft = { id: draft.id, pour: draft.pour, title: '', url: '', price: '', note: '', groups: audience, photo };
    for (const key of TEXTS) next[key] = String(values.get(key) ?? '');
    return TEXTS.some((key) => next[key] !== draft[key]) || !sameGroups(audience, draft.groups) || photo !== draft.photo ? next : undefined;
  }

  const current = useRef(written);
  current.current = written;
  useEffect(() => {
    // Le téléphone peut fermer l'application pendant qu'on va copier un lien ailleurs.
    const onHide = () => {
      const text = document.visibilityState === 'hidden' && current.current();
      if (text) keepDraft(text);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  const { reading, message, read, reset } = useLinkReader(form, start.url, {
    hasPhoto: !!photo || (photo === undefined && !!draft.current), onPhoto: setPhoto,
  });
  useEffect(() => {
    // Partagée depuis une boutique : on complète aussitôt.
    if (!draft.id && !kept && draft.url) read(draft.url, true);
  }, []);

  function leave() {
    const text = written();
    if (text) {
      keepDraft(text);
      notify(draft.id ? 'Tes changements sont gardés : touche « Modifier » pour les reprendre.' : 'Ton texte est gardé : touche « Ajouter une idée » pour le reprendre.');
    } else dropDraft(draft);
    onClose();
  }

  function restart() {
    dropDraft(draft);
    setKept(undefined);
    setAudience(draft.groups);
    setPhoto(draft.photo);
    reset();
  }

  const toggle = (id: string, on: boolean) => {
    const next = everyone.filter((other) => (other === id ? on : chosen.includes(other)));
    setAudience(next.length === everyone.length ? undefined : next);
  };

  const submit = onFormSubmit(async (values) => {
    // Sans changement, on n'envoie rien : une idée limitée ne s'ouvre pas aux prochains groupes par erreur.
    const body = { ...values, photo, ...(sameGroups(audience, draft.groups) ? {} : { groups: audience ?? null }) };
    if (!(await run(() => (draft.id ? patch(`/items/${draft.id}`, body) : post('/items', { ...body, pour: draft.pour }))))) return;
    dropDraft(draft);
    onClose();
  });
  const lastUrl = useRef(start.url);
  // Le lien d'abord, car il peut remplir le reste. Sauf pour une idée déjà notée, ou une piste (« Un livre ») qui commence par un nom.
  const linkFirst = !draft.id && !hint;
  const title = (
    <Field label="Idée de cadeau" name="title" required maxLength={120} defaultValue={start.title} autoComplete="off" placeholder={hint?.title} />
  );
  const link = (
    <div className="field">
      <Field label="Lien vers le produit" name="url" inputMode="url" defaultValue={start.url} autoComplete="off"
        autoCapitalize="none" spellCheck={false} placeholder="https://" hint={`Facultatif. Colle l'adresse du produit : Chut Cadeau essaie de remplir le reste.${linkFirst ? ' Pas de lien ? Écris juste ton idée en dessous.' : ''}`}
        onBlur={(event) => read(event.target.value)}
        onChange={({ target }) => {
          // Un lien collé arrive d'un bloc : on le lit aussitôt. Tapé lettre par lettre, on attend la sortie du champ.
          if (inserted(lastUrl.current, target.value) > 6) read(target.value);
          lastUrl.current = target.value;
        }} />
      <div role="status">{(reading || message) && <p className="notice">{reading ? 'Lecture de la page…' : message}</p>}</div>
    </div>
  );
  return (
    <Dialog title={draft.id ? "Modifier l'idée" : forName ? `Une idée pour ${forName}` : 'Ajouter une idée'} onClose={leave}>
      {kept && (
        <p className="notice">On reprend où tu en étais. <button type="button" className="link" onClick={restart}>Repartir de zéro</button></p>
      )}
      <form onSubmit={submit} ref={form} key={kept ? 'repris' : 'neuf'}>
        {linkFirst ? <>{link}{title}</> : <>{title}{link}</>}
        <PhotoField photo={photo === undefined ? draft.current : photo ?? undefined} onChange={(next) => setPhoto(next ?? (draft.current ? null : undefined))}>
          {/* Pour les idées notées avant les photos, ou quand la première lecture n'a rien donné. */}
          {draft.id && draft.url && (
            <button type="button" className="quiet" disabled={reading} onClick={() => read(String(new FormData(form.current!).get('url')), true)}>Prendre celle du lien</button>
          )}
        </PhotoField>
        <div className="columns">
          <Field label="Prix environ" name="price" inputMode="decimal" defaultValue={start.price} autoComplete="off" placeholder="25 €" />
          <Field label="Précisions" name="note" maxLength={500} defaultValue={start.note} autoComplete="off" placeholder={hint?.note ?? 'Taille, couleur…'} />
        </div>
        {(groups.length > 1 || (!!groups.length && !!draft.groups)) && (
          <fieldset>
            <legend>Qui peut la voir ?</legend>
            <div className="choices">
              {groups.map((group) => (
                <label className="check" key={group.id}>
                  <input type="checkbox" checked={chosen.includes(group.id)} onChange={(event) => toggle(group.id, event.target.checked)} />
                  {group.name}
                </label>
              ))}
            </div>
            <p className="hint">
              {audience ? 'Les autres groupes ne sauront pas que cette idée existe.' : forName ? `Tous les groupes qui voient la liste ${de(forName)}.` : 'Tous tes groupes, y compris les prochains.'}
            </p>
          </fieldset>
        )}
        <Problem>{error}</Problem>
        <div className="actions">
          <button className="primary" disabled={busy}>{draft.id ? 'Enregistrer' : forName ? 'Ajouter à sa liste' : 'Ajouter à ma liste'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Complète les cases vides d'après la page du produit. Ce qui est déjà écrit n'est jamais remplacé. */
function useLinkReader(form: React.RefObject<HTMLFormElement | null>, known: string, { hasPhoto, onPhoto }: { hasPhoto: boolean; onPhoto: (photo: string) => void }) {
  const last = useRef(readLink(known));
  const photo = useRef(hasPhoto);
  photo.current = hasPhoto;
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState('');

  async function read(text: string, force = false) {
    const url = readLink(text);
    if (!url || (url === last.current && !force)) return;
    last.current = url;
    setMessage('');
    setReading(true);
    const page = await post<Preview>('/preview', { url }).catch(() => undefined);
    const image = page?.image ? await shrink(page.image).catch(() => undefined) : undefined;
    // Un autre lien a été collé entre-temps, ou la fenêtre est fermée.
    if (last.current !== url || !form.current) return;
    setReading(false);
    const filled: string[] = [];
    const fill = (name: 'title' | 'price', value: string | null | undefined, label: string) => {
      const input = form.current!.elements.namedItem(name) as HTMLInputElement;
      if (!value || input.value.trim()) return;
      input.value = value;
      filled.push(label);
    };
    fill('title', page?.title, 'nom');
    fill('price', page?.price, 'prix');
    if (image && !photo.current) {
      onPhoto(image);
      filled.push('photo');
    }
    if (page?.guessed && filled.length) setMessage(`${siteName(url)} ne nous laisse pas lire sa page. Le nom vient du lien\u00a0: vérifie-le, et complète le reste.`);
    else if (filled.length) setMessage(`Rempli depuis ${siteName(url)}\u00a0: ${filled.join(', ')}.${filled.includes('prix') ? ' Vérifie que le prix est le bon.' : ''}`);
    else if (!page || page.guessed || (!page.title && !page.price && !image)) setMessage(`${siteName(url)} ne nous laisse pas lire sa page. Le lien est gardé, complète le reste toi-même.`);
    else if (force) setMessage(`Rien de plus à reprendre sur ${siteName(url)}.`);
  }

  return {
    reading, message, read: (text: string, force?: boolean) => void read(text, force),
    reset: () => { last.current = undefined; setReading(false); setMessage(''); },
  };
}

function PhotoField({ photo, onChange, children }: { photo?: string; onChange: (photo: string | null) => void; children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  async function pick(file?: File) {
    if (!file) return;
    setError('');
    try {
      onChange(await shrink(file));
    } catch {
      setError("Cette photo n'a pas pu être lue. Essaie avec une autre, ou une capture d'écran.");
    }
  }
  return (
    <div className="photo-field">
      {photo && <img src={photo} alt="Photo de l'idée" width="72" height="72" />}
      <input ref={input} type="file" accept="image/*" hidden onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ''; }} />
      <button type="button" className={photo ? 'quiet' : 'plain'} onClick={() => input.current!.click()}>
        {!photo && <Icon name="plus" />}{photo ? 'Changer la photo' : 'Ajouter une photo'}
      </button>
      {photo && <button type="button" className="quiet" onClick={() => onChange(null)}>Enlever</button>}
      {!photo && children}
      <Problem>{error}</Problem>
    </div>
  );
}
