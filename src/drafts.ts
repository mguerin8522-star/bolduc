/** Une idée en cours d'écriture. */
export type Draft = { id?: string; title: string; url: string; price: string; note: string; groups?: string[] };

const KEY = 'bolduc:brouillons';
/** Double en mémoire : la navigation privée peut refuser le stockage. */
let kept: Record<string, Draft> = {};
try { kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* Illisible : on repart de rien. */ }

function store(next: Record<string, Draft>) {
  kept = next;
  try {
    if (Object.keys(next).length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch { /* Le double en mémoire suffit tant que la page reste ouverte. */ }
}

const nameOf = (id?: string) => id ?? 'nouvelle';
export const keptDraft = (id?: string): Draft | undefined => kept[nameOf(id)];
export const keepDraft = (draft: Draft) => store({ ...kept, [nameOf(draft.id)]: draft });
export const dropDraft = (id?: string) => {
  const { [nameOf(id)]: _, ...rest } = kept;
  store(rest);
};
export const dropAllDrafts = () => store({});
