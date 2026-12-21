import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The player is served from /player on the Synx site, so every asset path starts with /player/.
export default defineConfig({
  plugins: [react()],
  base: '/player/',
  server: {
    host: '127.0.0.1',
    port: 3000,
  },
  build: {
    outDir: 'build',
  },
});
