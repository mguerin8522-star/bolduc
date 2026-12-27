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
  /** Autorisé à envoyer le lien du groupe. La personne qui gère le groupe le peut toujours. */
  canInvite: boolean;
  /** Idées encore libres. Absent pour soi-même : ce serait dévoiler des surprises. */
  free?: number;
};

export type Group = {
  id: string;
  name: string;
  ownerId: string;
  /** Présent uniquement pour la personne qui gère le groupe et celles qu'elle autorise à inviter. */
  inviteToken?: string;
  members: Member[];
};

export type Home =
  | { state: 'setup' }
  | { state: 'out' }
  | {
      state: 'in'; me: Me; groups: Group[];
      /** Cadeaux que je dois offrir et dont l'idée a changé depuis que je l'ai vue. */
      alerts: number;
      /** Prénoms de ceux qui aimeraient des idées pour ma liste. */
      asks: string[];
    };

export type Item = {
  id: string;
  title: string;
  url: string | null;
  priceCents: number | null;
  note: string | null;
};

/** Une idée de ma propre liste. */
export type MyItem = Item & {
  received: boolean;
  /** Les groupes qui voient cette idée. null : tous, y compris les prochains. */
  groups: string[] | null;
};

export type Reservation = {
  mine: boolean;
  /** Ouvert à plusieurs : d'autres personnes peuvent encore participer. */
  shared: boolean;
  given: boolean;
  /** Toi si tu en es, sinon la première personne. null quand elle n'est dans aucun groupe commun avec toi. */
  by: { name: string; paper: number } | null;
  /** Les prénoms des autres participants, quand tu les connais. */
  others: string[];
  /** Le nombre de participants qui ne sont dans aucun groupe commun avec toi. */
  hidden: number;
};

export type ReservableItem = Item & { reservation: Reservation | null };

export type PersonList = {
  id: string;
  name: string;
  paper: number;
  birthday: string | null;
  items: ReservableItem[];
  /** Quand je lui ai demandé des idées, si c'était il y a moins d'une semaine. */
  askedAt: number | null;
};

export type Gift = Item & {
  person: { id: string; name: string; paper: number };
  reservation: Reservation;
  /** L'idée n'est plus dans la liste que tu vois : retirée, ou réservée à d'autres groupes. */
  removed: boolean;
  /** La personne a indiqué avoir reçu ce cadeau. */
  received: boolean;
  /** L'idée telle que tu l'avais vue, si elle a été modifiée depuis. */
  before: Omit<Item, 'id'> | null;
  /** Quelque chose a changé et tu ne l'as pas encore signalé comme vu. */
  unseen: boolean;
};

/** Une invitation vaut pour un groupe, ou pour l'application seule : `id` et `groupName` sont alors null. */
export type Invite = { id: string | null; groupName: string | null; ownerName: string };

export type Account = { id: string; name: string; paper: number; isAdmin: boolean; groups: string[] };

export const PAPER_COUNT = 8;
export const MIN_CODE = 6;
