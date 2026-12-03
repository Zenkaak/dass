import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function dynamicHostSeoBuildCleanup() {
  return {
    name: 'dynamic-host-seo-cleanup',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      for (const file of ['robots.txt', 'sitemap.xml']) {
        const target = path.join(distDir, file);
        if (fs.existsSync(target)) {
          fs.rmSync(target, { force: true });
        }
      }
      const builtIndex = path.join(distDir, 'index.html');
      const appShell = path.join(distDir, '_app_shell.html');
      if (fs.existsSync(builtIndex)) {
        fs.copyFileSync(builtIndex, appShell);
        fs.rmSync(builtIndex, { force: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    dynamicHostSeoBuildCleanup(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: null,
        globPatterns: ['**/*.{js,css,ico,png,svg,woff,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//, /^\/assets\//, /^\/manifest-.*\.webmanifest/, /\/[^/?]+\.[^/]+$/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor';
          if (id.includes('/node_modules/lucide-react/')) return 'icons';
          if (id.includes('/node_modules/fflate/')) return 'file-utils';
        },
      },
    },
  },
});
