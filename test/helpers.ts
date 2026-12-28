import { type AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { createTestHarness, experimental_readRawConfig as readConfig } from 'wrangler';

const ORIGIN = 'https://chutcadeau.test';

export const CODE = 'sapin-bleu';
export const emailOf = (name: string) => `${name.normalize('NFD').replace(/[^\w]/g, '').toLowerCase()}@exemple.fr`;
export type Mail = { to: string; subject: string; text: string };

type Reply = { status: number; body: any; text: string };

/** Démarre l'application dans le vrai moteur de Cloudflare, avec une base vide. */
export async function startApp(vars: Record<string, string> = {}) {
  // Une boîte aux lettres : reçoit ce que l'application aurait envoyé par e-mail.
  const mails: Mail[] = [];
  const post = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => { body += part; });
    request.on('end', () => { mails.push(JSON.parse(body)); response.end(); });
  });
  await new Promise<void>((resolve) => { post.listen(0, '127.0.0.1', resolve); });
  const settings = {
    MAIL_TEST_URL: `http://127.0.0.1:${(post.address() as AddressInfo).port}/`,
    CONTACT_NAME: 'Marie Exemple', CONTACT_EMAIL: 'contact@exemple.fr', ADMIN_EMAIL: emailOf('Marie'), ...vars,
  };
  // La configuration de production, sans construire les pages : les tests ne portent que sur le serveur.
  const { assets: _assets, build: _build, ...config } = readConfig({ config: './wrangler.jsonc' }).rawConfig;
  const server = createTestHarness({ workers: [{ config: { ...config, vars: settings } }] });
  await server.listen();

  let ip = 0;
  /** Un appareil : garde son cookie de session, comme un navigateur. */
  function device() {
    let cookie = '';
    const address = `10.0.0.${++ip}`;
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
      const response = await server.fetch(`${ORIGIN}/api${path}`, {
        method,
        headers: { cookie, 'cf-connecting-ip': address, 'content-type': 'application/json', origin: ORIGIN, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null, text };
    };
    return {
      get: (path: string) => call('GET', path),
      post: (path: string, body: unknown = {}, headers?: Record<string, string>) => call('POST', path, body, headers),
      patch: (path: string, body: unknown) => call('PATCH', path, body),
      del: (path: string) => call('DELETE', path),
      home: async () => (await call('GET', '/home')).body,
      /** Pour ce qui n'est pas du JSON, comme une photo. */
      raw: async (path: string) => {
        const response = await server.fetch(`${ORIGIN}/api${path}`, { headers: { cookie } });
        await response.arrayBuffer();
        return { type: response.headers.get('content-type'), cache: response.headers.get('cache-control') };
      },
    };
  }
  /** Une adresse hors de l'API, comme un navigateur ou Android l'ouvrirait. */
  async function fetchPage(path: string) {
    const response = await server.fetch(`${ORIGIN}${path}`);
    return { status: response.status, type: response.headers.get('content-type'), text: await response.text() };
  }
  /** Coupe et relance l'application en gardant ses données, comme après une mise à jour. */
  const restart = () => server.getWorker().evictDurableObject('Store', { name: 'principal' });
  /** Le dernier e-mail reçu à une adresse. Certains partent après la réponse : on laisse un peu de temps. */
  async function mailTo(email: string, isRight: (mail: Mail) => boolean = () => true) {
    for (let i = 0; i < 100; i++) {
      const mail = mails.findLast((one) => one.to === email && isRight(one));
      if (mail) return mail;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Aucun e-mail pour ${email}`);
  }
  const pinFor = async (email: string) => (await mailTo(email, (mail) => /^\d{3} \d{3}/.test(mail.subject))).subject.slice(0, 7);
  const stop = async () => { await server.close(); post.close(); };
  return { device, fetch: fetchPage, restart, stop, mails, mailTo, pinFor };
}

export type App = Awaited<ReturnType<typeof startApp>>;
export type Device = ReturnType<App['device']>;

/** Ouvre un compte de bout en bout, code reçu par e-mail compris. */
export async function signUp(app: App, name: string, email = emailOf(name), device = app.device()) {
  const asked = await device.post('/signup', { name, email, code: CODE, accepted: true });
  if (asked.status !== 200) throw new Error(asked.text);
  const reply = await device.post('/signup/confirm', { id: asked.body.id, pin: await app.pinFor(email) });
  if (reply.status !== 200) throw new Error(reply.text);
  return device;
}

export async function setup(app: App, name = 'Marie', groupName = 'Famille') {
  const device = await signUp(app, name);
  await device.post('/groups', { name: groupName });
  return device;
}

export async function invite(app: App, host: Device, name: string, groupIndex = 0) {
  const { groups } = await host.home();
  const device = await signUp(app, name);
  const reply = await device.post(`/invites/${groups[groupIndex].inviteToken}/join`);
  if (reply.status !== 200) throw new Error(reply.text);
  return device;
}

export const idOf = async (device: Device) => (await device.home()).me.id as string;
export const addItem = async (device: Device, title: string, extra = {}) =>
  (await device.post('/items', { title, ...extra })).body.id as string;
