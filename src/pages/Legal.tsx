import { type ReactNode, useState } from 'react';
import type { Home } from '../../shared/types.ts';
import { forget, post, useAction } from '../api.ts';
import { forgetDevice } from '../notifications.tsx';
import { Link } from '../router.tsx';
import { CodeField, Pending, Problem, onFormSubmit, useTitle } from '../ui.tsx';
import { LoginForm } from './Welcome.tsx';

/**
 * À compléter avant d'ouvrir l'application au public : nom et adresse e-mail de la personne responsable,
 * puis passer DRAFT à false une fois les textes relus.
 */
const CONTACT: { name: string; email: string } | null = null as { name: string; email: string } | null;
const DRAFT = true;
const UPDATED = '27 décembre 2026';

/** Pages lisibles par tout le monde, même sans compte. */
function Paper({ title, draft, children }: { title: string; draft?: boolean; children: ReactNode }) {
  useTitle(title);
  return (
    <main className="legal">
      <p className="brand"><Link to="/">Chut Cadeau</Link></p>
      <h1>{title}</h1>
      {draft && <p className="hint">Mis à jour le {UPDATED}</p>}
      {draft && DRAFT && <p className="notice">Projet de texte, pas encore relu par un juriste. Il décrit déjà ce que fait l'application.</p>}
      {children}
      <LegalLinks />
    </main>
  );
}

export const LegalLinks = () => (
  <p className="hint legal-links">
    <Link to="/confidentialite">Confidentialité</Link>
    <Link to="/conditions">Conditions d'utilisation</Link>
    <Link to="/suppression">Supprimer mon compte</Link>
  </p>
);

/** S'ouvre à côté, pour ne pas perdre le formulaire en cours. */
export const Agreement = () => (
  <p className="hint">
    En créant ton compte, tu acceptes les <a href="/conditions" target="_blank">conditions d'utilisation</a> et
    la <a href="/confidentialite" target="_blank">politique de confidentialité</a>.
  </p>
);

const Contact = () => CONTACT
  ? <>{CONTACT.name}, <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></>
  : <>la personne qui administre Chut Cadeau, celle qui t'a invité ou que ton groupe peut t'indiquer</>;

export const Privacy = () => (
  <Paper title="Politique de confidentialité" draft>
    <p>Chut Cadeau sert à partager des listes de cadeaux entre proches. Il ne contient ni publicité, ni outil de mesure d'audience, et tes données ne sont ni vendues ni louées.</p>

    <h2>Qui est responsable</h2>
    <p>Pour toute question ou demande : <Contact />.</p>

    <h2>Ce qui est enregistré</h2>
    <ul>
      <li><strong>Ton compte :</strong> ton prénom, ton code sous une forme chiffrée qui ne permet pas de le relire, ton papier cadeau et, si tu le donnes, le jour et le mois de ton anniversaire.</li>
      <li><strong>Tes listes :</strong> tes idées de cadeaux, avec leur prix, leur lien, leur photo, leurs précisions et les groupes qui les voient. Le lieu et la date qu'un téléphone cache dans ses photos sont effacés avant l'envoi.</li>
      <li><strong>Les listes dont tu t'occupes :</strong> pour un enfant ou un proche sans compte, le prénom, l'anniversaire si tu le donnes, et ses idées de cadeaux.</li>
      <li><strong>Tes échanges :</strong> tes groupes, tes réservations, les idées que tu demandes, les personnes que tu bloques et tes signalements.</li>
      <li><strong>Tes appareils :</strong> si tu actives les notifications, l'adresse technique qui permet de les envoyer.</li>
      <li><strong>Ton adresse IP :</strong> gardée un quart d'heure environ pour limiter les essais de code. L'hébergeur peut aussi la garder quelques jours dans ses journaux techniques.</li>
    </ul>
    <p>Chut Cadeau ne demande ni nom de famille, ni adresse e-mail, ni numéro de téléphone, et n'accède ni à ta position ni à tes contacts.</p>

    <h2>À quoi ça sert</h2>
    <p>Uniquement à faire fonctionner l'application et à la protéger. Les notifications, rappels d'anniversaire compris, reposent sur ton accord, que tu peux retirer à tout moment dans ton profil.</p>
    <p>Quand tu colles le lien d'un produit, c'est le serveur de Chut Cadeau qui ouvre la page de la boutique pour y lire le nom, le prix et la photo. Rien sur toi ne lui est transmis.</p>

    <h2>Qui voit quoi</h2>
    <ul>
      <li><strong>Les membres de tes groupes</strong> voient ton prénom, ton anniversaire et les idées que tu partages avec leur groupe.</li>
      <li><strong>Tes réservations</strong> sont visibles des autres membres, jamais de la personne qui recevra le cadeau. Pour la liste d'un enfant, la personne qui s'en occupe les voit.</li>
      <li><strong>La personne qui administre</strong> voit les prénoms, le nom des groupes et les signalements, avec l'idée concernée. Elle gère aussi la base de données.</li>
      <li><strong>Cloudflare</strong> héberge l'application et ses données. Google, Apple, Mozilla ou Microsoft acheminent les notifications, dont le contenu est chiffré. Ces entreprises peuvent traiter des données hors de l'Union européenne.</li>
    </ul>

    <h2>Combien de temps</h2>
    <ul>
      <li>Ton compte et tes listes : jusqu'à ce que tu les supprimes.</li>
      <li>Une idée retirée : un mois environ, ou plus longtemps si quelqu'un l'avait réservée, pour qu'il soit prévenu.</li>
      <li>Un signalement traité : six mois.</li>
      <li>Après une suppression, des sauvegardes techniques de l'hébergeur peuvent subsister jusqu'à 30 jours.</li>
    </ul>

    <h2>Sur ton appareil</h2>
    <p>Un cookie te garde connecté, pendant 400 jours au plus. Une copie de tes listes permet de les lire sans réseau : elle est effacée quand tu te déconnectes. Rien de tout cela ne sert à te suivre ailleurs.</p>

    <h2>Tes droits</h2>
    <p>Tu peux consulter et corriger tes informations dans l'application, et <Link to="/suppression">supprimer ton compte</Link> toi-même. Pour obtenir une copie de tes données, limiter leur utilisation ou t'y opposer, contacte la personne responsable. Tu peux aussi adresser une réclamation à la CNIL, sur <a href="https://www.cnil.fr" target="_blank" rel="noreferrer">cnil.fr</a>.</p>

    <h2>Enfants</h2>
    <p>Avant 15 ans, il faut l'accord d'un parent pour créer un compte. Un parent peut aussi tenir la liste d'un enfant sans lui créer de compte : il choisit les groupes qui la voient, et peut la supprimer à tout moment.</p>
  </Paper>
);

export const Terms = () => (
  <Paper title="Conditions d'utilisation" draft>
    <p>En créant un compte, tu acceptes ces règles. Elles sont courtes, prends une minute pour les lire.</p>

    <h2>Le service</h2>
    <p>Chut Cadeau permet de noter des idées de cadeaux, de les partager dans des groupes et de réserver celles des autres sans gâcher la surprise. Il est gratuit. L'application ne vend rien et ne gère aucun paiement : les achats se font ailleurs, et l'argent d'un cadeau à plusieurs se règle entre vous.</p>

    <h2>Ton compte</h2>
    <ul>
      <li>Utilise un prénom sous lequel tes proches te reconnaissent, sans te faire passer pour quelqu'un d'autre.</li>
      <li>Garde ton code pour toi : il donne accès à ta liste et à tes réservations.</li>
      <li>Avant 15 ans, demande l'accord d'un parent.</li>
      <li>Ne tiens la liste de quelqu'un que si tu es son parent ou s'il est d'accord.</li>
    </ul>

    <h2>Ce qui est interdit</h2>
    <p>Dans les listes, les photos, les précisions, les prénoms et les noms de groupes, il est interdit de publier :</p>
    <ul>
      <li>des insultes, des menaces, du harcèlement ou des propos haineux ;</li>
      <li>des contenus sexuels, violents ou choquants ;</li>
      <li>tout contenu qui sexualise, exploite ou met en danger des enfants. Il est supprimé et signalé aux autorités ;</li>
      <li>des informations privées ou des photos d'une personne sans son accord ;</li>
      <li>des liens frauduleux, de la publicité, ou des objets et services illégaux.</li>
    </ul>

    <h2>Signaler et bloquer</h2>
    <p>En bas de la liste de chaque personne, « Signaler ou bloquer » permet de prévenir la personne qui administre, ou de ne plus se voir. Elle peut retirer une idée ou supprimer un compte qui ne respecte pas ces règles.</p>

    <h2>Tes contenus</h2>
    <p>Ce que tu écris reste à toi. Tu autorises seulement Chut Cadeau à l'enregistrer et à le montrer aux personnes que tu as choisies.</p>

    <h2>Nos limites</h2>
    <p>Chut Cadeau est proposé tel quel. Nous faisons de notre mieux, mais une panne ou une erreur reste possible : vérifie avant un achat important. Rien ici ne retire les droits que la loi te donne.</p>

    <h2>Partir, ou changer les règles</h2>
    <p>Tu peux <Link to="/suppression">supprimer ton compte</Link> à tout moment. Si ces conditions changent de façon importante, l'application te préviendra. Le droit français s'applique.</p>

    <h2>Nous écrire</h2>
    <p>Contacte <Contact />.</p>
  </Paper>
);

/** Adresse publique demandée par les magasins d'applications : on peut partir sans réinstaller. */
export function Deletion({ home }: { home?: Home }) {
  const { run, busy, error } = useAction();
  const [done, setDone] = useState(false);
  const submit = onFormSubmit(async ({ code }) => {
    await run(async () => {
      await post('/me/delete', { code });
      setDone(true);
      await forgetDevice();
      await forget();
    });
  });

  if (done) {
    return (
      <Paper title="Ton compte est supprimé">
        <p>Ta liste, tes réservations et tes informations sont effacées. Merci d'être passé par Chut Cadeau.</p>
      </Paper>
    );
  }
  return (
    <Paper title="Supprimer mon compte Chut Cadeau">
      <p>La suppression est immédiate et définitive. Sont effacés :</p>
      <ul>
        <li>ton prénom, ton anniversaire et ton code ;</li>
        <li>ta liste, toutes tes idées et leurs photos ;</li>
        <li>les listes dont tu t'occupes pour un enfant ou un proche ;</li>
        <li>tes réservations, qui redeviennent libres pour les autres.</li>
      </ul>
      <p>Les groupes que tu gères passent au membre le plus ancien. Des sauvegardes techniques de l'hébergeur peuvent subsister jusqu'à 30 jours.</p>
      {!home && <Pending />}
      {home?.state === 'in' && (
        <form onSubmit={submit}>
          <p>Tu utilises le compte <strong>{home.me.name}</strong>. Pour confirmer, tape ton code.</p>
          <CodeField label="Ton code" autoComplete="current-password" />
          <Problem>{error}</Problem>
          <div className="actions"><button className="primary danger" disabled={busy}>Supprimer définitivement mon compte</button></div>
        </form>
      )}
      {home?.state === 'out' && (
        <section>
          <h2>Connecte-toi d'abord</h2>
          <LoginForm />
          <p className="hint">Code oublié ? Contacte <Contact /> : elle peut supprimer ton compte pour toi.</p>
        </section>
      )}
    </Paper>
  );
}
