import { createTestHarness, experimental_readRawConfig as readConfig } from 'wrangler';

const ORIGIN = 'https://bolduc.test';

type Reply = { status: number; body: any; text: string };

/** Démarre l'application dans le vrai moteur de Cloudflare, avec une base vide. */
export async function startApp(vars: Record<string, string> = {}) {
  // La configuration de production, sans construire les pages : les tests ne portent que sur le serveur.
  const { assets: _assets, build: _build, ...config } = readConfig({ config: './wrangler.jsonc' }).rawConfig;
  const server = createTestHarness({ workers: [{ config: { ...config, vars } }] });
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
  /** Coupe et relance l'application en gardant ses données, comme après une mise à jour. */
  const restart = () => server.getWorker().evictDurableObject('Store', { name: 'principal' });
  return { device, restart, stop: () => server.close() };
}

export type App = Awaited<ReturnType<typeof startApp>>;
export type Device = ReturnType<App['device']>;

export async function setup(app: App, name = 'Marie', groupName = 'Famille') {
  const device = app.device();
  await device.post('/setup', { name, code: 'sapin24', groupName });
  return device;
}

export async function invite(app: App, host: Device, name: string, groupIndex = 0) {
  const { groups } = await host.home();
  const device = app.device();
  const reply = await device.post(`/invites/${groups[groupIndex].inviteToken}/register`, { name, code: 'sapin24' });
  if (reply.status !== 200) throw new Error(reply.text);
  return device;
}

export const idOf = async (device: Device) => (await device.home()).me.id as string;
export const addItem = async (device: Device, title: string, extra = {}) =>
  (await device.post('/items', { title, ...extra })).body.id as string;
