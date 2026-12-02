import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['havoc-icon.svg', 'sql-wasm.wasm'],
      manifest: {
        name: 'Havoc — Topografia & Redes CEMIG',
        short_name: 'Havoc',
        description:
          'Aplicativo mobile offline-first para topografia de campo, croqui e projetos de redes de distribuição e iluminação pública padrão CEMIG.',
        theme_color: '#0b1120',
        background_color: '#0b1120',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          {
            src: 'havoc-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,wasm,png,ico}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osm-tiles-cache',
              expiration: {
                maxEntries: 1500,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/server\.arcgisonline\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'esri-satellite-cache',
              expiration: {
                maxEntries: 1500,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/[a-d]\.basemaps\.cartocdn\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'carto-streets-cache',
              expiration: {
                maxEntries: 1500,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/api\.open-meteo\.com\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'open-meteo-cache',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 6,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          leaflet: ['leaflet'],
          export_docs: ['jspdf', 'jspdf-autotable', 'docx', 'jszip'],
          export_sheets: ['xlsx'],
          geo_wasm: ['geotiff', 'sql.js', 'proj4'],
        },
      },
    },
  },
  optimizeDeps: {
    include: ['sql.js'],
  },
  server: {
    proxy: {
      '/api/vertex-ai': {
        target: 'https://aiplatform.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/vertex-ai/, ''),
      },
      '/api/gemini-ai': {
        target: 'https://generativelanguage.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/gemini-ai/, ''),
      },
    },
  },
  preview: {
    proxy: {
      '/api/vertex-ai': {
        target: 'https://aiplatform.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/vertex-ai/, ''),
      },
      '/api/gemini-ai': {
        target: 'https://generativelanguage.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/gemini-ai/, ''),
      },
    },
  },
});
