import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Explicitly package only the reviewed static assets, even on an older checkout with local JARs.
  build: { copyPublicDir: false, license: { fileName: 'bundled-licenses.md' }, manifest: true },
  worker: { format: 'es' },
  server: { port: 5173 },
});
