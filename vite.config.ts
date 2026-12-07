import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import os from 'node:os';

function getLocalLanIpv4(): string {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const addr of list ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return '127.0.0.1';
}

function havocLocalSyncPlugin(): Plugin {
  const rooms = new Map<string, string>();
  const roomPhotos = new Map<string, Map<string, string>>();
  const roomSignals = new Map<string, Array<{ type: string; pointId: string; photoId: string }>>();
  const roomDeltas = new Map<string, Array<{ seq: number; [k: string]: unknown }>>();
  const roomDeltaSeq = new Map<string, number>();
  const registerMiddleware = (
    middlewares: {
      use: (
        route: string,
        fn: (
          req: { method?: string; url?: string; on: (ev: string, cb: (c?: Buffer) => void) => void },
          res: {
            statusCode: number;
            setHeader: (k: string, v: string) => void;
            end: (body?: string) => void;
          },
        ) => void,
      ) => void;
    },
  ) => {
    middlewares.use('/api/havoc-sync', (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');

      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      const urlObj = new URL(req.url || '/', 'http://localhost');
      const code = urlObj.searchParams.get('code') || '';

      if (urlObj.pathname === '/ping') {
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, ip: getLocalLanIpv4() }));
        return;
      }

      if (urlObj.pathname === '/package' && req.method === 'GET') {
        res.statusCode = 200;
        res.end(rooms.get(code) || '{}');
        return;
      }

      if (urlObj.pathname === '/push' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => {
          if (c) chunks.push(c);
        });
        req.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if (code && body) rooms.set(code, body);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      if (urlObj.pathname === '/delta') {
        if (req.method === 'POST') {
          const chunks: Buffer[] = [];
          req.on('data', (c) => {
            if (c) chunks.push(c);
          });
          req.on('end', () => {
            try {
              const body = Buffer.concat(chunks).toString('utf8');
              const parsed = JSON.parse(body) as Record<string, unknown>;
              const nextSeq = (roomDeltaSeq.get(code) ?? 0) + 1;
              roomDeltaSeq.set(code, nextSeq);
              const entry = { ...parsed, seq: nextSeq };
              const list = roomDeltas.get(code) ?? [];
              list.push(entry);
              roomDeltas.set(code, list.length > 500 ? list.slice(-500) : list);
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true, seq: nextSeq }));
            } catch {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Delta JSON inválido' }));
            }
          });
          return;
        }
        if (req.method === 'GET') {
          const since = Number(urlObj.searchParams.get('since') || '0');
          const list = roomDeltas.get(code) ?? [];
          const pending = list.filter((d) => Number(d.seq || 0) > since);
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              latestSeq: roomDeltaSeq.get(code) ?? 0,
              deltas: pending,
            }),
          );
          return;
        }
      }

      if (urlObj.pathname === '/photo-signal' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => {
          if (c) chunks.push(c);
        });
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks).toString('utf8');
            const sig = JSON.parse(body) as { type: string; pointId: string; photoId: string };
            if (code && sig?.photoId) {
              const list = roomSignals.get(code) ?? [];
              if (!list.some((s) => s.photoId === sig.photoId)) {
                list.push(sig);
                roomSignals.set(code, list);
              }
            }
          } catch {
            // ignore malformed signal
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      if (urlObj.pathname === '/photo-signal' && req.method === 'GET') {
        res.statusCode = 200;
        res.end(JSON.stringify({ signals: roomSignals.get(code) ?? [] }));
        return;
      }

      if (urlObj.pathname === '/photo') {
        const photoId = urlObj.searchParams.get('photoId') || '';
        if (!photoId) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'photoId ausente' }));
          return;
        }
        if (req.method === 'POST') {
          const chunks: Buffer[] = [];
          req.on('data', (c) => {
            if (c) chunks.push(c);
          });
          req.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            if (code && body) {
              const map = roomPhotos.get(code) ?? new Map<string, string>();
              map.set(photoId, body);
              roomPhotos.set(code, map);
            }
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true }));
          });
          return;
        }
        if (req.method === 'GET') {
          const map = roomPhotos.get(code);
          const photoJson = map?.get(photoId);
          if (photoJson) {
            res.statusCode = 200;
            res.end(photoJson);
          } else {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'Foto não encontrada' }));
          }
          return;
        }
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found' }));
    });
  };

  return {
    name: 'havoc-local-sync',
    configureServer(server) {
      registerMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      registerMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    havocLocalSyncPlugin(),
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
    cssCodeSplit: false,
    target: 'es2020',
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
