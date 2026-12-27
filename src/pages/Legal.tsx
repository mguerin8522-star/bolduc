import { type ReactNode, useState } from 'react';
import type { About, Home } from '../../shared/types.ts';
import { forget, post, useAction, useApi } from '../api.ts';
import { forgetDevice } from '../notifications.tsx';
import { Link } from '../router.tsx';
import { CodeField, Pending, Problem, onFormSubmit, useTitle } from '../ui.tsx';
import { LoginForm } from './Account.tsx';

/** À passer à false une fois les textes relus par un juriste. Le nom et l'adresse de contact se règlent dans wrangler.jsonc. */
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
    <Link to="/mentions-legales">Mentions légales</Link>
    <Link to="/suppression">Supprimer mon compte</Link>
  </p>
);

function Contact() {
  const { data } = useApi<About>('/about');
  if (!data?.contact) return <>la personne responsable de Chut Cadeau (contact à venir)</>;
  return <>{data.contact.name}, <a href={`mailto:${data.contact.email}`}>{data.contact.email}</a></>;
}

export const LegalNotice = () => (
  <Paper title="Mentions légales" draft>
    <h2>Éditeur et directeur de la publication</h2>
    <p><Contact />.</p>
    <p>Chut Cadeau est édité par un particulier, à titre non professionnel.</p>
    <h2>Hébergeur</h2>
    <p>Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, États-Unis. Téléphone : +1 650 319 8930.</p>
    <h2>Signaler un contenu</h2>
    <p>Avec un compte, choisis «&nbsp;Signaler ou bloquer&nbsp;» en bas de la liste concernée. Sans compte, écris à <Contact />, en indiquant le lien de la liste et ce qui pose problème. Chaque signalement est lu par une personne.</p>
  </Paper>
);

export const Privacy = () => (
  <Paper title="Politique de confidentialité" draft>
    <p>Chut Cadeau sert à partager des listes de cadeaux entre proches. Il ne contient ni publicité, ni outil de mesure d'audience, et tes données ne sont ni vendues ni louées.</p>

    <h2>Qui est responsable</h2>
    <p>Pour toute question ou demande : <Contact />.</p>

    <h2>Ce qui est enregistré</h2>
    <ul>
      <li><strong>Ton compte :</strong> ton prénom, ton adresse e-mail, ton mot de passe sous une forme qui ne permet pas de le relire, ton papier cadeau, la date de ta dernière visite et, si tu le donnes, le jour et le mois de ton anniversaire. Jamais l'année.</li>
      <li><strong>Tes listes :</strong> tes idées de cadeaux, avec leur prix, leur lien, leur photo, leurs précisions et les groupes qui les voient. Le lieu et la date qu'un téléphone cache dans ses photos sont effacés avant l'envoi.</li>
      <li><strong>Les listes dont tu t'occupes :</strong> pour un enfant ou un proche sans compte, le prénom, l'anniversaire si tu le donnes, et ses idées de cadeaux.</li>
      <li><strong>Tes échanges :</strong> tes groupes, tes réservations, les tirages au sort, les idées que tu demandes, les personnes que tu bloques et tes signalements.</li>
      <li><strong>Sans compte :</strong> si tu réserves par le lien d'une liste, le prénom que tu donnes et ce que tu réserves.</li>
      <li><strong>Tes appareils :</strong> si tu actives les notifications, l'adresse technique qui permet de les envoyer.</li>
      <li><strong>Ton adresse IP :</strong> gardée un quart d'heure environ, pour limiter les essais de mot de passe et les abus. L'hébergeur peut aussi la garder quelques jours dans ses journaux techniques.</li>
    </ul>
    <p>Chut Cadeau ne demande ni nom de famille, ni numéro de téléphone, et n'accède ni à ta position ni à tes contacts.</p>

    <h2>À quoi ça sert, et pourquoi c'est permis</h2>
    <ul>
      <li><strong>Faire marcher ton compte, tes listes et tes groupes :</strong> c'est le service que tu demandes en t'inscrivant ou en réservant (exécution du contrat).</li>
      <li><strong>T'écrire :</strong> seulement pour un code de connexion, la sécurité de ton compte, une décision qui te concerne ou un compte abandonné. Jamais de publicité.</li>
      <li><strong>Protéger l'application, traiter les signalements :</strong> c'est notre intérêt légitime, et celui des autres membres.</li>
      <li><strong>Les notifications et les rappels d'anniversaire :</strong> uniquement avec ton accord, que tu retires quand tu veux dans ton profil.</li>
    </ul>
    <p>Quand tu colles le lien d'un produit, c'est le serveur de Chut Cadeau qui ouvre la page de la boutique pour y lire le nom, le prix et la photo. Rien sur toi ne lui est transmis.</p>

    <h2>Qui voit quoi</h2>
    <ul>
      <li><strong>Les membres de tes groupes</strong> voient ton prénom, ton anniversaire et les idées que tu partages avec leur groupe. Jamais ton adresse e-mail.</li>
      <li><strong>Les personnes qui ont le lien de ta liste</strong>, si tu en crées un, voient ton prénom et les idées ouvertes à tous tes groupes. Tu peux fermer ce lien à tout moment.</li>
      <li><strong>Tes réservations</strong> sont visibles des autres membres, jamais de la personne qui recevra le cadeau. Pour la liste d'un enfant, la personne qui s'en occupe les voit.</li>
      <li><strong>Un tirage au sort</strong> ne montre à chacun que son propre résultat.</li>
      <li><strong>La personne qui administre</strong> voit dans l'application les signalements, avec l'idée et la personne concernées. Elle gère aussi la base de données, et n'y accède que pour réparer un problème ou répondre à une obligation légale.</li>
      <li><strong>Cloudflare</strong> héberge l'application et ses données, et envoie les e-mails. <strong>Google, Apple, Mozilla ou Microsoft</strong> acheminent les notifications, dont le contenu est chiffré. Ces entreprises américaines peuvent traiter des données hors de l'Union européenne, avec les garanties prévues par leurs contrats, comme les clauses types de la Commission européenne.</li>
    </ul>

    <h2>Combien de temps</h2>
    <ul>
      <li>Ton compte et tes listes : jusqu'à ce que tu les supprimes, ou après 3 ans sans visite. Un e-mail te prévient un mois avant.</li>
      <li>Une réservation sans compte : tant que l'idée est dans la liste et le lien ouvert.</li>
      <li>Une idée retirée : un mois environ, ou plus longtemps si quelqu'un l'avait réservée, pour qu'il soit prévenu.</li>
      <li>Une inscription commencée et pas terminée : une demi-heure, puis elle est effacée au nettoyage suivant.</li>
      <li>Un signalement traité : six mois.</li>
      <li>Après une suppression, des sauvegardes techniques de l'hébergeur peuvent subsister jusqu'à 30 jours.</li>
    </ul>

    <h2>Sur ton appareil</h2>
    <p>Un cookie te garde connecté, pendant 400 jours au plus. Une copie de tes listes permet de les lire sans réseau : elle est effacée quand tu te déconnectes. Rien de tout cela ne sert à te suivre ailleurs.</p>

    <h2>Tes droits</h2>
    <p>Tu peux consulter et corriger tes informations dans l'application, et <Link to="/suppression">supprimer ton compte</Link> toi-même. Pour obtenir une copie de tes données, les récupérer dans un format réutilisable, limiter leur utilisation ou t'y opposer, écris à la personne responsable : tu auras une réponse sous un mois. Tu peux aussi adresser une réclamation à la CNIL, sur <a href="https://www.cnil.fr" target="_blank" rel="noreferrer">cnil.fr</a>.</p>
    <p>Aucune décision te concernant n'est prise automatiquement.</p>

    <h2>Enfants</h2>
    <p>Avant 15 ans, il faut l'accord d'un parent pour créer un compte. Un parent peut aussi tenir la liste d'un enfant sans lui créer de compte : il choisit qui la voit, et peut la supprimer à tout moment.</p>
  </Paper>
);

export const Terms = () => (
  <Paper title="Conditions d'utilisation" draft>
    <p>En créant un compte, ou en réservant sans compte, tu acceptes ces règles. Elles sont courtes, prends une minute pour les lire.</p>

    <h2>Le service</h2>
    <p>Chut Cadeau permet de noter des idées de cadeaux, de les partager et de réserver celles des autres sans gâcher la surprise. Il est gratuit. L'application ne vend rien et ne gère aucun paiement : les achats se font ailleurs, et l'argent d'un cadeau à plusieurs se règle entre vous.</p>

    <h2>Ton compte</h2>
    <ul>
      <li>Utilise un prénom sous lequel tes proches te reconnaissent, sans te faire passer pour quelqu'un d'autre.</li>
      <li>Garde ton mot de passe pour toi : il donne accès à ta liste et à tes réservations.</li>
      <li>Avant 15 ans, demande l'accord d'un parent.</li>
      <li>Ne tiens la liste de quelqu'un que si tu es son parent ou s'il est d'accord.</li>
      <li>Le lien de ta liste ouvre tes idées à toute personne qui l'a : ne le publie pas n'importe où.</li>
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
    <p>Il est aussi interdit d'essayer d'entrer dans le compte d'un autre, de perturber le service, ou de réserver des cadeaux sans intention de les offrir.</p>

    <h2>Signaler, bloquer, contester</h2>
    <p>En bas de chaque liste, tu peux prévenir la personne qui administre, ou bloquer quelqu'un. Un signalement est examiné par une personne, jamais par un robot. Elle peut retirer une idée ou supprimer un compte qui ne respecte pas ces règles.</p>
    <p>La personne concernée reçoit un e-mail qui explique la décision. Elle peut la contester en y répondant : son cas est alors réexaminé.</p>

    <h2>Tes contenus</h2>
    <p>Ce que tu écris reste à toi. Tu autorises seulement Chut Cadeau à l'enregistrer et à le montrer aux personnes que tu as choisies.</p>

    <h2>Nos limites</h2>
    <p>Chut Cadeau est proposé tel quel, gratuitement. Nous faisons de notre mieux, mais une panne ou une erreur reste possible : vérifie avant un achat important. Rien ici ne retire les droits que la loi te donne.</p>

    <h2>Partir, ou changer les règles</h2>
    <p>Tu peux <Link to="/suppression">supprimer ton compte</Link> à tout moment. Si ces conditions changent de façon importante, tu seras prévenu avant. Le droit français s'applique, sans te priver de la protection de la loi du pays où tu vis.</p>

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
        <li>ton prénom, ton adresse e-mail, ton anniversaire et ton mot de passe ;</li>
        <li>ta liste, toutes tes idées et leurs photos ;</li>
        <li>les listes dont tu t'occupes pour un enfant ou un proche ;</li>
        <li>tes réservations, qui redeviennent libres pour les autres.</li>
      </ul>
      <p>Les groupes que tu gères passent au membre le plus ancien. Des sauvegardes techniques de l'hébergeur peuvent subsister jusqu'à 30 jours.</p>
      {!home && <Pending />}
      {home?.state === 'in' && (
        <form onSubmit={submit}>
          <p>Tu utilises le compte <strong>{home.me.name}</strong>. Pour confirmer, tape ton mot de passe.</p>
          <CodeField label="Ton mot de passe" autoComplete="current-password" />
          <Problem>{error}</Problem>
          <div className="actions"><button className="primary danger" disabled={busy}>Supprimer définitivement mon compte</button></div>
        </form>
      )}
      {home?.state === 'out' && (
        <section>
          <h2>Connecte-toi d'abord</h2>
          <LoginForm />
          <p className="hint">Plus accès à ton adresse e-mail ? Écris à <Contact />.</p>
        </section>
      )}
    </Paper>
  );
}
