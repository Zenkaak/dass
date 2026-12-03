import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';

const PRELOAD_RELOAD_KEY = 'dasmarket-preload-reload';
const STALE_CACHE_PREFIX = 'dasnet-storefront-cache-';

async function recoverStaleApp() {
  try {
    if (sessionStorage.getItem(PRELOAD_RELOAD_KEY)) return;
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
  } catch {
    window.location.reload();
    return;
  }

  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STALE_CACHE_PREFIX)) localStorage.removeItem(key);
    }

    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => /workbox-precache|workbox-runtime|vite-pwa/i.test(name))
          .map((name) => caches.delete(name)),
      );
    }

    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.update().catch(() => undefined)));
    }
  } catch (error) {
    console.warn('Automatic storefront recovery could not clear every cache:', error);
  }

  window.location.reload();
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  void recoverStaleApp();
});

let updateSW: (reloadPage?: boolean) => Promise<void> = async () => undefined;

updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    void registration.update().catch(() => undefined);

    // Check for a new deployment when the app returns to the foreground or network.
    const checkForUpdate = () => {
      if (navigator.onLine) void registration.update().catch(() => undefined);
    };
    window.addEventListener('focus', checkForUpdate);
    window.addEventListener('online', checkForUpdate);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    });
    window.setInterval(checkForUpdate, 5 * 60 * 1000);
  },
});

type ErrorBoundaryState = { hasError: boolean; message: string };

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected storefront error',
    };
  }

  componentDidCatch(error: unknown) {
    console.error('Storefront render error:', error);
    // First attempt is automatic. The manual reload screen is only a last resort.
    void recoverStaleApp();
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: '24px',
            background: '#fafafa',
            color: '#0a1628',
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <section
            style={{
              maxWidth: 420,
              width: '100%',
              background: '#ffffff',
              border: '1px solid rgba(15, 23, 42, 0.12)',
              borderRadius: 14,
              padding: 24,
              textAlign: 'center',
              boxShadow: '0 10px 28px -8px rgba(15, 23, 42, 0.09)',
            }}
          >
            <h1 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 700 }}>Updating storefront…</h1>
            <p style={{ margin: '0 0 18px', fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
              We’re refreshing the app automatically. Please wait a moment.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                border: 0,
                borderRadius: 10,
                background: '#0068B5',
                color: '#ffffff',
                padding: '10px 18px',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reload now
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
