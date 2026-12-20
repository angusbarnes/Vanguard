import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * In development the client is served by Vite on :5173 and proxies API and
 * Socket.IO traffic to the Fastify server, so the browser sees one origin and
 * the session cookie works without CORS.
 */
const apiTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  build: {
    // Phaser alone is ~1.2 MB minified and is already split into its own lazy chunk.
    chunkSizeWarningLimit: 1600,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
      '/socket.io': { target: apiTarget, ws: true, changeOrigin: false },
    },
  },
});
