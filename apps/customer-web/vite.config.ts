import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const port = Number(process.env.WEB_PORT ?? 5180);
const proxy = {
  '/api': { target: process.env.API_URL ?? 'http://localhost:4010', changeOrigin: true },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: '/',
        name: 'FreshFactory',
        short_name: 'FreshFactory',
        description: 'Farm-sourced dairy, delivered to your home.',
        lang: 'en-IN',
        theme_color: '#17633f',
        background_color: '#f8fbf9',
        display: 'standalone',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // API calls must always reach the server: prices and slots can never come from a cache.
      workbox: { navigateFallbackDenylist: [/^\/api\//] },
    }),
  ],
  server: { port, strictPort: true, proxy },
  preview: { port, strictPort: true, proxy },
});
