/** Une idée en cours d'écriture. */
export type Draft = {
  id?: string;
  /** La liste d'un enfant, si ce n'est pas la mienne. */
  pour?: string;
  title: string; url: string; price: string; note: string; groups?: string[];
  /** Nouvelle photo, en texte. null : enlever celle qui existe. undefined : ne rien changer. */
  photo?: string | null;
};

const KEY = 'chutcadeau:brouillons';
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

type Name = Pick<Draft, 'id' | 'pour'>;
const nameOf = ({ id, pour }: Name) => id ?? (pour ? `nouvelle-${pour}` : 'nouvelle');
export const keptDraft = (name: Name): Draft | undefined => kept[nameOf(name)];
export const keepDraft = (draft: Draft) => store({ ...kept, [nameOf(draft)]: draft });
export const dropDraft = (name: Name) => {
  const { [nameOf(name)]: _, ...rest } = kept;
  store(rest);
};
export const dropAllDrafts = () => store({});
