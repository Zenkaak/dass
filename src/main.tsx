import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

// Remove legacy Workbox workers and their cached app shell. A stale worker can
// keep serving an obsolete index.html/chunk set after a production deployment.
async function clearLegacyStorefrontWorker() {
  if (!('serviceWorker' in navigator)) return;

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const hasLegacyWorker = registrations.length > 0 || Boolean(navigator.serviceWorker.controller);
    if (!hasLegacyWorker) return;

    const cleanupKey = 'dasmarket:legacy-sw-cleanup:v1';
    if (sessionStorage.getItem(cleanupKey) === 'done') return;
    sessionStorage.setItem(cleanupKey, 'done');

    await Promise.all(registrations.map((registration) => registration.unregister()));
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
    }
    window.location.reload();
  } catch (error) {
    console.warn('[DASMARKET] Legacy offline cache cleanup failed', error);
  }
}

void clearLegacyStorefrontWorker();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
