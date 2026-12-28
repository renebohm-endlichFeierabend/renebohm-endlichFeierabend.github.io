import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// COCKPIT=1: Fassung für das Cockpit auf dem eigenen Server (Speichern dort statt in
// Google Drive, Pfad /lehrertool/). Ohne die Variable unverändert die GitHub-Pages-Fassung.
const COCKPIT = process.env.COCKPIT === '1';
const BASE = COCKPIT ? '/lehrertool/' : '/tool/';

export default defineConfig({
  base: BASE,
  define: { __COCKPIT__: JSON.stringify(COCKPIT) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.png', 'icon-512.png', 'sounds/*.mp3'],
      manifest: {
        name: 'Feierabend-Notenbuch',
        short_name: 'Notenbuch',
        description: 'Noten, Aufgaben, Videos und Meditation für Lehrkräfte',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        background_color: '#fafaf7',
        theme_color: '#1c1917',
        icons: [
          { src: `${BASE}icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${BASE}icon-512.png`, sizes: '512x512', type: 'image/png' },
          { src: `${BASE}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,mp3,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/www\.googleapis\.com\/.*/i,
            handler: 'NetworkFirst',
            options: { cacheName: 'google-api-cache' },
          },
        ],
      },
    }),
  ],
});
