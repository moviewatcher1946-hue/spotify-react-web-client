import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev and the Synx site serve the player from /player/.
// The Docker build for Render sets BASE_PATH=/ because Render serves the app from the site root.
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH || '/player/',
  server: {
    host: '127.0.0.1',
    port: 3000,
  },
  build: {
    outDir: 'build',
  },
});
