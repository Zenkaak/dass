import { storefrontCategories } from './storefrontCatalog';

export type ImportMode = 'upsert' | 'create_only' | 'update_only';

export type ExistingProductIndexItem = {
  id: string;
  name: string;
  sku?: string | null;
  price?: number | null;
  stock?: number | null;
  isActive?: boolean;
  category?: string;
  sourceUrl?: string;
};

export type ParsedCatalogueRow = {
  row: number;
  id: string;
  name: string;
  price: number | null;
  priceRaw: string;
  priceValid: boolean;
  description: string;
  type: 'physical' | 'data_bundle' | 'digital';
  hasType: boolean;
  stock: number | null;
  stockRaw: string;
  stockValid: boolean;
  sku: string;
  category: string;
  parentCategory: string;
  condition: string;
  brand: string;
  model: string;
  sourceUrl: string;
  isActive: boolean | null;
  rating: number | null;
  reviewCount: number | null;
  spotlight: boolean;
  specifications: any;
  image: string;
  images: string[];
  imageFilename: string;
};

export type ClassifiedCatalogueRow = ParsedCatalogueRow & {
  status: 'ready' | 'update' | 'duplicate_shop' | 'duplicate_file' | 'unmatched' | 'invalid';
  statusReason: string;
  matchedProduct?: ExistingProductIndexItem;
};

const PARENT_BY_SUB = new Map<string, string>();
for (const group of storefrontCategories) {
  PARENT_BY_SUB.set(group.name.toLowerCase(), group.name);
  for (const sub of group.subcategories) {
    if (!sub.startsWith('All ')) {
      PARENT_BY_SUB.set(sub.toLowerCase(), group.name);
    }
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeNameKey(value: string): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeSkuKey(value: string): string {
  return String(value || '').trim().toLowerCase();
}

export function resolveParentCategory(category: string, explicitParent?: string): string {
  const cleanParent = String(explicitParent || '').trim();
  if (cleanParent) return cleanParent;
  const cleanCat = String(category || '').trim();
  if (!cleanCat) return '';
  return PARENT_BY_SUB.get(cleanCat.toLowerCase()) || '';
}

function parsePriceNumber(
  val: unknown,
  minorFallback?: unknown
): { price: number | null; raw: string; valid: boolean } {
  if (val !== undefined && val !== null && String(val).trim() !== '') {
    const raw = String(val).trim();
    const cleaned = raw.replace(/kes|ksh|,|\s/gi, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num >= 0 && num <= 100000000) {
      return { price: Math.round(num * 100) / 100, raw, valid: true };
    }
    return { price: null, raw, valid: false };
  }
  if (minorFallback !== undefined && minorFallback !== null && String(minorFallback).trim() !== '') {
    const raw = String(minorFallback).trim();
    const num = Number(minorFallback);
    if (Number.isFinite(num) && num >= 0) {
      const major = Math.round(num) / 100;
      return { price: major, raw: String(major), valid: true };
    }
    return { price: null, raw, valid: false };
  }
  return { price: null, raw: '', valid: true };
}

function parseStockNumber(val: unknown): { stock: number | null; raw: string; valid: boolean } {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { stock: null, raw: '', valid: true };
  }
  const raw = String(val).trim();
  if (/^(untracked|unlimited|n\/a|na|-)$/i.test(raw)) {
    return { stock: null, raw: '', valid: true };
  }
  const cleaned = raw.replace(/,/g, '');
  const num = Number(cleaned);
  if (!Number.isInteger(num) || num < 0 || num > 10000000) {
    return { stock: null, raw, valid: false };
  }
  return { stock: num, raw, valid: true };
}

function parseActiveFlag(val: unknown): boolean | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val;
  const raw = String(val).trim().toLowerCase();
  if (!raw) return null;
  if (['true', '1', 'yes', 'y', 'active', 'published', 'live'].includes(raw)) return true;
  if (['false', '0', 'no', 'n', 'inactive', 'hidden', 'draft'].includes(raw)) return false;
  return null;
}

function extractImageList(rawSingle: unknown, rawMany: unknown): string[] {
  const out: string[] = [];
  const pushUrl = (v: string) => {
    const clean = v.trim();
    if (!clean) return;
    if (!out.includes(clean)) out.push(clean);
  };

  if (typeof rawSingle === 'string' && rawSingle.trim()) {
    for (const part of rawSingle.split(/\s*\|\s*/)) {
      pushUrl(part);
    }
  }

  if (Array.isArray(rawMany)) {
    for (const item of rawMany) {
      const str =
        typeof item === 'string'
          ? item
          : String(item?.url || item?.src || item?.publicUrl || item?.public_url || '');
      pushUrl(str);
    }
  } else if (typeof rawMany === 'string' && rawMany.trim()) {
    const separator = rawMany.includes('|') ? /\s*\|\s*/ : /\s*,\s*/;
    for (const part of rawMany.split(separator)) {
      pushUrl(part);
    }
  }

  return out.slice(0, 5);
}

export function parseCsvCatalogue(input: string): ParsedCatalogueRow[] {
  const cleanInput = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < cleanInput.length; i++) {
    const ch = cleanInput[i];
    if (ch === '"' && quoted && cleanInput[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && cleanInput[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);

  if (rows.length < 2) {
    throw new Error('CSV file must include a header row and at least one product row.');
  }

  const headers = rows.shift()!.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const ix = (...candidates: string[]) => headers.findIndex((h) => candidates.includes(h));

  const idIx = ix('id', 'productid');
  const nameIx = ix('name', 'title', 'productname', 'itemname');
  const skuIx = ix('sku', 'productsku', 'itemcode', 'code');
  const priceIx = ix('price', 'pricekes', 'sellingprice', 'currentprice', 'amount', 'unitprice');
  const priceMinorIx = ix('priceminor', 'unitpriceminor');

  if (nameIx < 0 && skuIx < 0 && idIx < 0) {
    throw new Error('CSV must include at least a Name, SKU, or ID column.');
  }

  const descIx = ix('description', 'shortdescription', 'summary', 'details', 'desc');
  const typeIx = ix('type', 'producttype');
  const stockIx = ix('stock', 'quantity', 'stockquantity', 'qty', 'inventory');
  const activeIx = ix('active', 'isactive', 'published', 'visibility', 'status');
  const catIx = ix('category', 'subcategory', 'categoryname');
  const parentCatIx = ix('parentcategory', 'maincategory', 'department');
  const conditionIx = ix('condition');
  const brandIx = ix('brand');
  const modelIx = ix('model');
  const sourceUrlIx = ix('sourceurl', 'url', 'producturl');
  const imgIx = ix('image', 'imageurl', 'productimage', 'thumbnail');
  const imgsIx = ix('images', 'imageurls', 'gallery');
  const imgFnIx = ix('imagefilename', 'filename', 'imagefile');

  return rows.map((r, i) => {
    const rawType = typeIx >= 0 ? String(r[typeIx] || '').trim().toLowerCase() : '';
    const hasType = rawType === 'physical' || rawType === 'data_bundle' || rawType === 'digital';
    const type: 'physical' | 'data_bundle' | 'digital' = hasType
      ? (rawType as 'physical' | 'data_bundle' | 'digital')
      : 'physical';
    const { price, raw: priceRaw, valid: priceValid } = parsePriceNumber(
      priceIx >= 0 ? r[priceIx] : undefined,
      priceMinorIx >= 0 ? r[priceMinorIx] : undefined
    );
    const { stock, raw: stockRaw, valid: stockValid } = parseStockNumber(
      stockIx >= 0 ? r[stockIx] : undefined
    );
    const category = catIx >= 0 ? String(r[catIx] || '').trim() : '';
    const parentCategory = resolveParentCategory(
      category,
      parentCatIx >= 0 ? String(r[parentCatIx] || '').trim() : ''
    );
    const images = extractImageList(
      imgIx >= 0 ? r[imgIx] : '',
      imgsIx >= 0 ? r[imgsIx] : ''
    );

    return {
      row: i + 2,
      id: idIx >= 0 ? String(r[idIx] || '').trim() : '',
      name: nameIx >= 0 ? String(r[nameIx] || '').trim() : '',
      price,
      priceRaw,
      priceValid,
      description: descIx >= 0 ? String(r[descIx] || '').trim() : '',
      type,
      hasType,
      stock,
      stockRaw,
      stockValid,
      sku: skuIx >= 0 ? String(r[skuIx] || '').trim() : '',
      category,
      parentCategory,
      condition: conditionIx >= 0 ? String(r[conditionIx] || '').trim() : '',
      brand: brandIx >= 0 ? String(r[brandIx] || '').trim() : '',
      model: modelIx >= 0 ? String(r[modelIx] || '').trim() : '',
      sourceUrl: sourceUrlIx >= 0 ? String(r[sourceUrlIx] || '').trim() : '',
      isActive: activeIx >= 0 ? parseActiveFlag(r[activeIx]) : null,
      rating: null,
      reviewCount: null,
      spotlight: false,
      specifications: null,
      image: images[0] || '',
      images,
      imageFilename: imgFnIx >= 0 ? String(r[imgFnIx] || '').trim() : '',
    };
  });
}

export function parseJsonCatalogue(input: string): {
  rows: ParsedCatalogueRow[];
  fileCategory?: string;
  fileParentCategory?: string;
} {
  let parsed: any;
  try {
    parsed = JSON.parse(input.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Could not parse JSON file. Ensure the file contains valid JSON.');
  }

  let items: any[] = [];
  let fileCategory = '';
  let fileParentCategory = '';

  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && typeof parsed === 'object') {
    fileCategory = String(parsed.category || parsed.subcategory || parsed.sub_category || '').trim();
    fileParentCategory = String(
      parsed.parentCategory || parsed.parent_category || parsed.department || ''
    ).trim();
    const list =
      parsed.products ||
      parsed.items ||
      parsed.data ||
      parsed.catalogue ||
      parsed.catalog ||
      parsed.results ||
      parsed.records;
    if (Array.isArray(list)) {
      items = list;
    }
  }

  if (!Array.isArray(items) || !items.length) {
    throw new Error('JSON file must be a non-empty array of products or contain a products/items array.');
  }

  const rows: ParsedCatalogueRow[] = items.map((item, idx) => {
    const meta = item?.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const name = String(item?.name || item?.title || item?.product_name || item?.productName || '').trim();
    const { price, raw: priceRaw, valid: priceValid } = parsePriceNumber(
      item?.price ?? item?.price_kes ?? item?.priceKes ?? item?.selling_price ?? item?.amount ?? item?.unit_price,
      item?.price_minor ?? item?.priceMinor
    );
    const { stock, raw: stockRaw, valid: stockValid } = parseStockNumber(
      item?.stock ?? item?.stockQuantity ?? item?.stock_quantity ?? item?.quantity ?? item?.qty
    );

    const category = String(
      item?.category ||
        item?.sub_category ||
        item?.subcategory ||
        item?.category_name ||
        meta?.category ||
        fileCategory ||
        ''
    ).trim();

    const parentCategory = resolveParentCategory(
      category,
      String(
        item?.parentCategory ||
          item?.parent_category ||
          item?.main_category ||
          item?.department ||
          meta?.parent_category ||
          fileParentCategory ||
          ''
      ).trim()
    );

    const rawType = String(item?.type || item?.product_type || item?.productType || '')
      .trim()
      .toLowerCase();
    const hasType = rawType === 'physical' || rawType === 'data_bundle' || rawType === 'digital';
    const type: 'physical' | 'data_bundle' | 'digital' = hasType
      ? (rawType as 'physical' | 'data_bundle' | 'digital')
      : 'physical';

    const images = extractImageList(
      item?.image || item?.imageUrl || item?.image_url || item?.thumbnail,
      item?.images
    );

    const specifications =
      item?.specifications ?? item?.specs ?? meta?.specifications ?? null;

    const ratingRaw = item?.rating ?? meta?.rating ?? specifications?.rating;
    const ratingNum = ratingRaw !== undefined && ratingRaw !== null ? Number(ratingRaw) : null;
    const reviewRaw =
      item?.reviewCount ??
      item?.review_count ??
      item?.reviews ??
      meta?.review_count ??
      meta?.reviews;
    const reviewCountNum = reviewRaw !== undefined && reviewRaw !== null ? Number(reviewRaw) : null;

    return {
      row: idx + 1,
      id: String(item?.id || item?.product_id || item?.productId || '').trim(),
      name,
      price,
      priceRaw,
      priceValid,
      description: String(
        item?.description || item?.short_description || item?.summary || ''
      ).trim(),
      type,
      hasType,
      stock,
      stockRaw,
      stockValid,
      sku: String(item?.sku || item?.product_sku || item?.item_code || item?.code || '').trim(),
      category,
      parentCategory,
      condition: String(item?.condition || meta?.condition || '').trim(),
      brand: String(item?.brand || meta?.brand || '').trim(),
      model: String(item?.model || meta?.model || '').trim(),
      sourceUrl: String(item?.sourceUrl || item?.source_url || item?.url || '').trim(),
      isActive: parseActiveFlag(item?.isActive ?? item?.is_active ?? item?.active ?? item?.published),
      rating: ratingNum !== null && Number.isFinite(ratingNum) ? ratingNum : null,
      reviewCount:
        reviewCountNum !== null && Number.isInteger(reviewCountNum) ? reviewCountNum : null,
      spotlight: Boolean(item?.spotlight ?? meta?.spotlight),
      specifications,
      image: images[0] || '',
      images,
      imageFilename: String(item?.imageFilename || item?.image_filename || '').trim(),
    };
  });

  return { rows, fileCategory, fileParentCategory };
}

export function classifyCatalogueRows(
  rows: ParsedCatalogueRow[],
  options: {
    existingSkus: Set<string>;
    existingNames: Set<string>;
    existingItems?: ExistingProductIndexItem[];
    skipDuplicates: boolean;
    importMode?: ImportMode;
    availableImageFiles?: Record<string, File>;
  }
): ClassifiedCatalogueRow[] {
  const mode: ImportMode =
    options.importMode ?? (options.skipDuplicates ? 'create_only' : 'create_only');

  const byId = new Map<string, ExistingProductIndexItem>();
  const bySku = new Map<string, ExistingProductIndexItem>();
  const byName = new Map<string, ExistingProductIndexItem>();
  const byUrl = new Map<string, ExistingProductIndexItem>();

  for (const item of options.existingItems || []) {
    const idKey = String(item.id || '').trim().toLowerCase();
    const skuKey = normalizeSkuKey(item.sku || '');
    const nameKey = normalizeNameKey(item.name || '');
    const urlKey = String(item.sourceUrl || '').trim().toLowerCase();
    if (idKey) byId.set(idKey, item);
    if (skuKey && !bySku.has(skuKey)) bySku.set(skuKey, item);
    if (nameKey && !byName.has(nameKey)) byName.set(nameKey, item);
    if (urlKey && !byUrl.has(urlKey)) byUrl.set(urlKey, item);
  }

  const seenIds = new Set<string>();
  const seenSkus = new Set<string>();
  const seenNames = new Set<string>();

  return rows.map((row) => {
    if (row.id && !UUID_RE.test(row.id)) {
      return { ...row, status: 'invalid', statusReason: 'Invalid product ID format' };
    }
    if (!row.priceValid) {
      return {
        ...row,
        status: 'invalid',
        statusReason: `Invalid price (${row.priceRaw || 'bad value'})`,
      };
    }
    if (!row.stockValid) {
      return {
        ...row,
        status: 'invalid',
        statusReason: `Invalid stock (${row.stockRaw || 'must be whole number >= 0'})`,
      };
    }
    for (const img of row.images) {
      if (!/^https:\/\//i.test(img)) {
        return { ...row, status: 'invalid', statusReason: 'Image URL must start with https://' };
      }
    }
    if (row.imageFilename && options.availableImageFiles) {
      const fn = row.imageFilename.split('/').pop()?.toLowerCase() || '';
      if (fn && !options.availableImageFiles[fn]) {
        return {
          ...row,
          status: 'invalid',
          statusReason: `Missing ZIP image: ${row.imageFilename}`,
        };
      }
    }

    const idKey = row.id.toLowerCase();
    const skuKey = normalizeSkuKey(row.sku);
    const nameKey = normalizeNameKey(row.name);
    const urlKey = row.sourceUrl.trim().toLowerCase();

    const matchedItem =
      (idKey && byId.get(idKey)) ||
      (skuKey && bySku.get(skuKey)) ||
      (nameKey && byName.get(nameKey)) ||
      (urlKey && byUrl.get(urlKey)) ||
      undefined;

    const existsInShop =
      Boolean(matchedItem) ||
      (Boolean(skuKey) && options.existingSkus.has(skuKey)) ||
      (Boolean(nameKey) && options.existingNames.has(nameKey));

    if (existsInShop) {
      if (mode === 'create_only') {
        if (options.skipDuplicates) {
          const reason =
            skuKey && (bySku.has(skuKey) || options.existingSkus.has(skuKey))
              ? 'Already in shop (SKU match)'
              : 'Already in shop (name match)';
          return { ...row, status: 'duplicate_shop', statusReason: reason, matchedProduct: matchedItem };
        }
      } else {
        const matchedKey = matchedItem?.id?.toLowerCase() || idKey || skuKey || nameKey;
        if (matchedKey && seenIds.has(matchedKey)) {
          return {
            ...row,
            status: 'duplicate_file',
            statusReason: 'Duplicate row in uploaded file',
            matchedProduct: matchedItem,
          };
        }
        if (matchedKey) seenIds.add(matchedKey);
        const matchLabel = idKey && byId.has(idKey)
          ? 'ID match'
          : skuKey && (bySku.has(skuKey) || options.existingSkus.has(skuKey))
          ? 'SKU match'
          : 'Name match';
        return {
          ...row,
          status: 'update',
          statusReason: `Update inventory (${matchLabel})`,
          matchedProduct: matchedItem,
        };
      }
    }

    if (mode === 'update_only') {
      return {
        ...row,
        status: 'unmatched',
        statusReason: 'Not found in shop (skipped)',
      };
    }

    if (!row.name) {
      return { ...row, status: 'invalid', statusReason: 'Missing product name' };
    }
    if (row.price === null || !Number.isFinite(row.price) || row.price < 0) {
      return {
        ...row,
        status: 'invalid',
        statusReason: `Missing or invalid price (${row.priceRaw || 'empty'})`,
      };
    }

    if (options.skipDuplicates || mode === 'upsert') {
      if ((skuKey && seenSkus.has(skuKey)) || (nameKey && seenNames.has(nameKey))) {
        return { ...row, status: 'duplicate_file', statusReason: 'Duplicate inside uploaded file' };
      }
    }

    if (skuKey) seenSkus.add(skuKey);
    if (nameKey) seenNames.add(nameKey);

    return { ...row, status: 'ready', statusReason: 'New product' };
  });
}
