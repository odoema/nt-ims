import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,woff2,png,svg}'], navigateFallbackDenylist: [/^\/__\//], maximumFileSizeToCacheInBytes: 4_000_000 },
      manifest: {
        name: 'NT-IMS, Nile Tropical', short_name: 'NT-IMS', description: 'Stock, production and dispatch for Nile Tropical Industries',
        theme_color: '#1A2F66', background_color: '#F3F6FB', display: 'standalone', start_url: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
