/** Un entier au hasard entre 0 et max - 1. */
const pick = (max: number) => crypto.getRandomValues(new Uint32Array(1))[0] % max;

function shuffle<T>(list: T[]) {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

/**
 * Tire au sort à qui chacun offre un cadeau. `allowed` dit si le premier peut tomber sur le second.
 * Renvoie null si aucune combinaison ne convient.
 */
export function drawNames(people: string[], allowed: (giver: string, receiver: string) => boolean): Map<string, string> | null {
  const fits = (giver: string, receiver: string) => giver !== receiver && allowed(giver, receiver);
  // Mélanger jusqu'à tomber juste donne à chaque combinaison la même chance.
  for (let attempt = 0; attempt < 300; attempt++) {
    const receivers = shuffle(people);
    if (people.every((giver, i) => fits(giver, receivers[i]))) return new Map(people.map((giver, i) => [giver, receivers[i]]));
  }
  // Beaucoup d'exclusions : on cherche pour de bon, en déplaçant ceux qui sont déjà placés s'il le faut.
  const giverOf = new Map<string, string>();
  const place = (giver: string, tried: Set<string>): boolean => shuffle(people).some((receiver) => {
    if (!fits(giver, receiver) || tried.has(receiver)) return false;
    tried.add(receiver);
    const current = giverOf.get(receiver);
    if (current !== undefined && !place(current, tried)) return false;
    giverOf.set(receiver, giver);
    return true;
  });
  if (!shuffle(people).every((giver) => place(giver, new Set()))) return null;
  return new Map([...giverOf].map(([receiver, giver]) => [giver, receiver]));
}
