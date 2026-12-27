import { DurableObject } from 'cloudflare:workers';
import { createApi } from './api.ts';
import { migrate } from './schema.ts';

export type Env = {
  STORE: DurableObjectNamespace<Store>;
  /** Secret facultatif, à poser le temps de récupérer l'accès administrateur (voir README). */
  CODE_SECOURS?: string;
};

/** Un seul exemplaire pour toute l'application : il contient la base SQLite et sert l'API. */
export class Store extends DurableObject<Env> {
  #api: ReturnType<typeof createApi>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    migrate(ctx.storage);
    this.#api = createApi(ctx.storage, env.CODE_SECOURS);
  }

  override fetch(request: Request) {
    return this.#api.app.fetch(request);
  }

  remindBirthdays() {
    return this.#api.remindBirthdays();
  }
}

export default {
  fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return new Response(null, { status: 404 });
    return env.STORE.get(env.STORE.idFromName('principal')).fetch(request);
  },
  /** Tous les matins, voir « triggers » dans wrangler.jsonc. */
  async scheduled(_event, env) {
    await env.STORE.get(env.STORE.idFromName('principal')).remindBirthdays();
  },
} satisfies ExportedHandler<Env>;
