import { getDb, hasDatabaseConfig } from './db.js';

export type ProductRow = {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  product_type: string | null;
  sku: string | null;
  metadata: Record<string, any> | null;
};

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^$/,
  /^imported product listing\.?$/i,
  /^imported supplier catalogue item\.?$/i,
  /^supplier catalogue draft\b/i,
  /^no description(?: available| provided)?\.?$/i,
  /^description coming soon\.?$/i,
  /^pending(?:\s+(?:ai\s+studio\s+)?enrichment|description)?\.?$/i,
  /^n\/?a$/i,
  /^-+$/,
  /^sold by .+ open full details/i,
  /^the seller has not added a product description yet\.?$/i,
];

function cleanValue(val: unknown): string {
  return String(val ?? '')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForCompare(val: string): string {
  return cleanValue(val).toLowerCase();
}

function isRepeatedNameOnly(desc: string, productName?: string): boolean {
  if (!productName) return false;
  const normName = normalizeForCompare(productName);
  if (!normName) return false;
  const normDesc = normalizeForCompare(desc);
  if (normDesc === normName) return true;
  const lines = desc
    .split(/\r?\n+/)
    .map((l) => normalizeForCompare(l))
    .filter(Boolean);
  return lines.length > 0 && lines.every((l) => l === normName);
}

export function isMissingOrPlaceholderDescription(raw: string | null | undefined, productName?: string): boolean {
  const rawStr = String(raw ?? '').replace(/[\uFEFF\u200B-\u200D]/g, '').trim();
  const text = cleanValue(rawStr);
  if (!text) return true;
  if (PLACEHOLDER_PATTERNS.some((re) => re.test(text))) return true;
  if (/Category:\s*[^.]+\.\s*(?:Reference SKU:\s*[^.]+\.)?$/i.test(text)) return true;
  if (isRepeatedNameOnly(rawStr, productName)) return true;
  return text.length < 25;
}

function isNumericCategoryString(val: string): boolean {
  return /^\d+(?:\s*,\s*\d+)*$/.test(val.trim());
}

function isHumanCategory(val: string): boolean {
  const v = cleanValue(val);
  if (!v) return false;
  if (isNumericCategoryString(v)) return false;
  if (/^(?:null|undefined|none|n\/a|other|general|default|shop products?)$/i.test(v)) return false;
  return /[a-z]/i.test(v);
}

function isUsableBrand(val: string): boolean {
  const v = cleanValue(val);
  if (!v) return false;
  if (/^(?:generic|unbranded|fashion|oem|no\s*brand|unknown|null|undefined|n\/a|none|-)$/i.test(v)) return false;
  return v.length >= 2 && v.length <= 45;
}

function formatSpecLabel(key: string): string {
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

const KNOWN_SPEC_KEYS = new Set([
  'brand',
  'model',
  'material',
  'main_material',
  'color',
  'colour',
  'size',
  'weight',
  'capacity',
  'dimensions',
  'power',
  'voltage',
  'wattage',
  'connectivity',
  'storage',
  'ram',
  'processor',
  'display',
  'screen_size',
  'battery',
  'compatibility',
  'style',
  'gender',
  'age_group',
  'closure',
  'sole_material',
  'upper_material',
]);

function extractExplicitSpecs(metadata: Record<string, any>): string[] {
  const specs = metadata?.specifications;
  const out: string[] = [];
  if (!specs) return out;

  if (Array.isArray(specs)) {
    for (const item of specs) {
      if (out.length >= 2) break;
      if (typeof item === 'string') {
        const cleaned = cleanValue(item);
        if (cleaned && !/imported|n\/a|none|null/i.test(cleaned)) out.push(cleaned);
      } else if (item && typeof item === 'object') {
        const k = cleanValue(item.label || item.name || item.key);
        const v = cleanValue(item.value || item.val);
        if (k && v && !/rating|review_count|sku|price|source_url|url/i.test(k) && !/^(n\/a|none|null|-)$/i.test(v)) {
          out.push(`${formatSpecLabel(k)}: ${v}`);
        }
      }
    }
    return out;
  }

  if (typeof specs === 'object') {
    for (const [rawKey, rawVal] of Object.entries(specs)) {
      if (out.length >= 2) break;
      const keyNorm = rawKey.toLowerCase().trim();
      if (/rating|review_count|source_url|url|sku|price/.test(keyNorm)) continue;
      if (!KNOWN_SPEC_KEYS.has(keyNorm) && out.length >= 1) continue;
      const val = cleanValue(rawVal);
      if (!val || /^(n\/a|none|null|undefined|-)$/i.test(val)) continue;
      out.push(`${formatSpecLabel(rawKey)}: ${val}`);
    }
  }
  return out;
}

function extractCleanCategory(meta: Record<string, any>): string {
  const rawPath = cleanValue(meta.category_path);
  if (rawPath) {
    const parts = rawPath
      .split('>')
      .map((s) => cleanValue(s))
      .filter((s) => isHumanCategory(s));
    if (parts.length >= 2) {
      return `${parts[parts.length - 2]} — ${parts[parts.length - 1]}`;
    }
    if (parts.length === 1) return parts[0];
  }

  const cat = cleanValue(meta.category);
  const pcat = cleanValue(meta.parent_category);
  if (isHumanCategory(cat) && isHumanCategory(pcat) && cat.toLowerCase() !== pcat.toLowerCase()) {
    return `${pcat} — ${cat}`;
  }
  if (isHumanCategory(cat)) return cat;
  if (isHumanCategory(pcat)) return pcat;
  return '';
}

function extractVariantsSummary(meta: Record<string, any>): string {
  const jumiaVariants = Array.isArray(meta.jumia_variants) ? meta.jumia_variants : [];
  if (jumiaVariants.length > 0) {
    const buyable = jumiaVariants
      .filter((v: any) => v && v.size && v.buyable !== false)
      .map((v: any) => cleanValue(v.size))
      .filter(Boolean);
    const allSizes = buyable.length
      ? buyable
      : jumiaVariants.map((v: any) => cleanValue(v?.size)).filter(Boolean);
    const unique = Array.from(new Set(allSizes));
    if (unique.length === 1) return `Available size listed: ${unique[0]}`;
    if (unique.length >= 2 && unique.length <= 5) return `Listed sizes: ${unique.join(', ')}`;
    if (unique.length > 5) return `Listed size range: ${unique[0]} to ${unique[unique.length - 1]}`;
  }

  const variants = Array.isArray(meta.variants) ? meta.variants : [];
  for (const group of variants) {
    if (!group || !group.name || !Array.isArray(group.options)) continue;
    const opts = group.options.map((o: any) => cleanValue(o?.label)).filter(Boolean);
    const unique = Array.from(new Set(opts));
    if (unique.length === 1) return `${cleanValue(group.name)}: ${unique[0]}`;
    if (unique.length >= 2 && unique.length <= 5) return `${cleanValue(group.name)} options: ${unique.join(', ')}`;
    if (unique.length > 5) return `${cleanValue(group.name)} options include ${unique.slice(0, 4).join(', ')} and more`;
  }
  return '';
}

function uniqueOrdered(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const k = item.toLowerCase().trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item.trim());
  }
  return out;
}

const MATERIAL_GROUPS: Array<{ key: string; patterns: Array<[RegExp, string]> }> = [
  {
    key: 'leather',
    patterns: [
      [/\bgenuine\s+(?:cowhide\s+)?leather\b|\bnatural\s+.*leather\b/i, 'genuine leather'],
      [/\bpu\s+leather\b|\bfaux\s+leather\b|\bsynthetic\s+leather\b/i, 'PU leather'],
      [/\bleather\b/i, 'leather finish'],
    ],
  },
  {
    key: 'cotton',
    patterns: [
      [/\bpure\s+cotton\b|\b100%\s*cotton\b/i, 'pure cotton'],
      [/\bcotton\b/i, 'cotton fabric'],
    ],
  },
  {
    key: 'metal',
    patterns: [
      [/\bstainless\s+steel\b/i, 'stainless steel'],
      [/\bsteel\s+toe\b/i, 'steel-toe construction'],
      [/\balumin(?:um|ium)\b/i, 'aluminum'],
      [/\btitanium\b/i, 'titanium'],
      [/\bbrass\b/i, 'brass'],
      [/\bcopper\b/i, 'copper'],
      [/\balloy\b/i, 'metal alloy'],
      [/\bmetal\b/i, 'metal'],
    ],
  },
  { key: 'suede', patterns: [[/\bsuede\b/i, 'suede finish']] },
  { key: 'faux_fur', patterns: [[/\bfaux\s+fur\b/i, 'faux fur trim']] },
  { key: 'satin', patterns: [[/\bsatin\b/i, 'satin finish']] },
  { key: 'velvet', patterns: [[/\bvelvet\b/i, 'velvet finish']] },
  { key: 'chenille', patterns: [[/\bchenille\b/i, 'chenille fabric']] },
  { key: 'jacquard', patterns: [[/\bjacquard\b/i, 'jacquard weave']] },
  { key: 'canvas', patterns: [[/\bcanvas\b/i, 'canvas material']] },
  { key: 'denim', patterns: [[/\bdenim\b/i, 'denim fabric']] },
  { key: 'knit', patterns: [[/\bknit(?:ted)?\b/i, 'knit construction']] },
  { key: 'mesh', patterns: [[/\bmesh\b/i, 'breathable mesh']] },
  { key: 'plush', patterns: [[/\bplush\b/i, 'plush fabric']] },
  { key: 'nylon', patterns: [[/\bnylon\b/i, 'nylon']] },
  { key: 'polyester', patterns: [[/\bpolyester\b/i, 'polyester']] },
  { key: 'silicone', patterns: [[/\bsilicone\b/i, 'silicone']] },
  { key: 'eva', patterns: [[/\beva\b/i, 'EVA foam']] },
  { key: 'rubber', patterns: [[/\brubber\b/i, 'rubber']] },
  { key: 'ceramic', patterns: [[/\bceramic\b/i, 'ceramic']] },
  { key: 'glass', patterns: [[/\bglass\b/i, 'glass']] },
  { key: 'wood', patterns: [[/\bbamboo\b/i, 'bamboo'], [/\bwood(?:en)?\b/i, 'wood']] },
  { key: 'plastic', patterns: [[/\babs\s+plastic\b/i, 'ABS plastic'], [/\bplastic\b/i, 'durable plastic']] },
  { key: 'rhinestone', patterns: [[/\brhinestone\b/i, 'rhinestone detailing']] },
  { key: 'crystal', patterns: [[/\bcrystal\b/i, 'crystal detailing']] },
];

const FEATURE_PATTERNS: Array<[RegExp, string]> = [
  [/\bwaterproof\b/i, 'waterproof design'],
  [/\bwater[- ]resistant\b|\bsplash[- ]resistant\b/i, 'water-resistant finish'],
  [/\bmoisture[- ]proof\b/i, 'moisture-resistant seal'],
  [/\bwindproof\b/i, 'windproof design'],
  [/\bbreathable\b/i, 'breathable build'],
  [/\blightweight\b/i, 'lightweight feel'],
  [/\b(?:non|anti)[- ]?slip\b/i, 'non-slip grip'],
  [/\banti[- ]?smash\b/i, 'anti-smash protection'],
  [/\b(?:stab|puncture)[- ]?resistant\b/i, 'puncture-resistant design'],
  [/\binsulated\b|\bthermal\b/i, 'insulated build'],
  [/\bwashable\b|\breusable\b/i, 'washable & reusable'],
  [/\badjustable\b/i, 'adjustable design'],
  [/\bfoldable\b|\bcollapsible\b/i, 'foldable design'],
  [/\bretractable\b/i, 'retractable cable/design'],
  [/\bportable\b/i, 'portable compact size'],
  [/\brechargeable\b/i, 'rechargeable battery'],
  [/\bwireless\b/i, 'wireless convenience'],
  [/\bbluetooth(?:\s*\d+(?:\.\d+)?)?\b/i, 'Bluetooth connectivity'],
  [/\b(?:active\s+)?noise\s+cancell?ing\b|\bnoise\s+isolating\b|\benc\b|\banc\b/i, 'noise reduction audio'],
  [/\bluminous\b|\bled\s+(?:light|fill|display|power)\b|\bled\b/i, 'LED detail'],
  [/\bnight\s+vision\b/i, 'night-vision support'],
  [/\bpolarized\b/i, 'polarized lenses'],
  [/\buv400\b/i, 'UV400 lens rating'],
  [/\banti[- ]?glare\b|\banti[- ]?reflective\b/i, 'anti-glare lenses'],
  [/\brimless\b|\bframeless\b/i, 'rimless frame design'],
  [/\bclip[- ]?on\b/i, 'clip-on attachment'],
  [/\belevated\b|\binclined\b/i, 'elevated ergonomic angle'],
  [/\bsingle[- ]breasted\b/i, 'single-breasted front'],
  [/\btwo[- ]piece\b|\b2[- ]piece\b/i, 'coordinated two-piece set'],
  [/\bzipper\b/i, 'zipper closure'],
  [/\bvelcro\b|\bhook\s+and\s+loop\b/i, 'strap closure'],
  [/\bslip[- ]on\b/i, 'slip-on style'],
  [/\btouch\s+control\b/i, 'touch controls'],
  [/\bwith\s+mic(?:rophone)?\b|\bbuilt[- ]?in\s+mic/i, 'built-in microphone'],
  [/\bbacklight\b/i, 'backlit display'],
  [/\b(?:anti[- ]?oil|oil[- ]?proof)\b/i, 'oil-resistant surface'],
  [/\bnon[- ]adhesive\b/i, 'non-adhesive placement'],
  [/\bshading\b|\bblackout\b/i, 'light-shading weave'],
  [/\balcohol[- ]?free\b/i, 'alcohol-free formula'],
  [/\bglueless\b/i, 'glueless fit'],
  [/\bquick\s+drying\b/i, 'quick-drying finish'],
];

const USE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:pet|dog|cat|puppy|kitten)\b/i, 'pet care & daily feeding or comfort'],
  [/\b(?:toothbrush|oral\s+care|teeth\s+cleaning)\b/i, 'daily oral care and hygiene'],
  [/\b(?:manicure|pedicure|nail|skincare|skin\s+care|gua\s*sha|facial|makeup|eyeshadow|eye\s*shadow|lipstick|mascara|foundation|wig|wigs|lace\s+front|human\s+hair|hair|salon|beauty|cosmetic)\b/i, 'personal beauty, hair & grooming routines'],
  [/\b(?:board\s+game|spinner|classroom)\b/i, 'classroom activities, games & group play'],
  [/\b(?:stationery|notebook|ballpoint|calligraphy)\b/i, 'school, study & everyday writing'],
  [/\b(?:diy|sewing|handmade|craft|jewelry\s+making|repair|hardware|wiring|embroidery|hand\s+tools?|power\s+tools?|soldering|heat\s+gun)\b/i, 'crafts, sewing, DIY & repair tasks'],
  [/\b(?:building\s+blocks?|mini\s+figure|action\s+figure|toy|toys|puzzle|blind\s+box|game)\b/i, 'play, collecting & gifting'],
  [/\b(?:turntable|vinyl|instrument|guitar|piano|microphone|studio|dj)\b/i, 'audio & music care or performance'],
  [/\b(?:car|auto|vehicle|motorcycle|dashboard|cigarette lighter|armrest)\b/i, 'in-vehicle & automotive use'],
  [/\b(?:running|jogging|sports?|athletic|gym|fitness|training|basketball|workout)\b/i, 'sports, training & active wear'],
  [/\b(?:slippers?|indoor\s+outdoor|house\s+shoes?)\b/i, 'indoor & everyday casual wear'],
  [/\b(?:outdoor|camping|hiking|fishing|cycling|tactical|travel|luggage|suitcase)\b/i, 'outdoor, travel & everyday carry'],
  [/\b(?:selfie|tripod|cellphone|smartphone|gaming|esports|pc|laptop|tablet|phone|tv)\b/i, 'mobile, tech & device setup'],
  [/\b(?:kitchen|cooking|baking|lighter|dining|table|closet|cabinet|living room|bedroom|home decor|household)\b/i, 'everyday kitchen & household tasks'],
  [/\b(?:storage\s+box|container|organizer|holder)\b/i, 'compact storage & everyday organization'],
  [/\b(?:casual|daily|everyday|streetwear|leisure|hooded|sweatshirt|t-?shirt|sneakers|shoes)\b/i, 'casual everyday wear'],
  [/\b(?:business|office|formal|workwear|duty)\b/i, 'work, office & formal occasions'],
  [/\b(?:gift|gifts|present)\b/i, 'gifting & personal use'],
  [/\b(?:party|wedding|vintage|y2k|fashion)\b/i, 'styling & special occasions'],
];

function extractMaterials(name: string): string[] {
  const out: string[] = [];
  for (const group of MATERIAL_GROUPS) {
    for (const [re, label] of group.patterns) {
      if (re.test(name)) {
        out.push(label);
        break;
      }
    }
  }
  return out;
}

function extractAudience(name: string, cleanCategory: string): string {
  const lower = name.toLowerCase();
  // Avoid false-positive "babies" on crafting accessories like "buttons for baby clothes"
  const isCraftAccessory = /\b(?:buttons?|beads?|sewing|handmade|dolls?|diy)\b/i.test(lower);
  if (/\bunisex\b/i.test(lower)) return 'Unisex design';
  if (/\b(?:men'?s?|male)\b/i.test(lower) && !/\bwomen'?s?\b/i.test(lower)) return 'Designed for men';
  if (/\b(?:women'?s?|ladies|female|mujer)\b/i.test(lower)) return 'Designed for women';
  if (!isCraftAccessory && /\b(?:kids?|children'?s?|boys?|girls?)\b/i.test(lower)) return 'Designed for children';
  if (!isCraftAccessory && /\b(?:newborn|baby|infant|toddler)\b/i.test(lower)) return 'Designed for babies and toddlers';
  if (/\bkid'?s\s+fashion\b/i.test(cleanCategory)) return 'Designed for children';
  return '';
}

function extractTitleFactBullets(name: string, cleanCategory: string): string[] {
  const bullets: string[] = [];

  // 1. Materials & explicit physical features
  const materials = extractMaterials(name);
  const features = uniqueOrdered(
    FEATURE_PATTERNS.filter(([re]) => re.test(name)).map(([, label]) => label),
  );

  if (features.length > 0 || materials.length > 0) {
    const parts: string[] = [];
    if (materials.length > 0) parts.push(`Made with ${materials.slice(0, 2).join(' and ')}`);
    if (features.length > 0) {
      const featText = features.slice(0, 3).join(', ');
      parts.push(parts.length > 0 ? `featuring ${featText}` : `Features ${featText}`);
    }
    if (parts.length > 0) bullets.push(parts.join(', '));
  }

  // 2. Pack count, sizing, age range, dimensions & technical specs strictly in title
  const specBits: string[] = [];
  const ageMatch = name.match(/\b(\d+\s*[-–to]+\s*\d+\s*(?:years?|yrs?|months?|mos?))\b/i);
  if (ageMatch) specBits.push(`Sized for ${ageMatch[1].replace(/\s+/g, ' ')}`);

  const packMatch = name.match(/\b(\d+(?:\/\d+)?\s*(?:pcs?|pieces?|pack|pairs?|sets?))\b/i);
  if (packMatch) specBits.push(`Pack quantity: ${packMatch[1].replace(/\s+/g, ' ')}`);

  const sizeRangeMatch = name.match(/\b((?:XXS|XS|S|M|L|XL|XXL|2XL|3XL)\s*[-–to]+\s*(?:XS|S|M|L|XL|XXL|2XL|3XL))\b/);
  if (sizeRangeMatch) specBits.push(`Sizes: ${sizeRangeMatch[1]}`);

  const specMatches = Array.from(
    name.matchAll(
      /\b(\d+(?:\.\d+)?(?:\s*[-–/x*]\s*\d+(?:\.\d+)?)?\s*(?:ml|l|litre|litres|kg|g|gb|tb|mah|wh|w|watts?|v|a|bar|mm|cm|m|inch|inches))\b/gi,
    ),
  )
    .map((m) => m[1].replace(/\s+/g, ''))
    .filter((v, idx, arr) => arr.indexOf(v) === idx);

  if (specMatches.length > 0 && !ageMatch) {
    specBits.push(`Key specification: ${specMatches.slice(0, 3).join(', ')}`);
  }

  const cpuMatch = name.match(/\b(Core\s*i[3579]|Ryzen\s*[3579]|Celeron|Pentium)\b/i);
  if (cpuMatch) specBits.push(`Processor: ${cpuMatch[1].replace(/\s+/g, ' ')}`);

  const displayInchMatch = name.match(/\b(\d{1,2}(?:\.\d)?)\s*"/);
  if (displayInchMatch) specBits.push(`${displayInchMatch[1]}-inch display`);

  const btMatch = name.match(/\bbluetooth\s*(\d+(?:\.\d+)?)\b/i);
  if (btMatch) specBits.push(`Bluetooth ${btMatch[1]}`);

  const usbMatch = name.match(/\b(USB\s*3\.\d|USB[- ]C|Type[- ]C)\b/i);
  if (usbMatch) specBits.push(`${usbMatch[1].replace(/\s+/g, ' ')} interface`);

  if (/\b(?:refurbished|renewed)\b/i.test(name)) {
    specBits.push('Condition: Refurbished');
  }

  if (specBits.length > 0) {
    bullets.push(uniqueOrdered(specBits).slice(0, 2).join('; '));
  }

  // 3. Audience / Compatibility / Intended use
  const audience = extractAudience(name, cleanCategory);
  const useMatch = USE_PATTERNS.find(([re]) => re.test(name));
  const compatMatch = name.match(/\bfor\s+([A-Za-z0-9+/&\s-]{3,40}?)(?:,|\||$)/i);

  if (useMatch && audience) {
    bullets.push(`${audience}, suited for ${useMatch[1]}`);
  } else if (useMatch) {
    bullets.push(`Suited for ${useMatch[1]}`);
  } else if (audience) {
    bullets.push(`${audience} for everyday use`);
  } else if (compatMatch && !/\b(?:men|women|kids|sale|gift|diy)\b/i.test(compatMatch[1])) {
    const target = cleanValue(compatMatch[1]);
    if (target.length >= 3 && target.length <= 38) {
      bullets.push(`Designed for use with ${target}`);
    }
  }

  return uniqueOrdered(bullets);
}

export function buildAccurateProductDescription(product: ProductRow): string {
  const rawName = cleanValue(product.name);
  const isUrlTitle = /^https?:\/\//i.test(rawName);
  const name = isUrlTitle ? 'Catalogue product listing' : rawName;
  const meta = product.metadata && typeof product.metadata === 'object' ? product.metadata : {};
  const cleanCategory = extractCleanCategory(meta);
  const brand = cleanValue(meta.brand || meta.specifications?.brand);
  const model = cleanValue(meta.model || meta.specifications?.model);
  const condition = cleanValue(meta.condition);
  const variantsSummary = extractVariantsSummary(meta);

  const bullets: string[] = [];

  // Bullet 1: Product identity + verified brand/model when not already in title
  let intro = name;
  if (isUsableBrand(brand) && !name.toLowerCase().includes(brand.toLowerCase())) {
    intro = `${intro} by ${brand}`;
  }
  if (model && !name.toLowerCase().includes(model.toLowerCase())) {
    intro = `${intro} (Model: ${model})`;
  }
  bullets.push(intro);

  // Bullets 2–3: Factual features, materials, dimensions, sizing, intended use strictly from title
  if (!isUrlTitle) {
    for (const fact of extractTitleFactBullets(name, cleanCategory)) {
      if (bullets.length >= 4) break;
      bullets.push(fact);
    }
  }

  // Explicit verified specifications from metadata
  for (const spec of extractExplicitSpecs(meta)) {
    if (bullets.length >= 4) break;
    if (!bullets.some((b) => b.toLowerCase().includes(spec.toLowerCase()))) {
      bullets.push(spec);
    }
  }

  // Verified variant / size range
  if (bullets.length < 4 && variantsSummary) {
    bullets.push(variantsSummary);
  }

  // Human-readable category (never numeric AliExpress IDs)
  if (bullets.length < 4 && cleanCategory) {
    bullets.push(`Category: ${cleanCategory}`);
  }

  // Fallback to ensure at least 2 accurate, non-filler bullets
  if (bullets.length < 2) {
    if (condition && /^(?:new|used|refurbished|open box)$/i.test(condition)) {
      bullets.push(`Listing condition: ${condition}`);
    } else if (product.product_type === 'digital') {
      bullets.push('Digital listing delivered electronically');
    } else if (product.product_type === 'data_bundle') {
      bullets.push('Mobile data bundle listing');
    } else {
      bullets.push('Ready to order while listed stock is available');
    }
  }

  return uniqueOrdered(bullets)
    .slice(0, 4)
    .map((line) => `• ${line}`)
    .join('\n');
}

async function run() {
  const rawArgs: string[] = process.argv.slice(2);
  const args = new Set(rawArgs);
  const apply = args.has('--apply');
  const sampleMode = args.has('--sample');
  const slugArg = rawArgs.find((a: string) => a.startsWith('--slug='))?.split('=')[1]?.trim().toLowerCase() || '';
  const batchArg = Number(rawArgs.find((a: string) => a.startsWith('--batch='))?.split('=')[1] || 200);
  const batchSize = Number.isInteger(batchArg) && batchArg >= 1 && batchArg <= 500 ? batchArg : 200;

  if (!hasDatabaseConfig()) {
    console.error(
      'Database connection not configured. Set DATABASE_URL, POSTGRES_URL, or NEON_DATABASE_URL to process Kingsley Collection descriptions.',
    );
    process.exit(1);
  }

  const sql = getDb();
  const tenants = slugArg
    ? await sql`SELECT id, name, slug FROM public.tenants WHERE lower(slug) = ${slugArg} LIMIT 1`
    : await sql`SELECT id, name, slug FROM public.tenants WHERE lower(slug) LIKE '%kingsley%' OR lower(name) LIKE '%kingsley%' ORDER BY created_at ASC LIMIT 1`;

  if (!tenants.length) {
    console.error('Could not find the Kingsley Collection tenant.');
    process.exit(1);
  }

  const tenant = tenants[0];
  console.log(`Target shop: ${tenant.name} (${tenant.slug}, id=${tenant.id})`);

  if (sampleMode) {
    const sampleRows: ProductRow[] = await sql`
      SELECT id, tenant_id, name, description, product_type, sku, metadata
      FROM public.products
      WHERE tenant_id = ${tenant.id}
        AND (description IS NULL OR btrim(description) = '' OR description ILIKE '%Supplier catalogue draft%' OR lower(btrim(description)) = lower(btrim(name)))
      ORDER BY random()
      LIMIT 15
    `;
    for (const row of sampleRows) {
      console.log('---');
      console.log('NAME:', row.name);
      console.log('OLD:', JSON.stringify(row.description));
      console.log('NEW:\n' + buildAccurateProductDescription(row));
    }
    return;
  }

  console.log(`Mode: ${apply ? `APPLY (batch=${batchSize})` : `DRY RUN (batch=${batchSize}, no database writes)`}`);

  let lastId = '00000000-0000-0000-0000-000000000000';
  let scanned = 0;
  let needingUpdate = 0;
  let updated = 0;

  while (true) {
    const rows: ProductRow[] = await sql`
      SELECT id, tenant_id, name, description, product_type, sku, metadata
      FROM public.products
      WHERE tenant_id = ${tenant.id}
        AND id > ${lastId}::uuid
      ORDER BY id ASC
      LIMIT ${batchSize}
    `;

    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    scanned += rows.length;

    const updates: Array<{ id: string; description: string }> = [];
    for (const row of rows) {
      if (!isMissingOrPlaceholderDescription(row.description, row.name)) continue;
      needingUpdate++;
      const nextDesc = buildAccurateProductDescription(row);
      if (nextDesc && nextDesc !== cleanValue(row.description)) {
        updates.push({ id: row.id, description: nextDesc });
      }
    }

    if (apply && updates.length > 0) {
      await sql`
        UPDATE public.products AS p
        SET description = u.description, updated_at = now()
        FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) AS u(id uuid, description text)
        WHERE p.id = u.id AND p.tenant_id = ${tenant.id}
      `;
      updated += updates.length;
    }

    if (scanned % 2000 === 0 || rows.length < batchSize) {
      console.log(
        `Progress: scanned=${scanned}, missing_or_incomplete=${needingUpdate}, ${apply ? `updated=${updated}` : `would_update=${needingUpdate}`}`,
      );
    }
  }

  console.log(
    `Done. Scanned ${scanned} products. Missing/incomplete: ${needingUpdate}. ${apply ? `Updated: ${updated}.` : 'Dry run complete (pass --apply to save).'}`,
  );
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('completeDescriptions.ts');

if (isEntrypoint) {
  run().catch((err) => {
    console.error('Description batch failed:', err);
    process.exit(1);
  });
}
