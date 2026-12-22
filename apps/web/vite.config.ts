import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Optional root .env (gitignored). Real env vars win.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url));
} catch {}

const host = process.env.DEV_HOST ?? '127.0.0.1';
const urlHost = host.includes(':') ? `[${host}]` : host;
const apiPort = Number(process.env.API_PORT ?? 3001);
const webPort = Number(process.env.WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host,
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://${urlHost}:${apiPort}`,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
