# Chut Cadeau, version publique

Des listes de cadeaux entre proches, ouvertes à tout le monde. Chacun note ses envies, les autres se répartissent les cadeaux en secret.

> Cette branche (`public`) est **à part** de la version familiale (`main`), qui porte le même nom affiché : autre application Cloudflare, autre adresse, autres données. Rien de ce qui se passe ici ne touche le site familial, et `scripts/garde.mjs` empêche de les confondre.

- Une idée : un nom, et si on veut un lien vers le produit, une photo, un prix et des précisions. Quand on colle un lien, le nom, le prix et la photo se remplissent si la boutique le permet.
- Le **cœur** signale ses coups de cœur. Les listes se trient par coup de cœur, date ou prix.
- **Je l'offre** réserve un cadeau. Les autres voient qu'il est pris et par qui ; la personne qui le recevra ne voit rien.
- **À plusieurs** ouvre un cadeau aux autres, qui choisissent **Je participe**.
- Si une idée réservée est modifiée ou retirée, la personne qui l'offre le voit dans **À offrir**.
- Une fois donné, on marque le cadeau **Offert** ; la personne qui l'a eu le marque **Reçu**. Aucun des deux ne dévoile une réservation.
- **Demander des idées** prévient un proche dans l'application, une fois par semaine au plus. Il reçoit aussi une notification s'il l'a acceptée sur son appareil. Tant qu'une liste est vide, on peut le faire directement depuis **Les listes**. Dès qu'il ajoute une idée, ceux qui l'attendaient sont prévenus à leur tour.
- Plusieurs groupes possibles (famille, belle-famille, amis). Chacun garde une seule liste, visible dans tous ses groupes ; pour chaque idée, on peut choisir ceux qui la voient.
- **Liste pour un enfant** (ou un proche sans compte) : un parent la remplit, choisit qui la voit, et sait qui offre quoi.
- Les **prochains anniversaires** s'affichent dans **À offrir**, avec un rappel 2 semaines puis 3 jours avant pour ceux qui l'acceptent. La date se voit aussi sur la liste de chacun ; si elle manque, on peut la demander par message. Elle est proposée une fois, sans obligation, puis se change dans **Mon profil**.
- **Lien de ma liste** : l'ouvrir et y réserver ne demande pas de compte, juste un prénom. La personne concernée ne voit rien, même par ce lien si elle est connectée.
- **Tirage au sort** dans un groupe, avec budget et exclusions. Chacun ne voit que son résultat, y compris la personne qui l'a lancé.
- Un compte s'ouvre avec une adresse e-mail, confirmée par un code à 6 chiffres. Un mot de passe oublié se change de la même façon, sans l'aide de personne.
- Fonctionne dans le navigateur, sur ordinateur et sur téléphone. Les listes déjà chargées restent lisibles sans réseau.

## Avant d'ouvrir au public

Tant que les réglages de l'étape 5 sont vides, la page d'accueil s'affiche mais **personne ne peut s'inscrire**. Ne les remplis qu'une fois le reste prêt.

1. **Un nom de domaine**, ajouté à Cloudflare.
2. **L'offre payante de Cloudflare** (Workers Paid) : elle permet d'envoyer des e-mails à tout le monde et de protéger les mots de passe comme il faut.
3. **L'envoi d'e-mails** : dans Cloudflare, active le service d'envoi pour ce domaine.
4. **Une application à part** : dans **Workers & Pages**, crée une application à partir de ce dépôt, nommée `chut-cadeau`, avec `public` comme branche de production. Relie-lui le domaine. Sa commande de déploiement, `test "$WORKERS_CI_BRANCH" = public && npx wrangler deploy`, refuse toute autre branche : garde-la telle quelle.
5. **Les réglages**, dans `wrangler.jsonc` : `CONTACT_NAME` et `CONTACT_EMAIL` (affichés dans les textes légaux) et `MAIL_FROM` (l'adresse qui envoie, par exemple `bonjour@ton-domaine.fr`).
6. **Le compte qui administre** : ajoute un *secret* `ADMIN_EMAIL` dans Cloudflare avec ton adresse, puis inscris-toi avec elle. Sans lui, c'est `CONTACT_EMAIL`.
7. **Les textes légaux**, dans `src/pages/Legal.tsx` : les faire relire par un juriste, puis passer `DRAFT` à `false`.

## Relier l'application Android

L'application du Play Store affiche ce site. Pour qu'elle s'ouvre sans barre de navigateur, le site doit la reconnaître, dans `wrangler.jsonc` :

- `ANDROID_PACKAGE` : son nom technique, choisi à la création du paquet et définitif (par exemple `fr.mondomaine.app`, sans tiret).
- `ANDROID_FINGERPRINTS` : l'empreinte SHA-256 de la **clé de signature de l'application**, à copier dans la Play Console. Pour essayer aussi un paquet installé à la main, ajoute celle de ta clé d'envoi après une virgule.

Le site répond alors sur `/.well-known/assetlinks.json`. S'il renvoie une erreur 404, un des deux réglages est vide ou mal copié.

## Signalements

Chaque signalement envoie un e-mail à `ADMIN_EMAIL`, et une notification si elle est activée. Il se traite dans **Mon profil → Signalements** : retirer l'idée, supprimer le compte, ou marquer comme traité. La personne concernée reçoit une explication et peut répondre pour contester.

La personne qui administre ne voit ni les comptes, ni les groupes, ni les listes : seulement les signalements et deux totaux.

## Sécurité

- Les essais de connexion se comptent par compte **et** par ligne internet : se tromper à la place de quelqu'un ne l'empêche pas d'entrer chez lui.
- Rien n'indique à un inconnu si une adresse a déjà un compte.
- Un compte sans visite pendant 3 ans est effacé, un mois après un e-mail d'avertissement.
- La lecture d'un lien (`worker/preview.ts`) n'accepte que des sites publics. Amazon, Fnac, Decathlon ou Cultura la refusent souvent : le nom vient alors de l'adresse.

## Modifier l'application

Il faut Node.js 22.19 ou plus récent.

```
npm install
npm run dev      # http://localhost:8787, avec une base locale (voir plus bas pour s'inscrire)
npm test         # le serveur, dans le vrai moteur de Cloudflare
npm run check    # vérification des types
```

| Dossier | Contenu |
| --- | --- |
| `src/` | L'interface (React). Les papiers cadeaux sont dans `src/papers/`. |
| `worker/` | Le serveur et la base SQLite, dans un seul Durable Object. |
| `shared/` | Les types communs aux deux. |
| `test/` | Les tests. `surprise.test.ts` garantit qu'aucune réservation n'est révélée. |

`src/service-worker.js` et `src/copies.ts` gèrent l'usage sans réseau : augmente le numéro dans `copies.ts` si la forme des données change.
Pour s'inscrire en local, il faut une fausse boîte aux lettres : ajoute `--var MAIL_TEST_URL:http://127.0.0.1:9988/ --var CONTACT_NAME:Essai --var CONTACT_EMAIL:essai@exemple.fr` à `npm run dev --`, et lance un petit serveur sur ce port : il recevra les e-mails au lieu de vraies adresses.

Pour changer la base, ajoute une étape à la fin de `MIGRATIONS` dans `worker/schema.ts`.
Pour changer le nom, cherche « Chut Cadeau » dans `index.html`, `public/manifest.webmanifest`, `src/` et `worker/`.
