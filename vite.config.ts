import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', injectRegister: false,
      includeAssets: ['logo.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        // Never needed here: other alphabets, store pictures, and parts of the PDF library this app does not call.
        globIgnores: ['**/screens/**', 'sw-takeover.js', '**/open-sans-{cyrillic,greek,hebrew,vietnamese,math,symbols}*', '**/html2canvas*', '**/purify*', '**/index.es-*'],
        cleanupOutdatedCaches: true, clientsClaim: true, skipWaiting: true, importScripts: ['sw-takeover.js'],
        navigateFallbackDenylist: [/^\/__\//], maximumFileSizeToCacheInBytes: 4_000_000 },
      manifest: {
        name: 'NT-IMS, Nile Tropical', short_name: 'NT-IMS', description: 'Stock, production and dispatch for Nile Tropical Industries',
        theme_color: '#252423', background_color: '#EDEBE9', display: 'standalone', start_url: './', id: '/', scope: './',
        lang: 'en', orientation: 'any', categories: ['business', 'productivity'],
        shortcuts: [['Finished stock', 'products'], ['Orders', 'orders'], ['Dispatch', 'dispatch'], ['Quick entry', 'setup']].map(([name, page]) => ({ name, url: `./#/${page}`, icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] })),
        screenshots: [
          { src: 'screens/wide.png', sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: 'Overview on a computer' },
          { src: 'screens/phone.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Overview on a phone' },
          { src: 'screens/phone-orders.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Orders on a phone' },
        ],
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
