import React, { useEffect, useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let capturedPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  installedFlag = isStandalone;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    capturedPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    installedFlag = true;
    capturedPrompt = null;
    notifyListeners();
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(capturedPrompt);
  const [isInstalled, setIsInstalled] = useState<boolean>(installedFlag);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const checkStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (checkStandalone()) {
      installedFlag = true;
    }
    setIsInstalled(installedFlag);
    setDeferredPrompt(capturedPrompt);

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    setIsIOS(iosDevice);

    const sync = () => {
      setDeferredPrompt(capturedPrompt);
      setIsInstalled(installedFlag || checkStandalone());
    };
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const install = async () => {
    if (!capturedPrompt) return false;
    await capturedPrompt.prompt();
    const { outcome } = await capturedPrompt.userChoice;
    if (outcome === 'accepted') {
      installedFlag = true;
      capturedPrompt = null;
      notifyListeners();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export const PWAInstallButton: React.FC<{
  variant?: 'storefront' | 'drawer' | 'nav' | 'seller-topbar' | 'landing';
}> = ({ variant = 'storefront' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const buttonNode = (() => {
    if (variant === 'storefront') {
      return (
        <button
          type="button"
          className="sf-header-action"
          onClick={handleClick}
          aria-label="Install app"
          title="Install DASMARKET app"
        >
          <Download size={20} />
          <span className="sf-header-action-label">Install</span>
        </button>
      );
    }
    if (variant === 'drawer') {
      return (
        <button type="button" onClick={handleClick}>
          <span>
            <Download size={16} /> Install app
          </span>
        </button>
      );
    }
    if (variant === 'seller-topbar') {
      return (
        <button
          type="button"
          className="seller-icon-btn"
          onClick={handleClick}
          title="Install seller app"
          aria-label="Install app"
        >
          <Download size={17} />
        </button>
      );
    }
    if (variant === 'landing') {
      return (
        <button
          type="button"
          onClick={handleClick}
          className="dm-btn dm-btn-outline"
        >
          <Download size={15} />
          <span>Install app</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={handleClick}
        className="dm-btn"
        style={{
          minHeight: 38,
          padding: '0 13px',
          fontSize: 13,
          borderRadius: 8,
          border: '1px solid rgba(255,255,255,0.22)',
          background: 'rgba(255,255,255,0.08)',
          color: '#ffffff',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
        }}
      >
        <Download size={15} />
        <span>Install App</span>
      </button>
    );
  })();

  return (
    <>
      {buttonNode}
      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-ios-guide-title"
          onClick={() => setShowIOSGuide(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(15, 23, 42, 0.56)',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 360,
              borderRadius: 16,
              background: '#ffffff',
              color: '#0f172a',
              padding: 22,
              boxShadow: '0 24px 48px rgba(15, 23, 42, 0.24)',
              border: '1px solid #e2e8f0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <h3 id="pwa-ios-guide-title" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
                Install on iPhone / iPad
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowIOSGuide(false)}
                style={{
                  border: 0,
                  background: '#f1f5f9',
                  color: '#334155',
                  width: 30,
                  height: 30,
                  borderRadius: 999,
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: '12px 0 0', fontSize: 14, lineHeight: 1.55, color: '#475569' }}>
              1. Tap the <Share size={14} style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
              <strong>Share</strong> button in your Safari toolbar.
              <br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              style={{
                marginTop: 16,
                width: '100%',
                border: 0,
                borderRadius: 10,
                background: '#0f52ba',
                color: '#ffffff',
                padding: '10px 14px',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 16,
        left: 16,
        zIndex: 950,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        borderRadius: 10,
        background: '#d97706',
        color: '#ffffff',
        padding: '8px 12px',
        fontSize: 12.5,
        fontWeight: 600,
        boxShadow: '0 10px 24px rgba(15, 23, 42, 0.2)',
      }}
    >
      <WifiOff size={14} />
      <span>Offline Mode — Cached storefront data is active.</span>
    </div>
  );
};
