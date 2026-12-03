import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { getDb, hasDatabaseConfig } from './db.js';
import { storefrontCategories } from '../src/storefrontCatalog.js';

const KINGSLEY_VERIFICATION_TOKEN = 'tJ9HU4KI8-UKUX7Tctq9pPx8o5rII0TLNKb3gkFJ8QU';
const SITEMAP_PAGE_SIZE = 2000;

const NON_STORE_FIRST_SEGMENTS = new Set([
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
  'contact',
  'terms',
  'privacy',
]);

export function getRequestHost(req: any): string {
  return String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
    .split(',')[0]
    .trim()
    .split(':')[0]
    .toLowerCase();
}

export function isPlatformHostname(host: string): boolean {
  return (
    host === 'dasmarket.co.ke' ||
    host === 'www.dasmarket.co.ke' ||
    host === 'app.dasmarket.co.ke' ||
    host === 'mambu.dasmarket.co.ke' ||
    host.endsWith('.vercel.app') ||
    host.endsWith('.run.app') ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.aistudio.google.com') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

export function getTenantSubdomain(host: string): string {
  if (host.endsWith('.dasmarket.co.ke') && !['www', 'app', 'mambu'].includes(host.split('.')[0])) {
    return host.split('.')[0];
  }
  return '';
}

export function isCustomShopHostname(host: string): boolean {
  return Boolean(host && !isPlatformHostname(host) && !getTenantSubdomain(host));
}

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function categorySlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function looseCategorySlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/'/g, '')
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

function productPathSegment(product: {
  id: string;
  sku?: string | null;
  category?: string | null;
  parentCategory?: string | null;
}): string {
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
  const second = subLabel && !/^\d/.test(subLabel) ? categorySlug(subLabel).replace(/-/g, '') : 'products';
  return `${first}/${second}/${encodeURIComponent(String(product.sku || product.id))}`;
}

function optimizeSeoImageUrl(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (/^https?:\/\/[^/]*\.jumia\.is\/unsafe\//i.test(raw)) {
    return raw.replace(
      /\/unsafe\/(?:trim\/)?(?:fit-in\/\d+x\d+\/)?(?:filters:[^/]+\/)?/i,
      '/unsafe/trim/fit-in/900x900/',
    );
  }
  return raw;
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

function canonicalOriginForHost(host: string): { origin: string; displayHost: string } {
  const bare = host.replace(/^www\./, '');
  if (bare === 'blackhole.co.ke') {
    return { origin: 'https://blackhole.co.ke', displayHost: 'blackhole.co.ke' };
  }
  if (!host || isPlatformHostname(host)) {
    return { origin: 'https://dasmarket.co.ke', displayHost: 'dasmarket.co.ke' };
  }
  return { origin: `https://${host}`, displayHost: host };
}

export type ResolvedTenantSeo = {
  id: string;
  slug: string;
  name: string;
  description: string;
  logoUrl: string;
  themeColor: string;
  contactPhone: string;
  contactEmail: string;
  customHost: string;
  isCustom: boolean;
  isKingsley: boolean;
};

export async function resolveTenantSeoContext(
  host: string,
  explicitSlug = '',
): Promise<ResolvedTenantSeo | null> {
  const bareHost = host.replace(/^www\./, '');
  const isCustom = isCustomShopHostname(host);
  if (!hasDatabaseConfig()) {
    if (bareHost === 'blackhole.co.ke' || explicitSlug.toLowerCase().trim() === 'kingsley') {
      return {
        id: '9a64d0d4-f4da-4ab2-9260-eeeb0ab01371',
        slug: 'kingsley',
        name: 'KINGSLEY COLLECTION',
        description: '',
        logoUrl: '',
        themeColor: '#ea580c',
        contactPhone: '',
        contactEmail: '',
        customHost: bareHost === 'blackhole.co.ke' ? 'blackhole.co.ke' : '',
        isCustom: bareHost === 'blackhole.co.ke',
        isKingsley: true,
      };
    }
    return null;
  }
  const sql = getDb();
  const tenantSub = getTenantSubdomain(host);

  let rows: any[] = [];
  if (isCustom) {
    rows = await sql`
      SELECT t.id, t.slug, t.name, s.description, s.logo_url, s.theme, s.storefront_theme,
             COALESCE(NULLIF(s.contact_phone,''), s.whatsapp_number, '') AS contact_phone,
             COALESCE(s.contact_email, '') AS contact_email
      FROM public.domains d
      JOIN public.tenants t ON t.id = d.tenant_id
      LEFT JOIN public.sites s ON s.tenant_id = t.id
      WHERE lower(d.hostname) IN (${host}, ${bareHost})
        AND (d.verified_at IS NOT NULL OR d.verification_data->>'storefrontVerified' = 'true')
        AND t.status IN ('trial', 'active')
      ORDER BY (lower(d.hostname) = ${host}) DESC
      LIMIT 1
    `;
  } else {
    const lookup = (explicitSlug || tenantSub).toLowerCase().trim();
    if (lookup && /^[a-z0-9-]+$/.test(lookup)) {
      rows = await sql`
        SELECT t.id, t.slug, t.name, s.description, s.logo_url, s.theme, s.storefront_theme,
               COALESCE(NULLIF(s.contact_phone,''), s.whatsapp_number, '') AS contact_phone,
               COALESCE(s.contact_email, '') AS contact_email
        FROM public.tenants t
        LEFT JOIN public.sites s ON s.tenant_id = t.id
        WHERE lower(t.slug) = ${lookup}
          AND t.status IN ('trial', 'active')
        LIMIT 1
      `;
    }
  }

  const r = rows[0];
  if (!r) {
    if (bareHost === 'blackhole.co.ke') {
      return {
        id: '9a64d0d4-f4da-4ab2-9260-eeeb0ab01371',
        slug: 'kingsley',
        name: 'KINGSLEY COLLECTION',
        description: '',
        logoUrl: '',
        themeColor: '#ea580c',
        contactPhone: '',
        contactEmail: '',
        customHost: 'blackhole.co.ke',
        isCustom: true,
        isKingsley: true,
      };
    }
    return null;
  }
  const slug = String(r.slug || '').trim().toLowerCase();
  const name = String(r.name || '').trim() || 'Online Shop';
  const isKingsley = slug === 'kingsley' || bareHost === 'blackhole.co.ke';
  const rawTheme = String(r.storefront_theme || r.theme || '');
  const themeColor = /^#[0-9a-f]{6}$/i.test(rawTheme) ? rawTheme : '#ea580c';

  return {
    id: String(r.id),
    slug,
    name,
    description: String(r.description || '').trim(),
    logoUrl: String(r.logo_url || '').trim(),
    themeColor,
    contactPhone: String(r.contact_phone || '').trim(),
    contactEmail: String(r.contact_email || '').trim(),
    customHost: isCustom ? bareHost : '',
    isCustom,
    isKingsley,
  };
}

export async function handleSeoRobots(req: any, res: any): Promise<void> {
  const host = getRequestHost(req);
  const { origin } = canonicalOriginForHost(host);
  const storeContext =
    isCustomShopHostname(host) || Boolean(getTenantSubdomain(host))
      ? await resolveTenantSeoContext(host).catch(() => null)
      : null;

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
  res.setHeader('Vary', 'Host');

  if (storeContext) {
    res.status(200).send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /cart',
        'Disallow: /checkout/',
        'Disallow: /buyer-login',
        'Disallow: /buyer-signup',
        'Disallow: /account',
        'Disallow: /orders',
        'Disallow: /inbox',
        'Disallow: /wishlist',
        'Disallow: /address-book',
        'Disallow: /my-reports',
        'Disallow: /create-online-store',
        'Disallow: /ecommerce-platform',
        'Disallow: /sell-online-with-mpesa',
        'Disallow: /custom-domain-online-store',
        'Disallow: /online-store-management',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n'),
    );
    return;
  }

  res.status(200).send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /dashboard',
      'Disallow: /platform-admin',
      'Disallow: /login',
      'Disallow: /signup',
      'Disallow: /reset-password',
      '',
      'Sitemap: https://dasmarket.co.ke/sitemap.xml',
      '',
    ].join('\n'),
  );
}

export async function handleSeoSitemap(
  req: any,
  res: any,
  mode: 'index' | 'categories' | 'products',
): Promise<void> {
  const host = getRequestHost(req);
  const explicitSlug = String(req?.query?.slug || '').toLowerCase().trim();
  const { origin } = canonicalOriginForHost(host);
  const storeContext =
    isCustomShopHostname(host) || Boolean(getTenantSubdomain(host)) || Boolean(explicitSlug)
      ? await resolveTenantSeoContext(host, explicitSlug).catch(() => null)
      : null;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800, stale-while-revalidate=3600');
  res.setHeader('Vary', 'Host');

  if (!storeContext) {
    const platformUrls = [
      { loc: 'https://dasmarket.co.ke/', changefreq: 'weekly', priority: '1.0' },
      { loc: 'https://dasmarket.co.ke/create-online-store', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://dasmarket.co.ke/ecommerce-platform', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://dasmarket.co.ke/sell-online-with-mpesa', changefreq: 'monthly', priority: '0.9' },
      { loc: 'https://dasmarket.co.ke/custom-domain-online-store', changefreq: 'monthly', priority: '0.8' },
      { loc: 'https://dasmarket.co.ke/online-store-management', changefreq: 'monthly', priority: '0.8' },
      { loc: 'https://dasmarket.co.ke/contact/', changefreq: 'yearly', priority: '0.5' },
      { loc: 'https://dasmarket.co.ke/terms/', changefreq: 'yearly', priority: '0.4' },
      { loc: 'https://dasmarket.co.ke/privacy/', changefreq: 'yearly', priority: '0.4' },
    ];
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      platformUrls
        .map(
          (u) =>
            `  <url><loc>${u.loc}</loc><lastmod>2026-12-02</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`,
        )
        .join('\n') +
      '\n</urlset>\n';
    res.status(200).send(xml);
    return;
  }

  const basePrefix = storeContext.isCustom || Boolean(getTenantSubdomain(host))
    ? origin
    : `${origin}/${encodeURIComponent(storeContext.slug)}`;
  const sql = getDb();

  if (mode === 'index') {
    const countRows = await sql`
      SELECT COUNT(*)::int AS total
      FROM public.products
      WHERE tenant_id = ${storeContext.id} AND is_active = true
    `;
    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / SITEMAP_PAGE_SIZE));
    const slugQuery = storeContext.isCustom || Boolean(getTenantSubdomain(host))
      ? ''
      : `&slug=${encodeURIComponent(storeContext.slug)}`;
    const today = new Date().toISOString().slice(0, 10);

    const sitemaps = [
      `  <sitemap><loc>${escapeXml(`${origin}/sitemap-categories.xml${slugQuery ? `?${slugQuery.slice(1)}` : ''}`)}</loc><lastmod>${today}</lastmod></sitemap>`,
    ];
    for (let page = 1; page <= totalPages; page++) {
      sitemaps.push(
        `  <sitemap><loc>${escapeXml(`${origin}/sitemap-products.xml?page=${page}${slugQuery}`)}</loc><lastmod>${today}</lastmod></sitemap>`,
      );
    }

    res.status(200).send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemaps.join('\n')}\n</sitemapindex>\n`,
    );
    return;
  }

  if (mode === 'categories') {
    const today = new Date().toISOString().slice(0, 10);
    const urls: string[] = [
      `  <url><loc>${escapeXml(basePrefix + (basePrefix === origin ? '/' : ''))}</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    ];
    for (const cat of storefrontCategories) {
      const parentRoute = categoryRoute(cat.name);
      if (parentRoute) {
        urls.push(
          `  <url><loc>${escapeXml(`${basePrefix}/${parentRoute}`)}</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>0.85</priority></url>`,
        );
      }
      for (const sub of cat.subcategories) {
        if (sub.startsWith('All ')) continue;
        const subRoute = categoryRoute(sub);
        if (subRoute) {
          urls.push(
            `  <url><loc>${escapeXml(`${basePrefix}/${subRoute}`)}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.75</priority></url>`,
          );
        }
      }
    }
    res.status(200).send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
    );
    return;
  }

  const pageNum = Math.max(1, Math.min(200, Math.floor(Number(req?.query?.page) || 1)));
  const offset = (pageNum - 1) * SITEMAP_PAGE_SIZE;
  const rows = await sql`
    SELECT id, name, sku,
           COALESCE(NULLIF(metadata->>'category',''), 'Shop products') AS category,
           COALESCE(NULLIF(metadata->>'parent_category',''), '') AS parent_category,
           CASE
             WHEN jsonb_typeof(images) = 'array' AND jsonb_array_length(images) > 0
             THEN COALESCE(images->>0, images->0->>'url', images->0->>'src', '')
             ELSE ''
           END AS image_url,
           updated_at
    FROM public.products
    WHERE tenant_id = ${storeContext.id} AND is_active = true
    ORDER BY created_at DESC, id DESC
    LIMIT ${SITEMAP_PAGE_SIZE} OFFSET ${offset}
  `;

  const urls = rows.map((row: any) => {
    const loc = `${basePrefix}/${productPathSegment({ id: row.id, sku: row.sku, category: row.category, parentCategory: row.parent_category })}`;
    const lastmod = row.updated_at ? new Date(row.updated_at).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const img = optimizeSeoImageUrl(String(row.image_url || ''));
    const imgTag = /^https?:\/\//i.test(img)
      ? `<image:image><image:loc>${escapeXml(img)}</image:loc><image:title>${escapeXml(String(row.name || '').slice(0, 140))}</image:title></image:image>`
      : '';
    return `  <url><loc>${escapeXml(loc)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority>${imgTag}</url>`;
  });

  res.status(200).send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`,
  );
}

export async function handleSeoShopLogo(req: any, res: any): Promise<void> {
  const host = getRequestHost(req);
  const explicitSlug = String(req?.query?.slug || '').toLowerCase().trim();
  const isFaviconReq = String(req?.query?.favicon || '') === '1' || String(req?.url || '').includes('favicon.ico');
  const ctx = await resolveTenantSeoContext(host, explicitSlug || (host.replace(/^www\./, '') === 'blackhole.co.ke' ? 'kingsley' : '')).catch(() => null);
  const dataUrl = ctx?.logoUrl || '';
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);

  const sendFile = async (filePath: string, contentType: string) => {
    const buf = await fs.readFile(filePath);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    if (String(req?.method || 'GET').toUpperCase() === 'HEAD') {
      res.setHeader('Content-Length', String(buf.length));
      res.status(200).end();
      return;
    }
    res.status(200).send(buf);
  };

  if (ctx?.isKingsley || dataUrl === '/kingsley-logo.jpg' || host.replace(/^www\./, '') === 'blackhole.co.ke') {
    const candidates = isFaviconReq
      ? [
          path.resolve(process.cwd(), 'public/kingsley-icon-192.png'),
          path.resolve(process.cwd(), 'dist/kingsley-icon-192.png'),
          path.resolve(process.cwd(), 'public/kingsley-logo.jpg'),
          path.resolve(process.cwd(), 'dist/kingsley-logo.jpg'),
        ]
      : [
          path.resolve(process.cwd(), 'public/kingsley-logo.jpg'),
          path.resolve(process.cwd(), 'dist/kingsley-logo.jpg'),
        ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        await sendFile(candidate, candidate.endsWith('.png') ? 'image/png' : 'image/jpeg');
        return;
      }
    }
  }

  if (match) {
    const contentType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buf = Buffer.from(match[2], 'base64');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    if (String(req?.method || 'GET').toUpperCase() === 'HEAD') {
      res.setHeader('Content-Length', String(buf.length));
      res.status(200).end();
      return;
    }
    res.status(200).send(buf);
    return;
  }

  if (/^https?:\/\//i.test(dataUrl)) {
    res.redirect(302, dataUrl);
    return;
  }

  for (const candidate of [
    path.resolve(process.cwd(), isFaviconReq ? 'public/pwa-192x192.png' : 'public/apple-touch-icon.png'),
    path.resolve(process.cwd(), isFaviconReq ? 'dist/pwa-192x192.png' : 'dist/apple-touch-icon.png'),
    path.resolve(process.cwd(), 'public/apple-touch-icon.png'),
    path.resolve(process.cwd(), 'dist/apple-touch-icon.png'),
  ]) {
    if (existsSync(candidate)) {
      await sendFile(candidate, 'image/png');
      return;
    }
  }
  res.status(404).end();
}

export async function applyServerSeoToHtml(rawHtml: string, req: any): Promise<string> {
  const host = getRequestHost(req);
  const urlPath = String(req?.query?.path || req?.originalUrl || req?.url || '/').split('?')[0];
  const cleanPath = '/' + urlPath.replace(/^\/+|\/+$/g, '');
  const segments = cleanPath.replace(/^\/+/, '').split('/').filter(Boolean);
  const firstSegment = (segments[0] || '').toLowerCase();
  const tenantSub = getTenantSubdomain(host);
  const isCustom = isCustomShopHostname(host);
  const isSellerRoute = host.startsWith('adm.') || firstSegment === 'dashboard';
  const isPlatformAdminRoute =
    host === 'mambu.dasmarket.co.ke' || firstSegment === 'platform-admin';

  const isStorefront =
    !isSellerRoute &&
    !isPlatformAdminRoute &&
    (Boolean(tenantSub) || isCustom || (Boolean(firstSegment) && !NON_STORE_FIRST_SEGMENTS.has(firstSegment)));

  if (!isStorefront) return rawHtml;

  const explicitSlug = !isCustom && !tenantSub ? firstSegment : '';
  const ctx = await resolveTenantSeoContext(host, explicitSlug).catch(() => null);
  if (!ctx) return rawHtml;

  const routeSegments = isCustom || Boolean(tenantSub) ? segments : segments.slice(1);
  const { origin, displayHost } = canonicalOriginForHost(host);
  const basePath = isCustom || Boolean(tenantSub) ? '' : `/${encodeURIComponent(ctx.slug)}`;
  const homeUrl = `${origin}${basePath || '/'}`;
  const logoUrl = /^https?:\/\//i.test(ctx.logoUrl)
    ? ctx.logoUrl
    : ctx.isKingsley
      ? `${origin}/kingsley-logo.jpg`
      : `${origin}/shop-logo.jpg${isCustom || Boolean(tenantSub) ? '' : `?slug=${encodeURIComponent(ctx.slug)}`}`;
  const faviconUrl = ctx.isKingsley
    ? `${origin}/kingsley-icon-192.png`
    : `${origin}/shop-logo.jpg?favicon=1${isCustom || Boolean(tenantSub) ? '' : `&slug=${encodeURIComponent(ctx.slug)}`}`;
  const appleTouchIconUrl = ctx.isKingsley ? `${origin}/kingsley-icon-512.png` : logoUrl;

  let pageTitle = `${ctx.name} | Online Shopping for Electronics, Fashion, Phones & Home`;
  let pageDescription = ctx.isKingsley
    ? `Shop online at ${ctx.name} (${displayHost}) ✓ Phones, Electronics, Laptops, Fashion, Beauty & Home Essentials in Kenya ✓ Great prices & fast delivery.`
    : truncateAtWord(
        ctx.description ||
          `Shop online at ${ctx.name} on ${displayHost}. Discover quality products at great prices with fast delivery across Kenya.`,
        158,
      );
  let pageKeywords = ctx.isKingsley
    ? 'KINGSLEY COLLECTION, blackhole.co.ke, online shopping Kenya, electronics Kenya, smartphones Nairobi, laptops Kenya, fashion Kenya, home appliances, beauty Kenya'
    : `${ctx.name}, ${displayHost}, online shopping Kenya`;
  let canonicalUrl = homeUrl;
  let ogType = 'website';
  let ogImage = logoUrl;
  let robotsContent = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  const categoryNavHtml = storefrontCategories
    .slice(0, 12)
    .map((c) => `<li><a href="${escapeHtmlAttr(`${basePath}/${categorySlug(c.name)}`)}">${escapeHtmlAttr(c.name)}</a></li>`)
    .join('');
  let fallbackBodyHtml = `<main id="seo-fallback"><header><strong>${escapeHtmlAttr(ctx.name)}</strong><nav aria-label="Categories"><ul>${categoryNavHtml}</ul></nav></header><section><h1>${escapeHtmlAttr(ctx.name)} — Online Shopping in Kenya</h1><p>${escapeHtmlAttr(pageDescription)}</p></section></main>`;

  const graph: Array<Record<string, any>> = [
    {
      '@type': 'Organization',
      '@id': `${homeUrl}#organization`,
      name: ctx.name,
      alternateName: ctx.isKingsley ? ['Kingsley Collection', 'Kingsley Store Kenya', displayHost] : [displayHost],
      url: homeUrl,
      logo: { '@type': 'ImageObject', url: logoUrl },
      ...(ctx.contactPhone || ctx.contactEmail
        ? {
            contactPoint: {
              '@type': 'ContactPoint',
              ...(ctx.contactPhone ? { telephone: ctx.contactPhone } : {}),
              ...(ctx.contactEmail ? { email: ctx.contactEmail } : {}),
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
      name: ctx.name,
      alternateName: ctx.isKingsley ? ['Kingsley Collection', displayHost] : [displayHost],
      publisher: { '@id': `${homeUrl}#organization` },
      inLanguage: 'en-KE',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${homeUrl}${homeUrl.endsWith('/') ? '' : '/'}?search={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  ];

  const querySearch = String(req?.query?.search || '').trim();
  const queryCategory = String(req?.query?.category || '').trim();
  const queryProduct = String(req?.query?.product || '').trim();

  // Deep-linked product page (/cat/subcat/sku) or ?product=sku
  if ((routeSegments.length >= 3 || Boolean(queryProduct)) && hasDatabaseConfig()) {
    const productKey = decodeURIComponent(queryProduct || routeSegments[routeSegments.length - 1]);
    try {
      const sql = getDb();
      const prodRows = await sql`
        SELECT p.id, p.name, p.description, p.price_minor, p.currency, p.stock_quantity, p.sku,
               p.images, COALESCE(NULLIF(p.metadata->>'category',''), 'Shop products') AS category,
               COALESCE(NULLIF(p.metadata->>'parent_category',''), '') AS parent_category,
               COALESCE(p.metadata->>'brand', p.metadata->'specifications'->>'brand', '') AS brand,
               COALESCE(p.metadata->>'seo_keywords', '') AS seo_keywords,
               COALESCE(NULLIF(p.metadata->'specifications'->>'rating','')::numeric, NULLIF(p.metadata->>'rating','')::numeric, NULLIF(p.metadata->>'market_rating','')::numeric, 0) AS catalog_rating,
               COALESCE(NULLIF(p.metadata->'specifications'->>'review_count','')::int, NULLIF(p.metadata->>'review_count','')::int, 0) AS catalog_review_count,
               p.metadata->>'condition' AS condition
        FROM public.products p
        WHERE p.tenant_id = ${ctx.id}
          AND p.is_active = true
          AND (p.sku = ${productKey} OR p.id::text = ${productKey})
        LIMIT 1
      `;
      const prod = prodRows[0];
      if (prod) {
        const reviews = await sql`
          SELECT customer_name, rating, review_body, created_at
          FROM public.product_reviews
          WHERE tenant_id = ${ctx.id} AND product_id = ${prod.id} AND status = 'published'
          ORDER BY created_at DESC
          LIMIT 8
        `;
        const shortName = truncateAtWord(String(prod.name || ''), 62);
        const price = Number(prod.price_minor || 0) / 100;
        const currency = String(prod.currency || 'KES');
        const route = productPathSegment({ id: prod.id, sku: prod.sku, category: prod.category, parentCategory: prod.parent_category });
        canonicalUrl = `${origin}${basePath}/${route}`;
        pageTitle = `${shortName} - Best Price Online in Kenya | ${ctx.name}`;
        const firstSentence = cleanPlainText(String(prod.description || '')).split(/(?<=[.!?])\s+/)[0] || '';
        const priceStr = price > 0 ? `KES ${price.toLocaleString('en-KE')}` : 'best price';
        pageDescription = truncateAtWord(
          firstSentence.length >= 45
            ? `Buy ${shortName} at ${priceStr} on ${ctx.name} (${displayHost}). ${firstSentence}`
            : `Buy ${shortName} online for ${priceStr} at ${ctx.name} (${displayHost}). Fast delivery across Kenya.`,
          158,
        );
        if (String(prod.seo_keywords || '').trim()) {
          pageKeywords = String(prod.seo_keywords).trim();
        } else {
          pageKeywords = `${shortName}, ${prod.category}, ${ctx.name}, buy online Kenya, ${displayHost}`;
        }
        const imgs = (Array.isArray(prod.images) ? prod.images : [])
          .map((i: any) => optimizeSeoImageUrl(typeof i === 'string' ? i : String(i?.url || i?.src || '')))
          .filter((u: string) => /^https?:\/\//i.test(u));
        ogImage = imgs[0] || logoUrl;
        ogType = 'product';
        const brandName = String(prod.brand || '').trim();
        const publishedCount = reviews.length;
        const publishedAvg = publishedCount > 0
          ? reviews.reduce((acc: number, r: any) => acc + Number(r.rating || 0), 0) / publishedCount
          : 0;
        const aggRating = publishedCount > 0 ? publishedAvg : Number(prod.catalog_rating || 0);
        const aggCount = publishedCount > 0 ? publishedCount : Number(prod.catalog_review_count || 0);

        const reviewHtml = reviews.length
          ? `<section><h2>Customer Reviews</h2><ul>${reviews
              .map(
                (r: any) =>
                  `<li><strong>${escapeHtmlAttr(String(r.customer_name || 'Verified buyer'))}</strong> (${Number(r.rating || 5)}/5): ${escapeHtmlAttr(String(r.review_body || ''))}</li>`,
              )
              .join('')}</ul></section>`
          : '';
        fallbackBodyHtml = `<main id="seo-fallback"><header><strong>${escapeHtmlAttr(ctx.name)}</strong></header><article><h1>${escapeHtmlAttr(String(prod.name || ''))}</h1><p>${escapeHtmlAttr(priceStr)}</p><p>${escapeHtmlAttr(cleanPlainText(String(prod.description || '')).slice(0, 600))}</p>${reviewHtml}</article></main>`;

        graph.push(
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: ctx.name, item: homeUrl },
              {
                '@type': 'ListItem',
                position: 2,
                name: String(prod.category || 'Products'),
                item: categoryRoute(String(prod.category || ''))
                  ? `${origin}${basePath}/${categoryRoute(String(prod.category || ''))}`
                  : homeUrl,
              },
              { '@type': 'ListItem', position: 3, name: String(prod.name || ''), item: canonicalUrl },
            ],
          },
          {
            '@type': 'Product',
            '@id': `${canonicalUrl}#product`,
            name: String(prod.name || ''),
            url: canonicalUrl,
            sku: String(prod.sku || prod.id),
            category: String(prod.category || 'Shop products'),
            keywords: pageKeywords,
            ...(brandName && !/^generic$/i.test(brandName)
              ? { brand: { '@type': 'Brand', name: brandName } }
              : { brand: { '@type': 'Brand', name: ctx.name } }),
            description: truncateAtWord(cleanPlainText(String(prod.description || prod.name || '')), 360),
            image: imgs.length ? imgs : [logoUrl],
            offers: {
              '@type': 'Offer',
              url: canonicalUrl,
              priceCurrency: currency,
              price: price.toFixed(2),
              availability:
                Number(prod.stock_quantity) === 0
                  ? 'https://schema.org/OutOfStock'
                  : 'https://schema.org/InStock',
              itemCondition: 'https://schema.org/NewCondition',
              seller: { '@type': 'Organization', name: ctx.name, url: homeUrl },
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
            ...(aggRating > 0 && aggCount > 0
              ? {
                  aggregateRating: {
                    '@type': 'AggregateRating',
                    ratingValue: aggRating.toFixed(1),
                    reviewCount: aggCount,
                    bestRating: '5',
                    worstRating: '1',
                  },
                }
              : {}),
            ...(reviews.length > 0
              ? {
                  review: reviews.map((r: any) => ({
                    '@type': 'Review',
                    author: { '@type': 'Person', name: String(r.customer_name || 'Verified buyer') },
                    datePublished: new Date(r.created_at).toISOString().slice(0, 10),
                    reviewBody: String(r.review_body || ''),
                    reviewRating: {
                      '@type': 'Rating',
                      ratingValue: String(Number(r.rating || 5)),
                      bestRating: '5',
                      worstRating: '1',
                    },
                  })),
                }
              : {}),
          },
        );
      }
    } catch {
      // Fallback to store metadata
    }
  } else if (querySearch) {
    const cleanQ = truncateAtWord(querySearch, 45);
    pageTitle = `Search "${cleanQ}" in Kenya | ${ctx.name}`;
    pageDescription = `Browse results for "${cleanQ}" at ${ctx.name} (${displayHost}). Compare prices & order online in Kenya.`;
    canonicalUrl = homeUrl;
    robotsContent = 'noindex, follow';
  } else if (queryCategory || routeSegments.length >= 1) {
    const firstSlug = (routeSegments[0] || '').toLowerCase();
    const secondSlug = (routeSegments[1] || '').toLowerCase();
    const parent = queryCategory
      ? storefrontCategories.find(
          (c) =>
            c.name.toLowerCase() === queryCategory.toLowerCase() ||
            c.subcategories.some((s) => s.toLowerCase() === queryCategory.toLowerCase()),
        )
      : storefrontCategories.find((c) => categorySlug(c.name) === firstSlug || looseCategorySlug(c.name) === firstSlug);
    const directSub = !parent && firstSlug
      ? storefrontCategories
          .flatMap((c) => c.subcategories)
          .find((s) => categorySlug(s) === firstSlug || looseCategorySlug(s) === firstSlug)
      : undefined;

    if (parent || directSub) {
      const sub = parent && secondSlug
        ? parent.subcategories.find((s) => categorySlug(s) === secondSlug || looseCategorySlug(s) === secondSlug)
        : queryCategory && parent && queryCategory.toLowerCase() !== parent.name.toLowerCase()
          ? parent.subcategories.find((s) => s.toLowerCase() === queryCategory.toLowerCase())
          : directSub;
      const catName = sub || parent?.name || directSub || 'Products';
      const catPath = categoryRoute(catName);
      canonicalUrl = catPath ? `${origin}${basePath}/${catPath}` : homeUrl;
      pageTitle = `${catName} - Best Price Online in Kenya | ${ctx.name}`;
      const subHighlights = parent
        ? parent.subcategories.filter((s) => !s.startsWith('All ')).slice(0, 4).join(', ')
        : '';
      pageDescription = truncateAtWord(
        subHighlights && !sub
          ? `Shop ${catName} including ${subHighlights} at ${ctx.name} (${displayHost}). Great prices & fast delivery across Kenya.`
          : `Shop ${catName} online at ${ctx.name} (${displayHost}). Browse quality products at great prices with fast delivery in Kenya.`,
        158,
      );
      pageKeywords = `${catName}, ${catName} Kenya, buy ${catName} online, ${ctx.name}, ${displayHost}`;
      fallbackBodyHtml = `<main id="seo-fallback"><header><strong>${escapeHtmlAttr(ctx.name)}</strong></header><section><h1>${escapeHtmlAttr(catName)}</h1><p>${escapeHtmlAttr(pageDescription)}</p></section></main>`;
      graph.push({
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#collection`,
        url: canonicalUrl,
        name: pageTitle,
        description: pageDescription,
        isPartOf: { '@id': `${homeUrl}#website` },
      });
    } else if (firstSlug === 'collection' && routeSegments[1]) {
      const colKey = secondSlug;
      const colTitle =
        colKey === 'featured-products' || colKey === 'featured'
          ? 'Featured Products'
          : colKey === 'top-picks'
            ? 'Top Picks'
            : 'All Products';
      canonicalUrl = `${origin}${basePath}/collection/${encodeURIComponent(routeSegments[1])}`;
      pageTitle = `${colTitle} - Best Price Online in Kenya | ${ctx.name}`;
      pageDescription = `Explore ${colTitle} at ${ctx.name} (${displayHost}). Handpicked electronics, fashion, phones & home deals in Kenya.`;
      pageKeywords = `${colTitle}, ${ctx.name}, ${displayHost}, online shopping Kenya`;
      fallbackBodyHtml = `<main id="seo-fallback"><header><strong>${escapeHtmlAttr(ctx.name)}</strong></header><section><h1>${escapeHtmlAttr(colTitle)}</h1><p>${escapeHtmlAttr(pageDescription)}</p></section></main>`;
      graph.push({
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#collection`,
        url: canonicalUrl,
        name: pageTitle,
        description: pageDescription,
        isPartOf: { '@id': `${homeUrl}#website` },
      });
    } else if (
      ['cart', 'buyer-login', 'buyer-signup', 'account', 'profile', 'orders', 'wishlist', 'inbox', 'checkout', 'address-book', 'vouchers', 'reviews', 'notifications', 'my-reports', 'report-shop', 'assistant', 'search', 'whatsapp-campaigns'].includes(
        firstSlug,
      )
    ) {
      const routeLabels: Record<string, string> = {
        cart: 'Shopping Cart',
        'buyer-login': 'Sign In',
        'buyer-signup': 'Create Account',
        account: 'My Account',
        orders: 'My Orders',
        wishlist: 'Saved Items',
        inbox: 'Inbox',
        checkout: 'Checkout',
        search: 'Search Catalogue',
      };
      const label = routeLabels[firstSlug] || 'Store Account';
      pageTitle = `${label} | ${ctx.name}`;
      pageDescription = `${label} on ${ctx.name} (${displayHost}).`;
      robotsContent = 'noindex, follow';
      canonicalUrl = `${origin}${cleanPath}`;
    } else {
      const humanTitle = routeSegments
        .map((s) => decodeURIComponent(s).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
        .join(' — ');
      canonicalUrl = `${origin}${cleanPath}`;
      pageTitle = `${humanTitle} | ${ctx.name}`;
      pageDescription = `Explore ${humanTitle} at ${ctx.name} (${displayHost}). Shop online across Kenya with fast delivery.`;
      fallbackBodyHtml = `<main id="seo-fallback"><header><strong>${escapeHtmlAttr(ctx.name)}</strong></header><section><h1>${escapeHtmlAttr(humanTitle)}</h1><p>${escapeHtmlAttr(pageDescription)}</p></section></main>`;
    }
  } else {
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
  }

  let html = rawHtml;
  const safeTitle = escapeHtmlAttr(pageTitle);
  const safeDesc = escapeHtmlAttr(pageDescription);
  const safeKeywords = escapeHtmlAttr(pageKeywords);
  const safeCanonical = escapeHtmlAttr(canonicalUrl);
  const safeBrand = escapeHtmlAttr(ctx.name);
  const safeImage = escapeHtmlAttr(ogImage);
  const safeFavicon = escapeHtmlAttr(faviconUrl);
  const safeAppleTouch = escapeHtmlAttr(appleTouchIconUrl);
  const safeRobots = escapeHtmlAttr(robotsContent);

  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(
    /<meta\s+name=["']description["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`,
  );
  if (/<meta\s+name=["']keywords["']/i.test(html)) {
    html = html.replace(
      /<meta\s+name=["']keywords["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="keywords" content="${safeKeywords}" />`,
    );
  } else {
    html = html.replace(/<\/head>/i, `  <meta name="keywords" content="${safeKeywords}" />\n  </head>`);
  }
  html = html.replace(
    /<meta\s+name=["']robots["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="robots" content="${safeRobots}" />`,
  );
  html = html.replace(
    /<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i,
    `<link rel="canonical" href="${safeCanonical}" />`,
  );
  html = html.replace(
    /<meta\s+name=["']application-name["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="application-name" content="${safeBrand}" />`,
  );
  html = html.replace(
    /<meta\s+name=["']apple-mobile-web-app-title["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="apple-mobile-web-app-title" content="${safeBrand}" />`,
  );
  html = html.replace(
    /<link\s+rel=["']icon["'][^>]*>/i,
    `<link rel="icon" type="image/png" sizes="192x192" href="${safeFavicon}" />\n    <link rel="shortcut icon" type="image/png" href="${safeFavicon}" />`,
  );
  html = html.replace(
    /<link\s+rel=["']apple-touch-icon["'][^>]*>/i,
    `<link rel="apple-touch-icon" href="${safeAppleTouch}" />`,
  );
  html = html.replace(
    /<meta\s+property=["']og:type["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`,
  );
  html = html.replace(
    /<meta\s+property=["']og:site_name["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:site_name" content="${safeBrand}" />`,
  );
  html = html.replace(
    /<meta\s+property=["']og:title["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`,
  );
  html = html.replace(
    /<meta\s+property=["']og:description["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`,
  );
  html = html.replace(
    /<meta\s+property=["']og:url["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:url" content="${safeCanonical}" />`,
  );
  if (/<meta\s+property=["']og:image["']/i.test(html)) {
    html = html.replace(
      /<meta\s+property=["']og:image["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image" content="${safeImage}" />\n    <meta property="og:image:alt" content="${safeTitle}" />`,
    );
  } else {
    html = html.replace(
      /<\/head>/i,
      `  <meta property="og:image" content="${safeImage}" />\n    <meta property="og:image:alt" content="${safeTitle}" />\n  </head>`,
    );
  }
  html = html.replace(
    /<meta\s+name=["']twitter:title["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`,
  );
  html = html.replace(
    /<meta\s+name=["']twitter:description["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`,
  );
  if (/<meta\s+name=["']twitter:image["']/i.test(html)) {
    html = html.replace(
      /<meta\s+name=["']twitter:image["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="twitter:image" content="${safeImage}" />`,
    );
  } else {
    html = html.replace(/<\/head>/i, `  <meta name="twitter:image" content="${safeImage}" />\n  </head>`);
  }

  if (ctx.isKingsley) {
    html = html.replace(/<meta\s+name=["']google-site-verification["'][^>]*>\s*/gi, '');
    html = html.replace(
      /<\/head>/i,
      `  <meta name="google-site-verification" content="${KINGSLEY_VERIFICATION_TOKEN}" />\n  </head>`,
    );
  }

  const jsonLd = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/<\/script/gi, '<\\/script');
  html = html.replace(
    /<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i,
    `<script type="application/ld+json">${jsonLd}</script>`,
  );

  html = html.replace(/<main\s+id=["']seo-fallback["'][\s\S]*?<\/main>/i, fallbackBodyHtml);

  return html;
}

export async function handleSeoHtmlRequest(req: any, res: any): Promise<void> {
  const candidates = [
    path.resolve(process.cwd(), 'dist/_app_shell.html'),
    path.resolve(process.cwd(), 'dist/index.html'),
    path.resolve(process.cwd(), 'index.html'),
  ];
  let templatePath = '';
  for (const c of candidates) {
    if (existsSync(c)) {
      templatePath = c;
      break;
    }
  }
  if (!templatePath) {
    res.status(404).send('Not found');
    return;
  }
  const rawHtml = await fs.readFile(templatePath, 'utf-8');
  const html = await applyServerSeoToHtml(rawHtml, req);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
  res.setHeader('Vary', 'Host');
  if (String(req?.method || 'GET').toUpperCase() === 'HEAD') {
    res.status(200).end();
    return;
  }
  res.status(200).send(html);
}
