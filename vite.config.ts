import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig } from 'vite';

/** Écrit /sw.js avec la liste exacte des fichiers de cette version. */
const offline = (): Plugin => ({
  name: 'hors-connexion',
  apply: 'build',
  async writeBundle({ dir = 'dist' }) {
    const assets = (await readdir(join(dir, 'assets'))).filter((file) => !/-(vietnamese|cyrillic|greek)/.test(file)).sort();
    const files = ['/', '/manifest.webmanifest', '/icone.svg', '/icone-192.png', ...assets.map((file) => `/assets/${file}`)];
    const template = await readFile('src/service-worker.js', 'utf8');
    const version = createHash('sha256')
      .update(template).update(await readFile(join(dir, 'index.html'))).update(files.join()).digest('hex').slice(0, 12);
    await writeFile(join(dir, 'sw.js'), template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files)));
  },
});

export default defineConfig({
  plugins: [react(), offline()],
  build: {
    // Les motifs SVG vont dans la feuille de style. Les polices restent des fichiers :
    // la politique de sécurité (public/_headers) refuse celles qui sont intégrées.
    assetsInlineLimit: (file) => (file.endsWith('.svg') ? undefined : false),
  },
});
