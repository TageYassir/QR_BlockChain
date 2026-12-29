import { defineConfig } from 'vite';

const apiProxyTarget =
  process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:4000';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    proxy: {
      '/api': apiProxyTarget,
      '/storage': apiProxyTarget,
    },
  },
});