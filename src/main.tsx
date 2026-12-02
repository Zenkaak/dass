import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';

const PRELOAD_RELOAD_KEY = 'dasmarket-preload-reload';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const alreadyRetried = sessionStorage.getItem(PRELOAD_RELOAD_KEY);
    if (!alreadyRetried) {
      sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (registration) {
      void registration.update().catch(() => {});
    }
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
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith('dasnet-storefront-cache-')) {
          localStorage.removeItem(key);
        }
      }
    } catch {}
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
            <h1 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 700 }}>Unable to load page</h1>
            <p style={{ margin: '0 0 18px', fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
              A cached version of this storefront may be out of date. Reload to fetch the latest version.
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
              Reload page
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
