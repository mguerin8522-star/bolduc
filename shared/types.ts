/** Formes échangées entre le serveur (worker/) et l'interface (src/). */

export type Me = {
  id: string;
  name: string;
  paper: number;
  /** « MM-JJ », sans l'année. */
  birthday: string | null;
  isAdmin: boolean;
};

export type Member = {
  id: string;
  name: string;
  paper: number;
  birthday: string | null;
  ideas: number;
  /** Idées encore libres. Absent pour soi-même : ce serait dévoiler des surprises. */
  free?: number;
};

export type Group = {
  id: string;
  name: string;
  ownerId: string;
  /** Présent uniquement pour la personne qui gère le groupe. */
  inviteToken?: string;
  members: Member[];
};

export type Home =
  | { state: 'setup' }
  | { state: 'out' }
  | { state: 'in'; me: Me; groups: Group[] };

export type Item = {
  id: string;
  title: string;
  url: string | null;
  priceCents: number | null;
  note: string | null;
};

export type Reservation = {
  mine: boolean;
  /** null quand la personne n'est dans aucun groupe commun avec toi. */
  by: { name: string; paper: number } | null;
};

export type ReservableItem = Item & { reservation: Reservation | null };

export type PersonList = {
  id: string;
  name: string;
  paper: number;
  birthday: string | null;
  items: ReservableItem[];
};

export type Gift = Item & {
  person: { id: string; name: string; paper: number };
  /** La personne a retiré l'idée de sa liste depuis la réservation. */
  removed: boolean;
};

export type Account = { id: string; name: string; paper: number; isAdmin: boolean; groups: string[] };

export const PAPER_COUNT = 8;
export const MIN_CODE = 6;
