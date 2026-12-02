import { getDb, hasDatabaseConfig } from './db.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into',
  'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'with', 'your',
  'new', 'pcs', 'pc', 'set', 'pack', 'item', 'items',
]);

const CATEGORY_SYNONYM_TAGS: Array<[RegExp, string[]]> = [
  [/phone|smartphone|android|iphone|tecno|infinix|samsung|xiaomi|feature/i, ['mobile phone', 'smartphone kenya', 'buy phone nairobi']],
  [/laptop|computer|desktop|monitor|printer|router|wifi/i, ['laptop kenya', 'computer accessories', 'electronics nairobi']],
  [/earbud|earphone|headphone|speaker|audio|tv|television|camera/i, ['audio electronics', 'wireless sound', 'home entertainment kenya']],
  [/shoe|sneaker|fashion|shirt|dress|jacket|trouser|watch|bag|handbag|jewel/i, ['kenya fashion', 'trendy wear', 'online boutique kenya']],
  [/skin|hair|wig|makeup|perfume|fragrance|beauty|grooming/i, ['beauty care kenya', 'skincare nairobi', 'original cosmetics']],
  [/kitchen|appliance|fridge|cooker|blender|iron|microwave|sofa|bed|furniture|decor/i, ['home essentials kenya', 'kitchenware nairobi', 'home living']],
  [/baby|kid|toy|school|pram/i, ['kids essentials kenya', 'baby care nairobi']],
  [/gym|fitness|sport|bicycle|camping|musical/i, ['fitness gear kenya', 'sports equipment']],
];

function cleanTokens(value: string): string[] {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s&+-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !/^\d{5,}$/.test(w));
}

export function buildProductSeoKeywords(product: {
  name: string;
  sku?: string | null;
  category?: string | null;
  parentCategory?: string | null;
  brand?: string | null;
  description?: string | null;
}): string[] {
  const keywords: string[] = [];
  const seen = new Set<string>();
  const add = (term: string) => {
    const clean = String(term || '').replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || clean.length < 2 || clean.length > 72 || seen.has(key)) return;
    seen.add(key);
    keywords.push(clean);
  };

  const name = String(product.name || '').trim();
  const brand = String(product.brand || '').trim();
  const category = String(product.category || '').trim();
  const parentCategory = String(product.parentCategory || '').trim();
  const sku = String(product.sku || '').trim();

  if (brand && !/^generic$/i.test(brand)) {
    add(brand);
    if (category && !/^\d/.test(category)) add(`${brand} ${category}`);
  }
  if (category && !/^\d/.test(category)) {
    add(category);
    add(`${category} Kenya`);
    add(`${category} price in Kenya`);
  }
  if (parentCategory && !/^\d/.test(parentCategory) && parentCategory.toLowerCase() !== category.toLowerCase()) {
    add(parentCategory);
  }
  if (sku && !/^ALI-/i.test(sku)) add(sku);

  const nameTokens = cleanTokens(name);
  if (nameTokens.length >= 2) {
    add(nameTokens.slice(0, 4).join(' '));
  }
  for (const tok of nameTokens.slice(0, 8)) {
    add(tok);
  }

  const combined = `${name} ${category} ${parentCategory}`;
  for (const [pattern, extras] of CATEGORY_SYNONYM_TAGS) {
    if (pattern.test(combined)) {
      for (const extra of extras) add(extra);
    }
  }

  add('KINGSLEY COLLECTION');
  add('blackhole.co.ke');
  add('online shopping Kenya');

  return keywords.slice(0, 18);
}

export async function enrichKingsleyProductKeywordsBatch(batchSize = 2500): Promise<{
  updated: number;
  remaining: number;
}> {
  if (!hasDatabaseConfig()) throw new Error('DB_CONFIG');
  const sql = getDb();
  const tenantRows = await sql`SELECT id FROM public.tenants WHERE lower(slug) = 'kingsley' LIMIT 1`;
  const tenantId = tenantRows[0]?.id;
  if (!tenantId) throw new Error('KINGSLEY_NOT_FOUND');

  const rows = await sql`
    SELECT id, name, sku, description,
           COALESCE(metadata->>'category', '') AS category,
           COALESCE(metadata->>'parent_category', '') AS parent_category,
           COALESCE(metadata->>'brand', metadata->'specifications'->>'brand', '') AS brand
    FROM public.products
    WHERE tenant_id = ${tenantId}
      AND is_active = true
      AND COALESCE(metadata->>'seo_keywords', '') = ''
    ORDER BY created_at DESC
    LIMIT ${batchSize}
  `;

  if (!rows.length) {
    return { updated: 0, remaining: 0 };
  }

  const ids: string[] = [];
  const keywordTexts: string[] = [];
  const keywordArrays: string[] = [];

  for (const row of rows) {
    const kwList = buildProductSeoKeywords({
      name: String(row.name || ''),
      sku: row.sku,
      category: row.category,
      parentCategory: row.parent_category,
      brand: row.brand,
      description: row.description,
    });
    ids.push(String(row.id));
    keywordTexts.push(kwList.join(', '));
    keywordArrays.push(JSON.stringify(kwList));
  }

  await sql`
    WITH payload AS (
      SELECT * FROM unnest(${ids}::uuid[], ${keywordTexts}::text[], ${keywordArrays}::jsonb[]) AS t(id, kw_text, kw_arr)
    )
    UPDATE public.products p
    SET metadata = jsonb_set(
      jsonb_set(COALESCE(p.metadata, '{}'::jsonb), '{seo_keywords}', to_jsonb(payload.kw_text), true),
      '{keywords}',
      payload.kw_arr,
      true
    ),
    updated_at = now()
    FROM payload
    WHERE p.id = payload.id
  `;

  const remRows = await sql`
    SELECT COUNT(*)::int AS remaining
    FROM public.products
    WHERE tenant_id = ${tenantId}
      AND is_active = true
      AND COALESCE(metadata->>'seo_keywords', '') = ''
  `;

  return {
    updated: rows.length,
    remaining: Number(remRows[0]?.remaining || 0),
  };
}
