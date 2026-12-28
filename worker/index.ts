import { DurableObject } from 'cloudflare:workers';
import { assetLinks } from './android.ts';
import { createApi } from './api.ts';
import { createMailer } from './mail.ts';
import { migrate } from './schema.ts';

export type Env = {
  STORE: DurableObjectNamespace<Store>;
  EMAIL?: Parameters<typeof createMailer>[0];
  /** L'adresse qui envoie les e-mails, sur un domaine à soi. */
  MAIL_FROM?: string;
  /** Qui est responsable de Chut Cadeau : affiché dans les textes légaux. */
  CONTACT_NAME?: string;
  CONTACT_EMAIL?: string;
  /** Le compte ouvert avec cette adresse reçoit les signalements. Sans elle, c'est CONTACT_EMAIL. */
  ADMIN_EMAIL?: string;
  /** L'application du Play Store : son nom technique, et l'empreinte de sa signature (plusieurs, séparées par des virgules). */
  ANDROID_PACKAGE?: string;
  ANDROID_FINGERPRINTS?: string;
  /** Pour les essais seulement : les e-mails partent vers cette adresse web au lieu d'une vraie boîte. */
  MAIL_TEST_URL?: string;
};

/** Un seul exemplaire pour toute l'application : il contient la base SQLite et sert l'API. */
export class Store extends DurableObject<Env> {
  #api: ReturnType<typeof createApi>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    migrate(ctx.storage);
    this.#api = createApi(ctx.storage, {
      admin: env.ADMIN_EMAIL || env.CONTACT_EMAIL,
      contact: env.CONTACT_NAME && env.CONTACT_EMAIL ? { name: env.CONTACT_NAME, email: env.CONTACT_EMAIL } : null,
      mail: createMailer(env.EMAIL, env.MAIL_FROM, env.CONTACT_EMAIL, env.MAIL_TEST_URL),
    });
  }

  override fetch(request: Request) {
    return this.#api.app.fetch(request);
  }

  async everyMorning() {
    await this.#api.forgetInactive(Date.now());
    await this.#api.remindBirthdays();
  }
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/.well-known/assetlinks.json') {
      const links = assetLinks(env.ANDROID_PACKAGE, env.ANDROID_FINGERPRINTS);
      return links ? Response.json(links, { headers: { 'Cache-Control': 'public, max-age=300' } }) : new Response(null, { status: 404 });
    }
    if (!pathname.startsWith('/api/')) return new Response(null, { status: 404 });
    return env.STORE.get(env.STORE.idFromName('principal')).fetch(request);
  },
  /** Tous les matins, voir « triggers » dans wrangler.jsonc. */
  async scheduled(_event, env) {
    await env.STORE.get(env.STORE.idFromName('principal')).everyMorning();
  },
} satisfies ExportedHandler<Env>;
