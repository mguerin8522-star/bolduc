# Chut Cadeau

Nos listes de cadeaux pour Noël et les anniversaires. Chacun remplit la sienne au fil de l'année, les autres y piochent.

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
- Pas d'adresse e-mail : on entre par un lien d'invitation, puis avec son prénom et un code personnel.
- Fonctionne dans le navigateur, sur ordinateur et sur téléphone. Les listes déjà chargées restent lisibles sans réseau.

## Mettre en ligne (gratuit, une seule fois)

1. Crée un compte sur [cloudflare.com](https://dash.cloudflare.com/sign-up). L'offre gratuite suffit, sans carte bancaire.
2. Dans **Workers & Pages**, crée une application à partir d'un dépôt GitHub existant, autorise Cloudflare à lire ce dépôt et choisis-le.
3. Garde le nom `bolduc` et la commande de déploiement proposée, `npx wrangler deploy`. Laisse la commande de build vide. Lance le déploiement.
4. **Ouvre tout de suite l'adresse affichée** (`https://bolduc.<ton-compte>.workers.dev`) et crée ton compte : la première personne qui arrive administre l'application.

Ensuite, chaque modification envoyée sur la branche principale est mise en ligne automatiquement, sans toucher aux données.

## Faire venir ses proches

Ouvre ton groupe avec **Gérer**, puis envoie le lien d'invitation. Toute personne qui a ce lien peut entrer : s'il circule trop, **Changer le lien** annule l'ancien.

Par défaut, seule la personne qui gère le groupe voit ce lien. Elle peut cocher **Peut inviter** en face d'un membre pour le lui confier ; elle reste la seule à pouvoir le changer.

Un **QR code** est proposé à côté de chaque lien, pratique quand on est ensemble.

Pour inviter quelqu'un sans l'ajouter à un de tes groupes : Mon profil → **Inviter sur Chut Cadeau, sans groupe**. Il crée ensuite les siens. Ce lien est réservé à la personne qui administre, et n'existe pas tant qu'elle ne l'a pas créé.

Pour retrouver l'application comme les autres sur un téléphone (l'application l'explique aussi à chacun) :

- iPhone, dans Safari : Partager, puis **Sur l'écran d'accueil** ;
- Android, dans Chrome : menu ⋮, puis **Ajouter à l'écran d'accueil**. On peut alors partager une page de boutique directement vers Chut Cadeau.

## Sécurité et textes légaux

- **Signaler ou bloquer** se trouve en bas de la liste de chaque personne. Les signalements arrivent dans **Mon profil → Signalements** de la personne qui administre.
- Chacun peut supprimer son compte sur `/suppression`, avec ou sans l'application installée.
- La lecture d'un lien (`worker/preview.ts`) n'accepte que des sites publics. Amazon, Fnac, Decathlon ou Cultura la refusent souvent : le nom vient alors de l'adresse, et le reste se remplit à la main.
- `/confidentialite` et `/conditions` sont des **projets**, dans `src/pages/Legal.tsx`. Avant une ouverture au public : renseigner `CONTACT`, faire relire les textes, puis passer `DRAFT` à `false`. Toute nouvelle donnée enregistrée doit y être décrite.

## Notifications

Chacun les accepte une fois par appareil, depuis **Ma liste** ou **Mon profil → Notifications**. Sur iPhone et iPad, il faut d'abord ajouter Chut Cadeau à l'écran d'accueil et l'ouvrir par son icône.

Les rappels d'anniversaire partent chaque matin (`triggers` dans `wrangler.jsonc`). Chacun peut les couper dans **Mon profil → Notifications**.

Elles passent par le service de chaque navigateur (Google, Apple, Mozilla, Microsoft), gratuitement et sans compte à créer. Leur contenu est chiffré.

## Dépannage

**Un proche a oublié son code.** Mon profil → Comptes → **Nouveau code**, et envoie-lui le lien.

**Tu as oublié le tien.** Dans Cloudflare, ouvre l'application `bolduc`, puis ses réglages de variables et secrets. Ajoute un *secret* nommé `CODE_SECOURS`, d'au moins 12 caractères. Connecte-toi avec ton prénom et ce secret comme code, change ton code dans Mon profil en donnant ce même secret comme code actuel, puis supprime le secret.

## Modifier l'application

Il faut Node.js 22.19 ou plus récent.

```
npm install
npm run dev      # http://localhost:8787, avec une base locale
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
Pour changer la base, ajoute une étape à la fin de `MIGRATIONS` dans `worker/schema.ts`.
Pour changer le nom, cherche « Chut Cadeau » dans `index.html`, `public/manifest.webmanifest`, `src/` et `worker/`. L'application s'appelait Bolduc : ce mot reste dans l'adresse, le cookie et le stockage des navigateurs. Ne l'y change pas, sinon tout le monde serait déconnecté ou perdrait l'adresse du site.
