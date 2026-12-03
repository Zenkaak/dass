import { storefrontCategories } from './storefrontCatalog';
import { type LiveProduct } from './storefrontMedia';

type StorefrontSeoInput = {
  shopName?: string;
  shopDescription?: string;
  shopLogoUrl?: string;
  whatsappNumber?: string;
  contactPhone?: string;
  contactEmail?: string;
  faqs?: Array<{ question: string; answer: string }>;
  slug: string;
  buyerPage: string;
  filter: string;
  search: string;
  collectionTitle?: string;
  selectedProduct: LiveProduct | null;
  products: LiveProduct[];
  totalProducts: number;
  notFound: boolean;
  isHostScoped: boolean;
};

const KINGSLEY_VERIFICATION_TOKEN = 'tJ9HU4KI8-UKUX7Tctq9pPx8o5rII0TLNKb3gkFJ8QU';

const PRIVATE_BUYER_PAGES = new Set([
  'cart',
  'buyer-login',
  'buyer-signup',
  'account',
  'profile',
  'orders',
  'order-detail',
  'order-tracking',
  'inbox',
  'wishlist',
  'recently-viewed',
  'address-book',
  'vouchers',
  'reviews',
  'notifications',
  'my-reports',
  'report-shop',
  'followed-shops',
  'newsletter',
  'notification-settings',
  'public-profile',
  'account-management',
  'close-account',
  'assistant',
]);

function categorySlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function categoryRoute(value: string): string {
  const parent = storefrontCategories.find(
    (c) => c.name === value || c.subcategories.includes(value),
  );
  if (!parent) return '';
  if (value === parent.name) return categorySlug(parent.name);
  if (value.startsWith('All ')) {
    return `${categorySlug(parent.name)}/${parent.name === 'Gaming' ? 'all-games' : `all-${categorySlug(parent.name)}`}`;
  }
  return `${categorySlug(parent.name)}/${categorySlug(value)}`;
}

function productPathSegment(product: LiveProduct): string {
  const cat = String(product.category || '').trim();
  const pcat = String(product.parentCategory || '').trim();
  const parent = storefrontCategories.find(
    (c) =>
      c.name === cat ||
      c.subcategories.includes(cat) ||
      (pcat ? c.name === pcat || c.subcategories.includes(pcat) : false),
  );
  const first = parent
    ? categorySlug(parent.name)
    : pcat
      ? categorySlug(pcat)
      : cat && !/^\d/.test(cat)
        ? categorySlug(cat)
        : 'products';
  const subLabel = cat && (!parent || cat !== parent.name) ? cat : '';
  const second =
    subLabel && !/^\d/.test(subLabel) ? categorySlug(subLabel).replace(/-/g, '') : 'products';
  return `${first}/${second}/${encodeURIComponent(product.sku || product.id)}`;
}

function cleanPlainText(raw: string): string {
  return String(raw || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\r?\n+\s*(?:Key Features|Specifications)\s*\r?\n+/gi, ' ')
    .replace(/•\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateAtWord(text: string, maxLen: number): string {
  const clean = cleanPlainText(text);
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const idx = slice.lastIndexOf(' ');
  return (idx > Math.floor(maxLen * 0.55) ? slice.slice(0, idx) : slice).replace(/[.,;:\-–—]+$/, '');
}

function upsertMeta(selector: string, attrs: Record<string, string>, content: string) {
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function removeMeta(selector: string) {
  document.head.querySelector(selector)?.remove();
}

function upsertLink(rel: string, href: string, extraAttrs?: Record<string, string>) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
  if (extraAttrs) {
    for (const [k, v] of Object.entries(extraAttrs)) {
      el.setAttribute(k, v);
    }
  }
}

function resolveCanonicalOrigin(): { origin: string; displayHost: string } {
  const hostname = window.location.hostname.toLowerCase();
  if (hostname === 'blackhole.co.ke' || hostname === 'www.blackhole.co.ke') {
    return { origin: 'https://blackhole.co.ke', displayHost: 'blackhole.co.ke' };
  }
  return { origin: window.location.origin, displayHost: hostname };
}

function resolveHttpsLogo(origin: string, shopLogoUrl: string | undefined, isKingsley: boolean): string {
  const raw = String(shopLogoUrl || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${origin}${raw}`;
  if (isKingsley) return `${origin}/kingsley-logo.jpg`;
  return `${origin}/shop-logo.jpg`;
}

export function applyStorefrontSeo(input: StorefrontSeoInput): void {
  if (typeof document === 'undefined' || input.notFound) return;

  const brandName = String(input.shopName || '').trim() || 'KINGSLEY COLLECTION';
  const { origin, displayHost } = resolveCanonicalOrigin();
  const isBlackhole = displayHost === 'blackhole.co.ke';
  const isKingsley = input.slug === 'kingsley' || isBlackhole || /kingsley/i.test(brandName);
  const basePath = input.isHostScoped ? '' : input.slug ? `/${encodeURIComponent(input.slug)}` : '';
  const homeUrl = `${origin}${basePath || '/'}`;
  const logoUrl = resolveHttpsLogo(origin, input.shopLogoUrl, isKingsley);
  const faviconUrl = isKingsley ? `${origin}/kingsley-icon-192.png` : `${origin}/shop-logo.jpg?favicon=1`;
  const appleTouchUrl = isKingsley ? `${origin}/kingsley-icon-512.png` : logoUrl;

  if (isKingsley || isBlackhole) {
    upsertMeta(
      `meta[name="google-site-verification"][content="${KINGSLEY_VERIFICATION_TOKEN}"]`,
      { name: 'google-site-verification' },
      KINGSLEY_VERIFICATION_TOKEN,
    );
  }

  upsertMeta('meta[name="application-name"]', { name: 'application-name' }, brandName);
  upsertMeta('meta[name="apple-mobile-web-app-title"]', { name: 'apple-mobile-web-app-title' }, brandName);
  upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, brandName);
  upsertMeta('meta[property="og:locale"]', { property: 'og:locale' }, 'en_KE');
  upsertLink('icon', faviconUrl, { type: 'image/png', sizes: '192x192' });
  upsertLink('apple-touch-icon', appleTouchUrl);

  const isPrivateBuyerRoute =
    PRIVATE_BUYER_PAGES.has(input.buyerPage) ||
    input.buyerPage.startsWith('checkout/') ||
    input.buyerPage.startsWith('orders/') ||
    input.buyerPage.startsWith('my-reports/') ||
    input.buyerPage.startsWith('address-book/');

  const isSearchPage = Boolean(input.search.trim()) && input.buyerPage === 'store';

  const defaultShopDesc = isKingsley
    ? `Shop online at ${brandName} (${displayHost}) ✓ Phones, Electronics, Laptops, Fashion, Beauty & Home Essentials in Kenya ✓ Great prices & fast delivery.`
    : truncateAtWord(
        input.shopDescription ||
          `Shop online at ${brandName} on ${displayHost}. Discover quality products at great prices with fast delivery across Kenya.`,
        158,
      );

  let pageTitle = `${brandName} | Online Shopping for Electronics, Fashion, Phones & Home`;
  let pageDescription = defaultShopDesc;
  let pageKeywords = isKingsley
    ? 'KINGSLEY COLLECTION, blackhole.co.ke, online shopping Kenya, electronics Kenya, smartphones Nairobi, laptops Kenya, fashion Kenya, home appliances, beauty Kenya'
    : `${brandName}, ${displayHost}, online shopping Kenya`;
  let canonicalUrl = homeUrl;
  let robotsContent = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  let ogType = 'website';
  let ogImage = logoUrl;
  const graph: Array<Record<string, any>> = [
    {
      '@type': 'Organization',
      '@id': `${homeUrl}#organization`,
      name: brandName,
      alternateName: isKingsley ? ['Kingsley Collection', displayHost] : [displayHost],
      url: homeUrl,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl,
      },
      ...(input.contactPhone || input.whatsappNumber
        ? {
            contactPoint: {
              '@type': 'ContactPoint',
              telephone: input.contactPhone || input.whatsappNumber,
              contactType: 'customer service',
              areaServed: 'KE',
            },
          }
        : {}),
    },
    {
      '@type': 'WebSite',
      '@id': `${homeUrl}#website`,
      url: homeUrl,
      name: brandName,
      alternateName: isKingsley ? ['Kingsley Collection', displayHost] : [displayHost],
      publisher: { '@id': `${homeUrl}#organization` },
      inLanguage: 'en-KE',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${homeUrl}${homeUrl.endsWith('/') ? '' : '/'}?search={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];

  if (input.buyerPage === 'product-detail' && input.selectedProduct) {
    const product = input.selectedProduct;
    const shortTitle = truncateAtWord(product.name, 62);
    const price = Number(product.price || 0);
    const currency = product.currency || 'KES';
    const route = productPathSegment(product);
    canonicalUrl = `${origin}${basePath}/${route}`;
    pageTitle = `${shortTitle} - Best Price Online in Kenya | ${brandName}`;

    const firstSentence = cleanPlainText(product.description || '').split(/(?<=[.!?])\s+/)[0] || '';
    const pricePart = price > 0 ? `KES ${price.toLocaleString('en-KE')}` : 'great price';
    pageDescription = truncateAtWord(
      firstSentence && firstSentence.length >= 45
        ? `Buy ${shortTitle} at ${pricePart} on ${brandName} (${displayHost}). ${firstSentence}`
        : `Buy ${shortTitle} online for ${pricePart} at ${brandName} (${displayHost}). Fast delivery across Kenya & secure checkout.`,
      158,
    );

    const productImages = (product.images?.length ? product.images : [product.imageUrl || ''])
      .map((u) => String(u || '').trim())
      .filter((u) => /^https?:\/\//i.test(u));
    ogImage = productImages[0] || logoUrl;
    ogType = 'product';

    upsertMeta('meta[property="product:price:amount"]', { property: 'product:price:amount' }, String(price));
    upsertMeta('meta[property="product:price:currency"]', { property: 'product:price:currency' }, currency);

    const breadcrumbItems: Array<Record<string, any>> = [
      { '@type': 'ListItem', position: 1, name: brandName, item: homeUrl },
    ];
    if (product.category) {
      const catPath = categoryRoute(product.category);
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: product.category,
        item: catPath ? `${origin}${basePath}/${catPath}` : homeUrl,
      });
    }
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: product.name,
      item: canonicalUrl,
    });

    const ratingValue = Number(
      (product.ratingCount ?? 0) > 0
        ? product.ratingAverage
        : (product as any).catalogRating || 0,
    );
    const reviewCount = Number(
      (product.ratingCount ?? 0) > 0
        ? product.ratingCount
        : (product as any).catalogRatingCount || 0,
    );

    const productBrand = String(product.brand || '').trim();
    pageKeywords = String(product.seoKeywords || '').trim() || `${shortTitle}, ${product.category || 'Products'}, ${brandName}, buy online Kenya, ${displayHost}`;

    graph.push(
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
      {
        '@type': 'Product',
        '@id': `${canonicalUrl}#product`,
        name: product.name,
        url: canonicalUrl,
        sku: product.sku || product.id,
        category: product.category || 'Shop products',
        keywords: pageKeywords,
        brand: {
          '@type': 'Brand',
          name: productBrand && !/^generic$/i.test(productBrand) ? productBrand : brandName,
        },
        description: truncateAtWord(cleanPlainText(product.description || product.name), 360),
        image: productImages.length ? productImages : [logoUrl],
        offers: {
          '@type': 'Offer',
          url: canonicalUrl,
          priceCurrency: currency,
          price: price.toFixed(2),
          availability:
            product.stockQuantity === 0
              ? 'https://schema.org/OutOfStock'
              : 'https://schema.org/InStock',
          itemCondition:
            String(product.condition || '').toLowerCase() === 'refurbished'
              ? 'https://schema.org/RefurbishedCondition'
              : String(product.condition || '').toLowerCase() === 'used'
                ? 'https://schema.org/UsedCondition'
                : 'https://schema.org/NewCondition',
          seller: {
            '@type': 'Organization',
            name: brandName,
            url: homeUrl,
          },
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'KE' },
          },
          hasMerchantReturnPolicy: {
            '@type': 'MerchantReturnPolicy',
            applicableCountry: 'KE',
            returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
            merchantReturnDays: 7,
          },
        },
        ...(ratingValue > 0 && reviewCount > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: ratingValue.toFixed(1),
                reviewCount,
                bestRating: '5',
                worstRating: '1',
              },
            }
          : {}),
      },
    );
  } else {
    removeMeta('meta[property="product:price:amount"]');
    removeMeta('meta[property="product:price:currency"]');

    if (isPrivateBuyerRoute) {
      const labelMap: Record<string, string> = {
        cart: 'Shopping Cart',
        'buyer-login': 'Sign In',
        'buyer-signup': 'Create Account',
        account: 'My Account',
        orders: 'My Orders',
        wishlist: 'Saved Items',
        inbox: 'Inbox',
      };
      const label = labelMap[input.buyerPage] || (input.buyerPage.startsWith('checkout/') ? 'Checkout' : 'Account');
      pageTitle = `${label} | ${brandName}`;
      pageDescription = `${label} on ${brandName} (${displayHost}).`;
      canonicalUrl = `${origin}${window.location.pathname}`;
      robotsContent = 'noindex, follow';
    } else if (isSearchPage) {
      pageTitle = `Search "${truncateAtWord(input.search, 38)}" | ${brandName}`;
      pageDescription = `Browse search results for "${truncateAtWord(input.search, 50)}" at ${brandName} on ${displayHost}.`;
      canonicalUrl = homeUrl;
      robotsContent = 'noindex, follow';
    } else if (input.buyerPage.startsWith('collection/')) {
      const colName = input.collectionTitle || 'Featured Products';
      pageTitle = `${colName} - Best Price Online in Kenya | ${brandName}`;
      pageDescription = `Shop ${colName} online at ${brandName} (${displayHost}). Compare deals across electronics, fashion, phones & home essentials in Kenya.`;
      canonicalUrl = `${origin}${basePath}/${input.buyerPage}`;
    } else if (input.filter && input.filter !== 'All products') {
      const route = categoryRoute(input.filter);
      canonicalUrl = route ? `${origin}${basePath}/${route}` : homeUrl;
      pageTitle = `${input.filter} - Best Price Online in Kenya | ${brandName}`;
      const matchedParent = storefrontCategories.find((c) => c.name === input.filter);
      const subList = matchedParent
        ? matchedParent.subcategories.filter((s) => !s.startsWith('All ')).slice(0, 4).join(', ')
        : '';
      pageDescription = truncateAtWord(
        subList
          ? `Shop ${input.filter} including ${subList} at ${brandName} (${displayHost}). Great prices & fast delivery across Kenya.`
          : `Shop ${input.filter} online at ${brandName} (${displayHost}). Compare prices, specs & fast Kenya delivery across ${input.totalProducts > 0 ? `${input.totalProducts.toLocaleString('en-KE')}+` : 'quality'} products.`,
        158,
      );
      pageKeywords = `${input.filter}, ${input.filter} Kenya, buy ${input.filter} online, ${brandName}, ${displayHost}`;

      const listItems = input.products.slice(0, 12).map((p, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: p.name,
        url: `${origin}${basePath}/${productPathSegment(p)}`,
      }));
      graph.push(
        {
          '@type': 'CollectionPage',
          '@id': `${canonicalUrl}#collection`,
          url: canonicalUrl,
          name: pageTitle,
          description: pageDescription,
          isPartOf: { '@id': `${homeUrl}#website` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: brandName, item: homeUrl },
            { '@type': 'ListItem', position: 2, name: input.filter, item: canonicalUrl },
          ],
        },
        ...(listItems.length ? [{ '@type': 'ItemList', itemListElement: listItems }] : []),
      );
    } else {
      const topFeatured = input.products.slice(0, 10).map((p, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: p.name,
        url: `${origin}${basePath}/${productPathSegment(p)}`,
      }));
      graph.push({
        '@type': 'WebPage',
        '@id': `${homeUrl}#webpage`,
        url: homeUrl,
        name: pageTitle,
        description: pageDescription,
        keywords: pageKeywords,
        isPartOf: { '@id': `${homeUrl}#website` },
        inLanguage: 'en-KE',
      });
      if (topFeatured.length) {
        graph.push({ '@type': 'ItemList', itemListElement: topFeatured });
      }
      if (Array.isArray(input.faqs) && input.faqs.length > 0) {
        graph.push({
          '@type': 'FAQPage',
          mainEntity: input.faqs.slice(0, 8).map((f) => ({
            '@type': 'Question',
            name: f.question,
            acceptedAnswer: { '@type': 'Answer', text: f.answer },
          })),
        });
      }
    }
  }

  document.title = pageTitle;
  upsertMeta('meta[name="description"]', { name: 'description' }, pageDescription);
  upsertMeta('meta[name="keywords"]', { name: 'keywords' }, pageKeywords);
  upsertMeta('meta[name="robots"]', { name: 'robots' }, robotsContent);
  upsertLink('canonical', canonicalUrl);

  upsertMeta('meta[property="og:type"]', { property: 'og:type' }, ogType);
  upsertMeta('meta[property="og:title"]', { property: 'og:title' }, pageTitle);
  upsertMeta('meta[property="og:description"]', { property: 'og:description' }, pageDescription);
  upsertMeta('meta[property="og:url"]', { property: 'og:url' }, canonicalUrl);
  upsertMeta('meta[property="og:image"]', { property: 'og:image' }, ogImage);
  upsertMeta('meta[property="og:image:alt"]', { property: 'og:image:alt' }, pageTitle);

  upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card' }, 'summary_large_image');
  upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, pageTitle);
  upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, pageDescription);
  upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, ogImage);

  let ldScript = document.head.querySelector('script[data-storefront-ld="1"]') as HTMLScriptElement | null;
  if (!ldScript) {
    // Replace existing platform JSON-LD script in head so crawlers don't see stale DASMARKET WebSite schema on storefront hosts
    ldScript = document.head.querySelector('script[type="application/ld+json"]') as HTMLScriptElement | null;
    if (!ldScript) {
      ldScript = document.createElement('script');
      ldScript.type = 'application/ld+json';
      document.head.appendChild(ldScript);
    }
    ldScript.setAttribute('data-storefront-ld', '1');
  }
  ldScript.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  });
}
