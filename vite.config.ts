import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // Les motifs SVG vont dans la feuille de style. Les polices restent des fichiers :
    // la politique de sécurité (public/_headers) refuse celles qui sont intégrées.
    assetsInlineLimit: (file) => (file.endsWith('.svg') ? undefined : false),
  },
});
