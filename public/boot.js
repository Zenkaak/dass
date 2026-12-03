// Synchronous storefront pre-hydration SEO & boot shell
(function () {
  try {
    var host = location.hostname.toLowerCase();
    var path = location.pathname.replace(/^\/+|\/+$/g, '');
    var first = (path.split('/')[0] || '').toLowerCase();
    var platformHosts = [
      'dasmarket.co.ke',
      'www.dasmarket.co.ke',
      'app.dasmarket.co.ke',
      'mambu.dasmarket.co.ke',
      'localhost',
      '127.0.0.1',
    ];
    var platform =
      platformHosts.indexOf(host) !== -1 ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.run.app') ||
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.aistudio.google.com');
    var tenantSub =
      host.endsWith('.dasmarket.co.ke') &&
      ['www', 'app', 'mambu'].indexOf(host.split('.')[0]) === -1;
    var reserved = [
      '',
      'login',
      'auth',
      'signup',
      'reset-password',
      'dashboard',
      'platform-admin',
      'create-online-store',
      'ecommerce-platform',
      'sell-online-with-mpesa',
      'custom-domain-online-store',
      'online-store-management',
    ];
    var seller =
      host.startsWith('adm.') || first === 'dashboard' || first === 'auth';
    var isDash =
      host === 'mambu.dasmarket.co.ke' ||
      host.startsWith('adm.') ||
      first === 'dashboard' ||
      first === 'platform-admin';
    var storefront =
      !seller &&
      (tenantSub || !platform || (Boolean(first) && reserved.indexOf(first) === -1));
    var isStore =
      !isDash &&
      (Boolean(tenantSub) || !platform || (Boolean(first) && reserved.indexOf(first) === -1));

    var storeSlug =
      platform && first && reserved.indexOf(first) === -1
        ? '&slug=' + encodeURIComponent(first)
        : '';
    var href = seller
      ? '/api/storefront?manifest=1&type=seller'
      : storefront
        ? '/api/storefront?manifest=1&type=store' + storeSlug
        : '/api/storefront?manifest=1&type=platform';

    var link = document.querySelector('link[rel="manifest"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'manifest';
      document.head.appendChild(link);
    }
    link.href = href;

    if (storefront) {
      var bareHost = host.replace(/^www\./, '');
      var canonicalOrigin = bareHost === 'blackhole.co.ke' ? 'https://blackhole.co.ke' : location.origin;
      var canonicalLink = document.querySelector('link[rel="canonical"]');
      if (canonicalLink && /dasmarket\.co\.ke/i.test(canonicalLink.getAttribute('href') || '')) {
        canonicalLink.setAttribute('href', canonicalOrigin + location.pathname);
      }
      var ogUrl = document.querySelector('meta[property="og:url"]');
      if (ogUrl && /dasmarket\.co\.ke/i.test(ogUrl.getAttribute('content') || '')) {
        ogUrl.setAttribute('content', canonicalOrigin + location.pathname);
      }
      var hasPlatformPlaceholderTitle = /dasmarket/i.test(document.title || '');
      if (bareHost === 'blackhole.co.ke') {
        var ogSite = document.querySelector('meta[property="og:site_name"]');
        var appMeta = document.querySelector('meta[name="application-name"]');
        var appleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
        if (ogSite) ogSite.setAttribute('content', 'KINGSLEY COLLECTION');
        if (appMeta) appMeta.setAttribute('content', 'KINGSLEY COLLECTION');
        if (appleMeta) appleMeta.setAttribute('content', 'KINGSLEY COLLECTION');
        var iconLinkEarly = document.querySelector('link[rel="icon"]');
        if (iconLinkEarly) {
          iconLinkEarly.setAttribute('type', 'image/png');
          iconLinkEarly.setAttribute('href', '/kingsley-icon-192.png');
        }
        if (!window.__dasmarketSeoActive && hasPlatformPlaceholderTitle) {
          document.title = 'KINGSLEY COLLECTION | Online Shopping for Electronics, Fashion, Phones & Home';
        }
      }
      fetch(href, { cache: 'no-store' })
        .then(function (response) {
          return response.ok ? response.json() : null;
        })
        .then(function (manifest) {
          if (!manifest) return;
          var appName = manifest.name || manifest.short_name || 'Shop';
          var appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
          var applicationName = document.querySelector('meta[name="application-name"]');
          var ogSiteName = document.querySelector('meta[property="og:site_name"]');
          if (appleTitle) appleTitle.setAttribute('content', appName);
          if (applicationName) applicationName.setAttribute('content', appName);
          if (ogSiteName) ogSiteName.setAttribute('content', appName);
          var isKingsleyHost = host === 'blackhole.co.ke' || host === 'www.blackhole.co.ke' || /kingsley/i.test(appName);
          if (isKingsleyHost) {
            var iconEl = document.querySelector('link[rel="icon"]');
            var appleEl = document.querySelector('link[rel="apple-touch-icon"]');
            if (iconEl) {
              iconEl.setAttribute('type', 'image/png');
              iconEl.setAttribute('href', '/kingsley-icon-192.png');
            }
            if (appleEl) appleEl.setAttribute('href', '/kingsley-icon-512.png');
          }
          if (!window.__dasmarketSeoActive && /dasmarket/i.test(document.title || '')) {
            document.title = appName + ' | Online Shopping for Electronics, Fashion, Phones & Home';
          }
        })
        .catch(function () {});
    }

    if (isStore) {
      document.documentElement.classList.add('sf-boot');
      var tc = document.querySelector('meta[name="theme-color"]');
      if (tc) tc.setAttribute('content', '#fafafa');
    }

    var mountSkeleton = function () {
      if (!document.documentElement.classList.contains('sf-boot')) return;
      var root = document.getElementById('root');
      if (!root || root.children.length) return;
      var cards = '';
      for (var i = 0; i < 8; i++) {
        cards +=
          '<div class="sf-boot-card">' +
          '<div class="sf-sk" style="aspect-ratio:1/1;width:100%"></div>' +
          '<div class="sf-sk" style="height:11px;width:48%"></div>' +
          '<div class="sf-sk" style="height:15px;width:88%"></div>' +
          '<div class="sf-sk" style="height:18px;width:42%;margin-top:auto"></div>' +
          '<div class="sf-sk" style="height:36px;width:100%"></div>' +
          '</div>';
      }
      root.innerHTML =
        '<div class="sf-boot-shell" aria-busy="true" aria-label="Loading storefront">' +
        '<div class="sf-boot-head"><div class="sf-boot-head-in">' +
        '<div class="sf-boot-row"><div class="sf-sk" style="width:36px;height:36px"></div><div class="sf-sk" style="width:140px;height:20px"></div></div>' +
        '<div class="sf-sk" style="flex:1;max-width:460px;height:38px"></div>' +
        '<div class="sf-sk" style="width:74px;height:34px"></div>' +
        '</div></div>' +
        '<div class="sf-boot-body">' +
        '<div class="sf-boot-hero">' +
        '<div style="display:flex;flex-direction:column;gap:10px">' +
        '<div class="sf-sk" style="width:38%;height:12px"></div>' +
        '<div class="sf-sk" style="width:82%;height:24px"></div>' +
        '<div class="sf-sk" style="width:65%;height:14px"></div>' +
        '<div class="sf-sk" style="width:110px;height:34px;margin-top:6px"></div>' +
        '</div>' +
        '<div class="sf-sk" style="width:100%;aspect-ratio:4/3;max-height:175px"></div>' +
        '</div>' +
        '<div class="sf-boot-grid">' +
        cards +
        '</div>' +
        '</div></div>';
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountSkeleton, { once: true });
    } else {
      mountSkeleton();
    }
  } catch (e) {}
})();
