/** Formes échangées entre le serveur (worker/) et l'interface (src/). */

export type Me = {
  id: string;
  name: string;
  paper: number;
  /** « MM-JJ », sans l'année. */
  birthday: string | null;
  isAdmin: boolean;
  /** Veut une notification avant les anniversaires. */
  reminders: boolean;
  email: string;
  /** Le lien qui ouvre ma liste sans compte. null : aucun. */
  shareToken: string | null;
};

/** Une liste ajoutée par son lien, sans groupe commun. */
export type Followed = { id: string; name: string; paper: number; ideas: number; free: number; managedBy: string | null };

/** Un tirage au sort, tel que chacun a le droit de le voir. */
export type Draw = {
  name: string; budgetCents: number | null; at: number;
  /** Quelqu'un est parti et il ne tombe plus juste : à refaire. */
  broken: boolean;
  people: string[];
  /** À qui j'offre un cadeau. `for` : au nom d'un enfant dont je m'occupe. `changed` : la première personne tirée est partie. */
  mine: { for: string | null; to: { id: string; name: string; paper: number }; changed: boolean }[];
};

export type Member = {
  id: string;
  name: string;
  paper: number;
  birthday: string | null;
  ideas: number;
  /** Autorisé à envoyer le lien du groupe. La personne qui gère le groupe le peut toujours. */
  canInvite: boolean;
  /** L'un de vous deux a bloqué l'autre : vos listes sont invisibles l'une pour l'autre. */
  apart?: true;
  /** Un enfant ou un proche sans compte : la personne qui s'occupe de sa liste. */
  managedBy?: { id: string; name: string };
  /** Idées encore libres. Absent pour soi-même : ce serait dévoiler des surprises. */
  free?: number;
  /** Je lui ai demandé des idées il y a moins d'une semaine. */
  asked?: true;
};

export type Group = {
  id: string;
  name: string;
  ownerId: string;
  /** Présent uniquement pour la personne qui gère le groupe et celles qu'elle autorise à inviter. */
  inviteToken?: string;
  members: Member[];
  /** null : aucun tirage au sort en cours. */
  draw: Draw | null;
};

/** Une liste que je gère pour quelqu'un sans compte. */
export type Child = {
  id: string; name: string; paper: number; birthday: string | null; ideas: number; free: number;
  groups: string[];
  shareToken: string | null;
  /** Prénoms de ceux qui aimeraient des idées pour sa liste. */
  asks: string[];
};

export type Home =
  | { state: 'out' }
  | {
      state: 'in'; me: Me; groups: Group[];
      /** Cadeaux que je dois offrir et dont l'idée a changé depuis que je l'ai vue. */
      alerts: number;
      /** Prénoms de ceux qui aimeraient des idées pour ma liste. */
      asks: string[];
      /** Identifiants de ceux qui ont ajouté des idées depuis ma demande, tant que je n'ai pas ouvert leur liste. */
      answers: string[];
      children: Child[];
      followed: Followed[];
      /** Signalements à traiter. Toujours 0 pour qui n'administre pas. */
      reports: number;
    };

/** Ce qui est écrit sur une idée. */
export type ItemText = {
  title: string;
  url: string | null;
  priceCents: number | null;
  note: string | null;
};

export type Item = ItemText & {
  id: string;
  favorite: boolean;
  /** Change à chaque nouvelle photo. null : pas de photo. */
  photo: number | null;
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
  /** Des idées sont arrivées depuis cette demande. */
  answered: boolean;
  /** Cette personne (ou celle qui s'occupe de sa liste) administre l'application, et reçoit donc les signalements. */
  isAdmin: boolean;
  managedBy: { id: string; name: string } | null;
  /** Je ne la vois que par son lien : ni anniversaire, ni groupe commun. */
  followed: boolean;
};

export type Gift = Item & {
  person: { id: string; name: string; paper: number };
  reservation: Reservation;
  /** L'idée n'est plus dans la liste que tu vois : retirée, ou réservée à d'autres groupes. */
  removed: boolean;
  /** La personne a indiqué avoir reçu ce cadeau. */
  received: boolean;
  /** L'idée telle que tu l'avais vue, si elle a été modifiée depuis. */
  before: ItemText | null;
  /** Quelque chose a changé et tu ne l'as pas encore signalé comme vu. */
  unseen: boolean;
};

/** Une invitation vaut pour un groupe, ou pour l'application seule : `id` et `groupName` sont alors null. */
export type Invite = { id: string; groupName: string; ownerName: string };

/** `open` : les inscriptions sont ouvertes. `contact` : qui est responsable de Chut Cadeau. */
export type About = { open: boolean; contact: { name: string; email: string } | null };

/** Une liste ouverte par son lien, sans compte. Ne dit rien de ce qui est réservé. */
export type SharedList = {
  name: string; paper: number; managedBy: string | null;
  /** Qui regarde : la personne dont c'est la liste, quelqu'un avec un compte, ou un visiteur. */
  you: 'owner' | 'account' | 'visitor';
  /** Le prénom déjà donné par ce visiteur. */
  guest: string | null;
  items: Item[];
};
/** `gone` : je l'avais réservée, mais elle n'est plus dans la liste. */
export type SharedState = { id: string; title: string; state: 'taken' | 'mine'; gone: boolean };

export type Blocked = { id: string; name: string; paper: number };

export const REPORT_REASONS = {
  contenu: 'Contenu choquant ou inapproprié',
  harcelement: 'Harcèlement ou menaces',
  usurpation: "Se fait passer pour quelqu'un d'autre",
  autre: 'Autre chose',
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

export type Report = {
  id: string;
  /** null si le compte a été supprimé depuis. */
  from: string | null;
  /** `manager` : qui s'occupe de cette liste, si la personne n'a pas de compte. */
  person: { id: string; name: string; manager: string | null };
  reason: ReportReason;
  details: string | null;
  at: number;
  /** L'idée signalée, telle qu'elle était. `present` : elle est encore dans la liste. */
  item: { title: string; url: string | null; note: string | null; present: boolean; photo: boolean } | null;
};

/** Ce que le serveur a pu lire sur la page d'un produit. */
export type Preview = {
  title: string | null; price: string | null; image: string | null;
  /** La page n'a rien donné : le nom vient de l'adresse elle-même. */
  guessed?: true;
};

/** Taille d'une photo enregistrée, une fois réduite par l'appareil. */
export const MAX_PHOTO_BYTES = 200_000;

export const PAPER_COUNT = 8;
export const MIN_CODE = 8;
