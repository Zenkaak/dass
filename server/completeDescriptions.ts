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
  /^dear customers,\s*welcome store/i,
];

function cleanValue(val: unknown): string {
  return String(val ?? '')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForCompare(val: string): string {
  return cleanValue(val)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isRepeatedNameOnly(desc: string, productName?: string): boolean {
  const normDesc = normalizeForCompare(desc);
  if (!normDesc) return true;
  const rawLines = desc
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!rawLines.length) return true;

  // Two identical plain lines pasted back-to-back (e.g. duplicated title without real specs)
  if (
    rawLines.length === 2 &&
    !/^\s*[•*-]/.test(rawLines[0]) &&
    normalizeForCompare(rawLines[0]) === normalizeForCompare(rawLines[1])
  ) {
    return true;
  }

  // Title + empty "What's in the box:" echo without actual feature bullets or multi-field specs
  const nonBoxLines = rawLines.filter(
    (l) => !/^(?:product\s+details|what'?s\s+in\s+the\s+box\s*:)/i.test(l),
  );
  if (
    rawLines.some((l) => /^what'?s\s+in\s+the\s+box\s*:/i.test(l)) &&
    !rawLines.some((l) => /^\s*(?:[•*▪▫●-]|\d+[.)])\s*/.test(l)) &&
    nonBoxLines.length <= 2
  ) {
    return true;
  }

  if (!productName) return false;
  const normName = normalizeForCompare(productName);
  if (!normName) return false;
  if (normDesc === normName) return true;
  const lines = rawLines.map((l) => normalizeForCompare(l)).filter(Boolean);
  if (lines.every((l) => l === normName)) return true;
  if (lines.length <= 2 && lines.every((l) => normName.includes(l) && l.length >= normName.length * 0.5)) {
    return true;
  }
  return false;
}

export function isTestFixtureDescription(raw: string | null | undefined): boolean {
  const text = cleanValue(raw);
  return (
    /^Test catalogue item for /i.test(text) ||
    /^Temporary KES 1 test item /i.test(text) ||
    /^TEST PRODUCT\s*[—–-]/i.test(text)
  );
}

export function isOurPreviousShortBulletDescription(raw: string | null | undefined): boolean {
  const trimmed = String(raw ?? '').trim();
  return /^•\s+/.test(trimmed) && !/\nKey Features\n/i.test(trimmed);
}

export function isRawAttributeDumpStub(raw: string | null | undefined): boolean {
  const text = String(raw ?? '').replace(/[\uFEFF\u200B-\u200D]/g, '').trim();
  if (!text) return false;
  if (/\nKey Features\n/i.test(text) || /^•\s+/m.test(text)) return false;

  const hasScraperJunkKey =
    /(?:High-concerned chemical|Upper fixing method|Whether with metal toe cap|whether full opening|Craft of Weaving|With or install Professional accessories|Others\s*\(fill in by yourself\)|Main ingredients of fabric Percentage):/i.test(
      text,
    );
  if (hasScraperJunkKey && text.length < 360) return true;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2 || lines.length > 6 || text.length >= 260) return false;

  const aliAttrKeyRe =
    /^(?:High-concerned chemical|Craft of Weaving|Material Composition|Release Date|Closure Type|whether full opening|Clothing Patterns|Dress Patterns|Fit Type|Pattern Them|Fabric Type|Main ingredients of fabric Percentage|Upper fixing method|With or install Professional accessories|Whether with metal toe cap|Whether waterproof|Dressing style|Heel Height|Applicable Season|Applicable Scene|Season|Occasion|Festival|Style|Gender|Weight|Age|Pattern)\s*:/i;

  const allKv = lines.every((l) => /^[A-Za-z0-9 ()/_-]{2,48}:\s*.+$/.test(l));
  const aliKeyCount = lines.filter((l) => aliAttrKeyRe.test(l)).length;
  return allKv && aliKeyCount >= 2;
}

export function isLegacyTemplatePlaceholder(raw: string | null | undefined): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (/Confirmed Listing Specifications\s*\n-\s*Brand:/i.test(text)) return true;
  if (
    /Key Specifications & Product Details\s*\n-\s*(?:Brand:|Product Category:|Product Type:)/i.test(text) ||
    (/Thoughtfully designed for comfort, convenience, and everyday care\./i.test(text) &&
      /Key Specifications & Product Details/i.test(text))
  ) {
    return true;
  }
  if (
    text.length < 280 &&
    (/(?:Product specifications|Specifications):\s*\n+\s*SKU:/i.test(text) || /\nSKU:\s*[A-Z0-9-]+\s*\nWeight/i.test(text))
  ) {
    return true;
  }
  if (/Availability:\s*in stock\s*\nBody\s*\nDisplay\s*\nPerformance/i.test(text) && !/\n[A-Za-z ]+:\s+\S+/.test(text.replace(/Availability:\s*in stock/i, ''))) {
    return true;
  }
  if (/^Unique design new design\b/i.test(text) && text.length < 220) return true;
  if (/^Use:[^\n]*Origin:Mainland/i.test(text) && text.length < 220) return true;
  if (isRawAttributeDumpStub(text)) return true;
  return false;
}

export function isMissingOrPlaceholderDescription(
  raw: string | null | undefined,
  productName?: string,
  includePreviousShortBullets = true,
): boolean {
  if (isTestFixtureDescription(raw)) return false;
  const rawStr = String(raw ?? '').replace(/[\uFEFF\u200B-\u200D]/g, '').trim();
  const text = cleanValue(rawStr);
  if (!text) return true;
  if (PLACEHOLDER_PATTERNS.some((re) => re.test(text))) return true;
  if (/Category:\s*[^.]+\.\s*(?:Reference SKU:\s*[^.]+\.)?$/i.test(text)) return true;
  if (isRepeatedNameOnly(rawStr, productName)) return true;
  if (isLegacyTemplatePlaceholder(rawStr)) return true;
  if (includePreviousShortBullets && isOurPreviousShortBulletDescription(rawStr)) return true;
  return text.length < 30;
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

const SKIP_SPEC_KEY_RE = /^(?:rating|rating_average|review_count|reviews_total|total_reviews|source_url|url|sku|seller_sku|price|price_minor|currency|discount|discount_percent|jumia_id|source_product_id|product_id|item_id|id|category_id|category_key|variants|jumia_variants|stock|is_buyable|is_best_seller)$/i;

function extractExplicitSpecs(metadata: Record<string, any>): Array<{ label: string; value: string }> {
  const specs = metadata?.specifications;
  const out: Array<{ label: string; value: string }> = [];
  if (!specs) return out;

  if (Array.isArray(specs)) {
    for (const item of specs) {
      if (out.length >= 4) break;
      if (typeof item === 'string') {
        const cleaned = cleanValue(item);
        const colonIdx = cleaned.indexOf(':');
        if (colonIdx > 1 && colonIdx < 32) {
          const k = cleanValue(cleaned.slice(0, colonIdx));
          const v = cleanValue(cleaned.slice(colonIdx + 1));
          if (k && v && !SKIP_SPEC_KEY_RE.test(k) && !/^(n\/a|none|null|-)$/i.test(v)) {
            out.push({ label: formatSpecLabel(k), value: v });
          }
        }
      } else if (item && typeof item === 'object') {
        const k = cleanValue(item.label || item.name || item.key);
        const rawVal = item.value ?? item.val;
        if (rawVal === null || rawVal === undefined || typeof rawVal === 'object') continue;
        const v = cleanValue(rawVal);
        if (k && v && !SKIP_SPEC_KEY_RE.test(k) && !/^(n\/a|none|null|-)$/i.test(v)) {
          out.push({ label: formatSpecLabel(k), value: v });
        }
      }
    }
    return out;
  }

  if (typeof specs === 'object') {
    for (const [rawKey, rawVal] of Object.entries(specs)) {
      if (out.length >= 4) break;
      const keyNorm = rawKey.toLowerCase().trim();
      if (SKIP_SPEC_KEY_RE.test(keyNorm)) continue;
      if (!KNOWN_SPEC_KEYS.has(keyNorm) && out.length >= 2) continue;
      if (rawVal === null || rawVal === undefined || typeof rawVal === 'object') continue;
      const val = cleanValue(rawVal);
      if (!val || /^(n\/a|none|null|undefined|-|\[object Object\])$/i.test(val)) continue;
      if (keyNorm === 'weight_kg') {
        out.push({ label: 'Weight', value: val.toLowerCase().includes('kg') ? val : `${val} kg` });
      } else {
        out.push({ label: formatSpecLabel(rawKey), value: val });
      }
    }
  }
  return out;
}

function isJunkAttrValue(val: string): boolean {
  return /^(?:none|other|others\s*\(fill in by yourself\)|n\/?a|null|undefined|-|no|not clothing or textiles|junior)$/i.test(
    cleanValue(val),
  );
}

function titleCaseClean(val: string): string {
  const s = cleanValue(val);
  if (!s) return '';
  if (s === s.toUpperCase() || s === s.toLowerCase()) {
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function extractFactsFromRawAttrDump(oldDesc: string | null | undefined): {
  specs: Array<{ label: string; value: string }>;
  extraFeatures: string[];
  extraMaterials: string[];
  rawGender: string;
} {
  const raw = String(oldDesc ?? '');
  const specs: Array<{ label: string; value: string }> = [];
  const extraFeatures: string[] = [];
  const extraMaterials: string[] = [];
  let rawGender = '';

  if (!raw.trim() || !isRawAttributeDumpStub(raw)) {
    return { specs, extraFeatures, extraMaterials, rawGender };
  }

  for (const line of raw.split(/\r?\n/)) {
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = cleanValue(line.slice(0, colonIdx)).toLowerCase();
    const val = cleanValue(line.slice(colonIdx + 1));
    if (!key || !val) continue;

    if (
      key === 'high-concerned chemical' ||
      key === 'whether full opening' ||
      key === 'with or install professional accessories' ||
      key === 'pattern them' ||
      key === 'age'
    ) {
      continue;
    }

    if (key === 'whether waterproof') {
      if (/^yes$/i.test(val)) {
        extraFeatures.push('waterproof construction');
        specs.push({ label: 'Water Resistance', value: 'Waterproof' });
      }
      continue;
    }

    if (key === 'whether with metal toe cap') {
      if (/^yes$/i.test(val)) {
        extraFeatures.push('protective metal toe cap');
        specs.push({ label: 'Toe Protection', value: 'Metal toe cap' });
      }
      continue;
    }

    if (key === 'gender') {
      if (/^(?:men|women|unisex|boys|girls)$/i.test(val)) {
        rawGender = val;
      }
      continue;
    }

    if (isJunkAttrValue(val)) continue;

    if (key === 'craft of weaving') {
      specs.push({ label: 'Weave / Construction', value: titleCaseClean(val) });
    } else if (key === 'material composition' || key === 'main ingredients of fabric percentage') {
      const cleanMat = titleCaseClean(val);
      specs.push({ label: 'Material Composition', value: cleanMat });
      if (!/synthetic/i.test(cleanMat)) {
        extraMaterials.push(cleanMat.toLowerCase());
      } else {
        extraMaterials.push('synthetic fiber');
      }
    } else if (key === 'fabric type') {
      const mapped = /^rib$/i.test(val) ? 'Ribbed knit' : titleCaseClean(val);
      specs.push({ label: 'Fabric Type', value: mapped });
      if (/polyester/i.test(val)) extraMaterials.push('polyester');
      if (/rib/i.test(val)) extraMaterials.push('ribbed knit fabric');
    } else if (key === 'closure type') {
      const mapped = titleCaseClean(val);
      specs.push({ label: 'Closure', value: mapped });
      if (/pullover|pull on/i.test(val)) extraFeatures.push('easy pull-on / pullover wear');
      if (/single breasted/i.test(val)) extraFeatures.push('single-breasted button closure');
    } else if (key === 'upper fixing method') {
      const lowerVal = val.toLowerCase();
      const mapped =
        lowerVal === 'sticking'
          ? 'Bonded (cemented) upper'
          : lowerVal === 'stitching'
            ? 'Stitched upper construction'
            : lowerVal === 'plugging'
              ? 'Molded plug-in sole construction'
              : titleCaseClean(val);
      specs.push({ label: 'Upper Construction', value: mapped });
    } else if (key === 'heel height') {
      specs.push({ label: 'Heel Height', value: val.replace(/CM/g, 'cm') });
    } else if (key === 'weight') {
      specs.push({ label: 'Listed Weight', value: val.replace(/—/g, '–') });
    } else if (key === 'fit type' || key === 'clothing patterns') {
      specs.push({ label: key === 'fit type' ? 'Fit' : 'Cut / Silhouette', value: titleCaseClean(val) });
    } else if (key === 'style' || key === 'dressing style') {
      const mapped = /^leisure$/i.test(val) ? 'Casual / Leisure' : titleCaseClean(val);
      specs.push({ label: 'Style', value: mapped });
    } else if (key === 'season' || key === 'applicable season') {
      specs.push({ label: 'Season', value: titleCaseClean(val) });
    } else if (key === 'occasion' || key === 'applicable scene') {
      specs.push({ label: 'Occasion', value: titleCaseClean(val) });
    } else if (key === 'release date') {
      specs.push({ label: 'Collection Edition', value: titleCaseClean(val) });
    }
  }

  return { specs, extraFeatures, extraMaterials, rawGender };
}

function extractPreservedFactsFromLegacyStub(oldDesc: string | null | undefined): Array<{ label: string; value: string }> {
  const raw = String(oldDesc ?? '');
  if (!raw.trim() || !isLegacyTemplatePlaceholder(raw)) return [];
  if (isRawAttributeDumpStub(raw)) return extractFactsFromRawAttrDump(raw).specs;
  const preserved: Array<{ label: string; value: string }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.replace(/^\s*[•*-]\s*/, '').trim();
    if (!trimmed) continue;
    const modelMatch = trimmed.match(/^Model:\s*(.+)$/i);
    if (modelMatch && !/^(n\/a|none|null|-)$/i.test(modelMatch[1].trim())) {
      preserved.push({ label: 'Model', value: cleanValue(modelMatch[1]) });
      continue;
    }
    const weightMatch = trimmed.match(/^Weight(?:\s*\(kg\))?:\s*([0-9.]+\s*(?:kg|g)?)$/i);
    if (weightMatch) {
      const val = weightMatch[1].toLowerCase().includes('g') ? weightMatch[1] : `${weightMatch[1]} kg`;
      preserved.push({ label: 'Listed Weight', value: val });
      continue;
    }
    const ratedMatch = trimmed.match(/^Rated current:\s*(.+)$/i);
    if (ratedMatch) {
      preserved.push({ label: 'Rated Current', value: cleanValue(ratedMatch[1]) });
      continue;
    }
    const suitMatch = trimmed.match(/^Suitable for\s+(.+)$/i);
    if (suitMatch) {
      preserved.push({ label: 'Compatibility', value: cleanValue(suitMatch[1]) });
      continue;
    }
    const packMatch = trimmed.match(/^Pack quantity:\s*(.+)$/i);
    if (packMatch) {
      preserved.push({ label: 'Pack Quantity', value: cleanValue(packMatch[1]) });
      continue;
    }
    const boxMatch = trimmed.match(/^Packed by\s+(.+)$/i);
    if (boxMatch) {
      preserved.push({ label: 'Packaging', value: cleanValue(boxMatch[1]) });
    }
  }
  return preserved;
}

type DomainKind =
  | 'electronics'
  | 'apparel'
  | 'footwear'
  | 'beauty'
  | 'home'
  | 'stationery'
  | 'tools'
  | 'auto'
  | 'toys'
  | 'pets'
  | 'accessories'
  | 'general';

function inferCategoryFromTitle(name: string): { label: string; domain: DomainKind } {
  const isWomensItem = /\b(?:women'?s?|ladies|female|mujer|dress|sundress|shirt\s+dress|mini\s+dress|maxi\s+dress|blouse|skirt|bra|lingerie|crop\s+top|corset|camisole)\b/i.test(
    name,
  ) && !/\bmen'?s\b/i.test(name);

  const rules: Array<[RegExp, string, DomainKind]> = [
    [/\b(?:tuya|zigbee|smart\s+(?:curtain\s+)?switch|electric\s+motor|curtain\s+module|circuit\s+breaker|smart\s+plug|relay\s+module)\b/i, 'Smart Home & Electrical', 'electronics'],
    [/\b(?:solar\s+panel|solar\s+cell|power\s+inverter)\b/i, 'Solar, Power & Electrical', 'electronics'],
    [/\b(?:sewing\s+button|buttons?\s+for|beads?|needlework|yarn)\b/i, 'Sewing & Craft Notions', 'general'],
    [/\b(?:wristwatch|wrist\s+watch|watches|smart\s*watch|alarm\s+clock|table\s+clock|clock)\b/i, 'Watches & Timepieces', 'accessories'],
    [/\b(?:sunglasses|eyeglasses|glasses|eyewear|reading\s+glasses|night\s+vision\s+glasses)\b/i, 'Eyewear & Sunglasses', 'accessories'],
    [/\b(?:sneakers?|running\s+shoes?|sports?\s+shoes?|tennis\s+shoes?|cricket\s+shoes?|hiking\s+(?:sport\s+)?shoes?|chef\s+shoes?|work\s+shoes?|canvas\s+shoes?|loafers?|boots?|sandals?|slippers?|slides?|heels?|footwear|walking\s+flats?)\b/i, 'Footwear & Shoes', 'footwear'],
    [/\b(?:polo\s+shirt|t-?shirt|hoodie|sweatshirt|cardigan|jacket|coat|dress|sundress|jeans|trousers|pants|shorts|tracksuit|skirt|sweater|blouse|bra|lingerie|crop\s+top|corset|vest|camisole)\b/i, isWomensItem ? "Women's Clothing" : 'Apparel & Clothing', 'apparel'],
    [/\b(?:curtain|draperies|tiebacks?|bedsheet|duvet|pillowcase|blanket|rug|doormat|tablecloth|placemat|liner|shelf\s+cover|utility\s+hooks?|key\s+hooks?|adhesive\s+hooks?)\b/i, 'Home Decor & Household', 'home'],
    [/\b(?:display\s+book|hole\s+punch|stationery|ballpoint|rollerball|rellerball|fountain\s+pen|calligraphy|notebook|desk\s+tray|geometrical\s+instruments|file\s+folder)\b/i, 'Office & School Stationery', 'stationery'],
    [/\b(?:earbuds?|earphones?|headphones?|headset|speaker|soundbar|subwoofer|woofer|microphone|tws|neckband)\b/i, 'Audio & Headphones', 'electronics'],
    [/\b(?:smartphone|mobile\s+phone|feature\s+phone|keypad\s+phone|landline\s+phone|tablet\s+pc|ipad|small\s+phone|kaduda|cellphone)\b/i, 'Phones & Tablets', 'electronics'],
    [/\b(?:laptop|probook|thinkpad|elitebook|notebook\s+pc|ultrabook|keyboard|mousepad|mouse\s+pad)\b/i, 'Computers & Peripherals', 'electronics'],
    [/\b(?:power\s*bank|charger|charging\s+cable|usb\s+.*cable|extension\s+cable|adapter|battery\s+replacement|replacement\s+battery|batteries)\b/i, 'Power, Cables & Chargers', 'electronics'],
    [/\b(?:car\s+vacuum|battery\s+terminal|car\s+connector|rearview\s+camera|car\s+fan|car\s+charger|headrest|armrest|ashtray|motorcycle|exhaust)\b/i, 'Automotive & Motorcycle Accessories', 'auto'],
    [/\b(?:frying|colander|peeler|slicer|egg\s+cutter|faucet|sink\s+mixer|frother|egg\s+beater|kitchen|cookware|kettle|flask|lunch\s+bag|vacuum\s+bag)\b/i, 'Kitchen & Household Essentials', 'home'],
    [/\b(?:diaper\s+cream|baby\s+cream|wig|lace\s+front|human\s+hair|hair\s+extensions?|hair\s+bundles?|lipstick|lip\s+liner|eyeshadow|eye\s+shadow|gua\s*sha|nail\s+clippers|manicure|pedicure|shaver|hair\s+remover|toothbrush)\b/i, 'Beauty & Personal Care', 'beauty'],
    [/\b(?:handbags?|shoulder\s+bag|crossbody|wallet|belt|backpack|luggage|tote|pouch|fedora|hat|cap|brooch|necklace|bracelet|earrings?|ring|eye\s+mask)\b/i, 'Fashion Accessories & Bags', 'accessories'],
    [/\b(?:pet|dog\s+harness|cat\s+bowl|puppy|kitten)\b/i, 'Pet Supplies', 'pets'],
    [/\b(?:screwdriver|pliers|wire\s+stripping|soldering|heat\s+gun|welder|welding|electrode\s+holder|tool\s+box|toolbox|chain\s+block|gardening\s+tools|pick\s+and\s+hook|repair\s+tools?)\b/i, 'Tools & Hardware', 'tools'],
    [/\b(?:building\s+blocks?|mini\s+figure|rocket\s+launcher|board\s+game|whistle|playset|play\s+set|toy|toys)\b/i, 'Toys & Games', 'toys'],
    [/\b(?:led\s+strip|flashlight|camping\s+light|lantern|lamp)\b/i, 'Lighting & Electrical', 'electronics'],
  ];
  for (const [re, label, domain] of rules) {
    if (re.test(name)) return { label, domain };
  }
  return { label: '', domain: 'general' };
}

function domainFromCategoryText(catText: string): DomainKind {
  const lower = catText.toLowerCase();
  if (/phone|tablet|laptop|ultrabook|audio|headphone|earphone|camera|electronics|computer|gaming|tv|charger|adapter|power bank/i.test(lower)) return 'electronics';
  if (/shoe|sneaker|boot|sandal|slipper|footwear/i.test(lower)) return 'footwear';
  if (/shirt|dress|top|pant|jeans|apparel|clothing|hoodie|jacket|fashion|polo|short/i.test(lower)) return 'apparel';
  if (/beauty|hair|skincare|makeup|grooming|personal care|diaper cream/i.test(lower)) return 'beauty';
  if (/home|kitchen|decor|curtain|bath|furniture|dining|hook/i.test(lower)) return 'home';
  if (/office|stationery|school|paper/i.test(lower)) return 'stationery';
  if (/tool|hardware|industrial|welding|chain block/i.test(lower)) return 'tools';
  if (/auto|car|vehicle|motorcycle/i.test(lower)) return 'auto';
  if (/toy|game|baby|kids|playset/i.test(lower)) return 'toys';
  if (/pet|dog|cat/i.test(lower)) return 'pets';
  if (/watch|bag|jewelry|eyewear|belt|accessory|wallet/i.test(lower)) return 'accessories';
  return 'general';
}

function resolveCategoryChoice(
  metaLabel: string,
  titleGuess: { label: string; domain: DomainKind },
  name: string,
): { label: string; domain: DomainKind } {
  const metaDomain = domainFromCategoryText(metaLabel);
  if (
    titleGuess.label &&
    titleGuess.domain !== 'general' &&
    metaDomain !== 'general' &&
    metaDomain !== titleGuess.domain
  ) {
    return titleGuess;
  }
  const metaIsMens = /\bmen'?s\b/i.test(metaLabel) && !/\bwomen'?s\b/i.test(metaLabel);
  const metaIsWomens = /\bwomen'?s\b/i.test(metaLabel) && !/\bmen'?s\b/i.test(metaLabel);
  const titleIsWomens =
    /\b(?:women'?s?|ladies|female|mujer|dress|sundress|shirt\s+dress|mini\s+dress|maxi\s+dress|blouse|skirt|camisole|corset)\b/i.test(
      name,
    ) && !/\bmen'?s\b/i.test(name);
  const titleIsMens = /\bmen'?s\b/i.test(name) && !/\b(?:women'?s?|ladies|female)\b/i.test(name);
  if ((metaIsMens && titleIsWomens) || (metaIsWomens && titleIsMens)) {
    return {
      label: titleGuess.label || (titleIsWomens ? "Women's Clothing" : "Men's Clothing"),
      domain: titleGuess.domain !== 'general' ? titleGuess.domain : metaDomain,
    };
  }
  return {
    label: metaLabel,
    domain: titleGuess.domain !== 'general' ? titleGuess.domain : metaDomain,
  };
}

function extractCleanCategory(meta: Record<string, any>, name: string): { label: string; domain: DomainKind } {
  const titleGuess = inferCategoryFromTitle(name);

  if (Array.isArray(meta.category_path)) {
    const parts = meta.category_path.map((s) => cleanValue(s)).filter((s) => isHumanCategory(s));
    if (parts.length >= 2) {
      return resolveCategoryChoice(`${parts[parts.length - 2]} — ${parts[parts.length - 1]}`, titleGuess, name);
    }
    if (parts.length === 1) {
      return resolveCategoryChoice(parts[0], titleGuess, name);
    }
  } else {
    const rawPath = cleanValue(meta.category_path);
    if (rawPath) {
      const parts = rawPath
        .split('>')
        .map((s) => cleanValue(s))
        .filter((s) => isHumanCategory(s));
      if (parts.length >= 2) {
        const label = `${parts[parts.length - 2]} — ${parts[parts.length - 1]}`;
        return resolveCategoryChoice(label, titleGuess, name);
      }
      if (parts.length === 1) {
        return resolveCategoryChoice(parts[0], titleGuess, name);
      }
    }
  }

  const cat = cleanValue(meta.category);
  const pcat = cleanValue(meta.parent_category);
  if (isHumanCategory(cat) && isHumanCategory(pcat) && cat.toLowerCase() !== pcat.toLowerCase()) {
    const label = `${pcat} — ${cat}`;
    return resolveCategoryChoice(label, titleGuess, name);
  }
  if (isHumanCategory(cat)) {
    return resolveCategoryChoice(cat, titleGuess, name);
  }
  if (isHumanCategory(pcat)) {
    return resolveCategoryChoice(pcat, titleGuess, name);
  }
  return titleGuess;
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
    if (unique.length === 1) return unique[0];
    if (unique.length >= 2 && unique.length <= 5) return unique.join(', ');
    if (unique.length > 5) return `${unique[0]} to ${unique[unique.length - 1]} (${unique.length} size options)`;
  }

  const variants = Array.isArray(meta.variants) ? meta.variants : [];
  for (const group of variants) {
    if (!group || !group.name || !Array.isArray(group.options)) continue;
    const opts = group.options.map((o: any) => cleanValue(o?.label)).filter(Boolean);
    const unique = Array.from(new Set(opts));
    if (unique.length === 1) return `${cleanValue(group.name)}: ${unique[0]}`;
    if (unique.length >= 2 && unique.length <= 5) return `${cleanValue(group.name)}: ${unique.join(', ')}`;
    if (unique.length > 5) return `${cleanValue(group.name)}: ${unique.slice(0, 4).join(', ')} and more`;
  }
  return '';
}

const MATERIAL_GROUPS: Array<{ key: string; patterns: Array<[RegExp, string]> }> = [
  {
    key: 'leather',
    patterns: [
      [/\bgenuine\s+(?:cowhide\s+)?leather\b|\bnatural\s+.*leather\b/i, 'genuine leather'],
      [/\bpu\s+leather\b|\bfaux\s+leather\b|\bsynthetic\s+leather\b|\bpu\b/i, 'PU leatherette'],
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
      [/\bsteel\s+toe\b/i, 'steel-toe reinforcement'],
      [/\balumin(?:um|ium)\b/i, 'aluminum'],
      [/\btitanium\b/i, 'titanium'],
      [/\bbrass\b/i, 'brass'],
      [/\bcopper\b/i, 'copper'],
      [/\balloy\b/i, 'metal alloy'],
      [/\bmetal\b/i, 'metal'],
    ],
  },
  { key: 'suede', patterns: [[/\bsuede\b/i, 'suede finish']] },
  { key: 'lace', patterns: [[/\blace\s+patchwork\b|\blace\s+trim\b/i, 'lace patchwork detailing']] },
  { key: 'faux_fur', patterns: [[/\bfaux\s+fur\b/i, 'faux fur trim']] },
  { key: 'faux_pearl', patterns: [[/\bfaux\s+pearl\b/i, 'faux pearl accents']] },
  { key: 'satin', patterns: [[/\bsatin\b/i, 'satin ribbon weave']] },
  { key: 'velvet', patterns: [[/\bvelvet\b/i, 'velvet touch']] },
  { key: 'chenille', patterns: [[/\bchenille\b/i, 'chenille fabric']] },
  { key: 'jacquard', patterns: [[/\bjacquard\b/i, 'jacquard weave']] },
  { key: 'canvas', patterns: [[/\bcanvas\b/i, 'canvas fabric']] },
  { key: 'denim', patterns: [[/\bdenim\b/i, 'denim fabric']] },
  { key: 'knit', patterns: [[/\bknit(?:ted)?\b/i, 'knitted fabric']] },
  { key: 'mesh', patterns: [[/\bmesh\b/i, 'breathable mesh']] },
  { key: 'plush', patterns: [[/\bplush\b/i, 'soft plush lining']] },
  { key: 'nylon', patterns: [[/\bnylon\b/i, 'nylon']] },
  { key: 'polyester', patterns: [[/\bpolyester\b/i, 'polyester']] },
  { key: 'silicone', patterns: [[/\bsilicone\b/i, 'silicone']] },
  { key: 'eva', patterns: [[/\beva\b/i, 'EVA foam']] },
  { key: 'rubber', patterns: [[/\brubber\b/i, 'rubber']] },
  { key: 'ceramic', patterns: [[/\bceramic\b/i, 'ceramic']] },
  { key: 'glass', patterns: [[/\bglass\b/i, 'glass']] },
  { key: 'wood', patterns: [[/\bbamboo\b/i, 'bamboo'], [/\bwood(?:en)?\b/i, 'wood']] },
  { key: 'plastic', patterns: [[/\babs\s+plastic\b/i, 'ABS plastic'], [/\bplastic\b/i, 'lightweight plastic']] },
  { key: 'rhinestone', patterns: [[/\brhinestone\b/i, 'rhinestone detailing']] },
  { key: 'crystal', patterns: [[/\bcrystal\b/i, 'crystal detailing']] },
  { key: 'human_hair', patterns: [[/\bvirgin\s+hair\b|\b100%\s*human\s+hair\b|\bhuman\s+hair\b/i, 'human hair strands']] },
];

const FEATURE_PATTERNS: Array<[RegExp, string]> = [
  [/\bwaterproof\b/i, 'waterproof construction'],
  [/\bwater[- ]resistant\b|\bsplash[- ]resistant\b/i, 'water-resistant surface'],
  [/\bmoisture[- ]proof\b/i, 'moisture-resistant closure'],
  [/\bwindproof\b/i, 'windproof build'],
  [/\bbreathable\b/i, 'breathable ventilation'],
  [/\blightweight\b/i, 'lightweight feel'],
  [/\b(?:non|anti)[- ]?slip\b/i, 'non-slip traction/grip'],
  [/\banti[- ]?smash\b/i, 'anti-smash toe guard'],
  [/\b(?:stab|puncture)[- ]?resistant\b/i, 'puncture-resistant sole'],
  [/\b(?:1000v|vde)\b.*\binsulated\b|\binsulated\b.*\b(?:1000v|vde|pliers|screwdriver)\b/i, 'high-voltage insulated grip'],
  [/\bthermal\b|\binsulated\s+(?:lunch|bag|flask|cup|bottle|sleeve)\b/i, 'thermal insulation'],
  [/\bwashable\b|\breusable\b/i, 'washable and reusable upkeep'],
  [/\badjustable\b/i, 'adjustable sizing or settings'],
  [/\btelescopic\b/i, 'telescopic extendable length'],
  [/\bno[- ]?drill\b/i, 'no-drill tension mounting'],
  [/\bfoldable\b|\bcollapsible\b/i, 'foldable space-saving structure'],
  [/\bretractable\b/i, 'retractable cable or mechanism'],
  [/\bmagnetic\b/i, 'magnetic bit retention'],
  [/\bprecision\b/i, 'precision-machined tips'],
  [/\bwire\s+stripping\b/i, 'integrated wire-stripping function'],
  [/\bportable\b/i, 'portable compact profile'],
  [/\brechargeable\b/i, 'rechargeable battery convenience'],
  [/\bwireless\b/i, 'cord-free wireless operation'],
  [/\bbluetooth(?:\s*\d+(?:\.\d+)?)?\b/i, 'Bluetooth wireless pairing'],
  [/\b(?:active\s+)?noise\s+cancell?ing\b|\bnoise\s+isolating\b|\benc\b|\banc\b/i, 'noise reduction audio'],
  [/\bhifi\b|\bstereo\b/i, 'stereo audio output'],
  [/\bear[- ]?mounted\b|\bear\s+clip\b/i, 'secure ear-mounted fit'],
  [/\b(?:2|dual|3|tripp?le|4|quad)\s*sim\b/i, 'multi-SIM standby support'],
  [/\bfm\s+radio\b/i, 'built-in FM radio receiver'],
  [/\bbright\s+torch\b|\btorch\b|\bflashlight\b/i, 'integrated LED torchlight'],
  [/\bcamera\b/i, 'integrated camera'],
  [/\bquick[- ]?release\b/i, 'quick-release clamping mechanism'],
  [/\bflexible\b/i, 'flexible bend-tolerant panel profile'],
  [/\bamorphous\s+silicon\b/i, 'amorphous silicon solar cells'],
  [/\balexa\b|\bgoogle\s+home\b|\bvoice\s+control\b/i, 'smart voice assistant integration'],
  [/\bwi-?fi\b|\bzigbee\b/i, 'wireless smart-home connectivity'],
  [/\bluminous\b|\bled\s+(?:light|fill|display|power|strip)\b|\bled\b/i, 'LED illumination/display'],
  [/\bnight\s+vision\b/i, 'night-vision visibility support'],
  [/\bpolarized\b/i, 'polarized glare-cutting lenses'],
  [/\buv400\b/i, 'UV400 protective lenses'],
  [/\banti[- ]?glare\b|\banti[- ]?reflective\b/i, 'anti-glare lens coating'],
  [/\brimless\b|\bframeless\b/i, 'rimless low-profile frame'],
  [/\bclip[- ]?on\b/i, 'clip-on attachment'],
  [/\belevated\b|\binclined\b/i, 'ergonomic angled elevation'],
  [/\bsingle[- ]breasted\b/i, 'single-breasted button closure'],
  [/\btwo[- ]piece\b|\b2[- ]piece\b/i, 'coordinated two-piece styling'],
  [/\bzipper\b/i, 'secure zipper closure'],
  [/\bvelcro\b|\bhook\s+and\s+loop\b/i, 'quick hook-and-loop strap'],
  [/\bslip[- ]on\b/i, 'easy slip-on entry'],
  [/\btouch\s+control\b/i, 'touch control operation'],
  [/\bwith\s+mic(?:rophone)?\b|\bbuilt[- ]?in\s+mic/i, 'built-in microphone for calls'],
  [/\bbacklight\b/i, 'backlit readability'],
  [/\b(?:anti[- ]?oil|oil[- ]?proof)\b/i, 'oil-resistant surface'],
  [/\bnon[- ]adhesive\b/i, 'residue-free non-adhesive placement'],
  [/\bshading\b|\bblackout\b/i, 'light-blocking blackout weave'],
  [/\balcohol[- ]?free\b/i, 'alcohol-free gentle formula'],
  [/\bno\s+weft\b/i, 'weft-free bulk braiding strands'],
  [/\bbody\s+wave\b/i, 'natural body-wave texture'],
  [/\bglueless\b/i, 'glueless easy-wear cap'],
  [/\b(?:quick[- ]?dry(?:ing)?)\b/i, 'quick-drying fabric finish'],
  [/\b(?:40\s*pockets?|multi[- ]?layer|3\s*layers?|multi[- ]?function)\b/i, 'multi-compartment organization'],
  [/\b(?:fast[- ]?charg(?:e|ing)|supercharge|flashcharge|turbo\s+charg(?:e|ing))\b/i, 'fast-charging support'],
  [/\b5g\b/i, '5G network connectivity'],
  [/\bnfc\b/i, 'NFC connectivity'],
  [/\b(?:self[- ]?adhesive|screw[- ]?free|no[- ]?nails?)\b/i, 'tool-free self-adhesive mounting'],
  [/\bbutton[- ]?front\b/i, 'button-front closure'],
];

const STYLE_PATTERNS: Array<[RegExp, string]> = [
  [/\bmodern\b|\bcontemporary\b/i, 'modern clean-lined aesthetic'],
  [/\bvintage\b|\bretro\b|\bclassic\b/i, 'classic vintage-inspired look'],
  [/\bluxury\b|\belegant\b|\bchic\b/i, 'refined statement finish'],
  [/\bstudded\b|\bdeep\s+v\b|\bcorset\b|\bstreetwear\b/i, 'bold fashion-forward silhouette'],
  [/\bheart\b/i, 'decorative heart-shaped motif'],
  [/\bsporty\b|\bathletic\b|\btactical\b/i, 'active utility-driven silhouette'],
  [/\bcasual\b|\bminimalist\b|\bplain\b/i, 'versatile everyday look'],
  [/\bcartoon\b|\bcute\b|\bkawaii\b/i, 'playful themed look'],
  [/\bbuckle\b|\btiebacks?\b/i, 'decorative tieback buckle profile'],
  [/\bultra\s*slim\b|\bslim\b|\bcompact\b|\bsmall\s+phone\b/i, 'sleek compact form factor'],
  [/\bergonomic\b|\bthick[- ]?soled\b|\bheavy[- ]?duty\b/i, 'supportive practical build'],
];

const COLOR_WORDS = [
  'Black', 'White', 'Blue', 'Navy', 'Red', 'Green', 'Brown', 'Coffee', 'Cream',
  'Beige', 'Gray', 'Grey', 'Silver', 'Gold', 'Rose Gold', 'Pink', 'Purple', 'Yellow', 'Orange',
];

const USE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:pet|dog|cat|puppy|kitten)\b/i, 'pet care and daily feeding or comfort'],
  [/\b(?:toothbrush|oral\s+care|teeth\s+cleaning)\b/i, 'daily oral care and hygiene routines'],
  [/\b(?:tuya|zigbee|smart\s+(?:curtain\s+)?switch|curtain\s+module|electric\s+motor|alexa|google\s+home)\b/i, 'smart home automation and motorized appliance control'],
  [/\b(?:solar\s+panel|solar\s+cell)\b/i, 'portable solar charging, outdoor setups, and low-voltage lighting or fans'],
  [/\b(?:braiding|wig|wigs|lace\s+front|human\s+hair|hair\s+extensions?|hair\s+bundles?)\b/i, 'hair braiding, protective styling, and custom salon looks'],
  [/\b(?:manicure|pedicure|nail|skincare|skin\s+care|gua\s*sha|facial|makeup|eyeshadow|eye\s*shadow|lipstick|mascara|foundation|hair\s+remover|shaver|salon|beauty|cosmetic|diaper\s+cream|baby\s+cream)\b/i, 'personal beauty, skin, and daily care routines'],
  [/\b(?:board\s+game|spinner|classroom)\b/i, 'classroom activities, games, and group play'],
  [/\b(?:stationery|display\s+book|hole\s+punch|desk\s+tray|notebook|ballpoint|rollerball|rellerball|calligraphy|geometrical\s+instruments|pockets)\b/i, 'school, study, document filing, and desk organization'],
  [/\b(?:sewing\s+button|needlework|buttons?\s+for)\b/i, 'garment sewing, tailoring, and clothing closures'],
  [/\b(?:screwdriver|pliers|wire\s+stripping|diy|sewing|handmade|craft|jewelry\s+making|repair|hardware|wiring|embroidery|hand\s+tools?|power\s+tools?|soldering|heat\s+gun|welder|welding|electrode\s+holder|chain\s+block|epoxy)\b/i, 'crafts, precision repairs, workshop, and hardware tasks'],
  [/\b(?:building\s+blocks?|mini\s+figure|action\s+figure|playset|play\s+set|toy|toys|puzzle|blind\s+box|game)\b/i, 'everyday play, display collecting, and gifting'],
  [/\b(?:turntable|vinyl|instrument|guitar|piano|microphone|studio|dj)\b/i, 'audio maintenance, music gear, and performance setups'],
  [/\b(?:car|auto|vehicle|motorcycle|dashboard|cigarette\s+lighter|armrest|rearview|battery\s+terminal)\b/i, 'in-vehicle convenience and automotive use'],
  [/\b(?:running|jogging|sports?|athletic|gym|fitness|training|basketball|workout)\b/i, 'sports, workouts, and active daily movement'],
  [/\b(?:slippers?|indoor\s+outdoor|house\s+shoes?)\b/i, 'relaxed indoor lounging and light outdoor steps'],
  [/\b(?:curtain|draperies|tiebacks?|privacy\s+curtain|shower\s+curtain|blackout|tension\s+rod)\b/i, 'home interiors, window dressing, and everyday household comfort'],
  [/\b(?:living\s+room|bedroom|dining|home\s+decor|closet|cabinet|kitchen|cooking|baking|lighter|frother|colander|household|bathroom|hooks?|hanger|organizer)\b/i, 'everyday kitchen, bathroom, and household organization'],
  [/\b(?:outdoor|camping|hiking|fishing|cycling|tactical|travel|luggage|suitcase)\b/i, 'outdoor activities, commuting, and travel'],
  [/\b(?:selfie|tripod|cellphone|smartphone|feature\s+phone|small\s+phone|kaduda|gaming|esports|pc|laptop|tablet|phone|tv|power\s*bank|charger|inverter|battery|earphones?|earbuds?|headphones?)\b/i, 'mobile devices, everyday communication, and electronics setups'],
  [/\b(?:storage\s+box|container|organizer|holder)\b/i, 'tidy storage and everyday organization'],
  [/\b(?:polo\s+shirt|crop\s+top|corset|vest|casual|daily|everyday|streetwear|leisure|hooded|sweatshirt|t-?shirt|sneakers|shoes|handbags?)\b/i, 'casual daily wear, outings, and effortless outfit pairing'],
  [/\b(?:business|office|formal|workwear|duty)\b/i, 'work, office, and smart-casual settings'],
  [/\b(?:gift|gifts|present)\b/i, 'personal use and thoughtful gifting'],
  [/\b(?:party|wedding|vintage|y2k|fashion|club)\b/i, 'coordinated styling and special occasions'],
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

function extractColors(name: string): string[] {
  const found: string[] = [];
  for (const c of COLOR_WORDS) {
    const re = new RegExp(`\\b${c.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (re.test(name)) found.push(c);
  }
  return uniqueOrdered(found);
}

function extractAudience(name: string, cleanCategory: string, rawGender = ''): string {
  const lower = name.toLowerCase();
  const isCraftAccessory = /\b(?:buttons?|beads?|sewing|needlework|handmade|dolls?|diy)\b/i.test(lower);
  if (isCraftAccessory) return '';
  const hasMen = /\b(?:men'?s?|male)\b/i.test(lower);
  const hasWomen = /\b(?:women'?s?|ladies|female|mujer|dress|sundress|blouse|skirt|camisole)\b/i.test(lower);
  if (/\bunisex\b/i.test(lower) || (hasMen && hasWomen)) return 'Unisex design suitable for both men and women';
  if (hasMen) return 'Tailored for men';
  if (hasWomen) return 'Styled for women';
  if (/\b(?:kids?|children'?s?|boys?|girls?)\b/i.test(lower)) return 'Sized and styled for children';
  if (/\b(?:newborn|baby|infant|toddler)\b/i.test(lower)) return 'Designed for babies and toddlers';
  if (/\bkid'?s\s+fashion\b/i.test(cleanCategory)) return 'Styled for kids';
  if (/^men$/i.test(rawGender)) return 'Tailored for men';
  if (/^women$/i.test(rawGender)) return 'Styled for women';
  if (/^unisex$/i.test(rawGender)) return 'Unisex design suitable for both men and women';
  return '';
}

function extractSpecsAndDimensions(name: string, cleanCategory = ''): string[] {
  const specs: string[] = [];
  const ageMatch = name.match(/\b(\d+\s*[-–to]+\s*\d+\s*(?:years?|yrs?|months?|mos?))\b/i);
  if (ageMatch) specs.push(`Age sizing: ${ageMatch[1].replace(/\s+/g, ' ')}`);

  const packMatch = name.match(/\b(\d+(?:\/\d+)?\s*(?:pcs?|pieces?|pack|pairs?|sets?))\b/i);
  if (packMatch) specs.push(`Quantity: ${packMatch[1].replace(/\s+/g, ' ')}`);

  const multiInOneMatch = name.match(/\b(\d+(?:\/\d+)?\s*(?:-?\s*in\s*-?\s*1))\b/i);
  if (multiInOneMatch) specs.push(`Configuration: ${multiInOneMatch[1].replace(/\s+/g, '-')}`);

  const sizeRangeMatch = name.match(/\b((?:XXS|XS|S|M|L|XL|XXL|2XL|3XL)\s*[-–to]+\s*(?:XS|S|M|L|XL|XXL|2XL|3XL))\b/);
  if (sizeRangeMatch) specs.push(`Size range: ${sizeRangeMatch[1]}`);

  const a4Match = name.match(/\b(A[345])\b/);
  if (a4Match) specs.push(`Paper/format size: ${a4Match[1]}`);

  const hairLenMatch = name.match(/\b(\d{1,2}\s*(?:''|")\s*[-–to]+\s*\d{1,2}\s*(?:''|"))\b/);
  if (hairLenMatch) specs.push(`Length range: ${hairLenMatch[1].replace(/''/g, '"').replace(/\s+/g, '')}`);

  const displayInchMatch = name.match(/(?:^|[^\d.])(\d{1,2}(?:\.\d{1,2})?)\s*(?:''|"|-?\s*inch(?:es)?\b)/i);
  if (displayInchMatch && !hairLenMatch) {
    const isDisplay = /\b(?:tv|qled|oled|amoled|poled|smart\s+tv|monitor|display|screen|tablet|ipad|phone|smartphone|mobile|laptop|probook|thinkpad|elitebook|notebook)\b/i.test(`${name} ${cleanCategory}`);
    specs.push(`${isDisplay ? 'Screen/display size' : 'Listed size'}: ${displayInchMatch[1]}-inch`);
  }

  const refreshPanelMatch = name.match(/\b((?:60|90|120|144|165)Hz(?:\s+(?:AMOLED|POLED|OLED|IPS|LCD|HD|FHD|1\.5K))?|(?:AMOLED|POLED|OLED|Super\s+AMOLED)(?:\s+\d{2,3}Hz)?)\b/i);
  if (refreshPanelMatch) specs.push(`Display panel: ${cleanValue(refreshPanelMatch[1])}`);

  const camMatch = name.match(/\b(\d{2,3}(?:\.\d)?\s*MP(?:\s*\+\s*\d{1,2}\s*MP)*)\b/i);
  if (camMatch) specs.push(`Camera: ${camMatch[1].replace(/\s+/g, '')}`);

  const chipsetMatch = name.match(
    /\b((?:Snapdragon|MediaTek\s+Dimensity|Dimensity|Helio|Exynos)\s+(?:\d{3,4}[A-Za-z0-9+.-]*(?:\s+(?:Gen\s*\d+|Ultra|Pro|Plus|Max)){0,2}|[A-Z]\d{2,4})|Octa[- ]Core)\b/i,
  );
  if (chipsetMatch) specs.push(`Processor: ${cleanValue(chipsetMatch[1])}`);

  const osMatch = name.match(/\b(Android\s+\d{2}(?:\.\d)?|iOS\s+\d{2}(?:\.\d)?)\b/i);
  if (osMatch) specs.push(`Operating system: ${cleanValue(osMatch[1])}`);

  const warrantyMatch = name.match(/\b(\d+\s*(?:Years?|Yrs?|Months?)\s+Warranty)\b/i);
  if (warrantyMatch) {
    const wFormatted = cleanValue(warrantyMatch[1]).replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    specs.push(`Warranty: ${wFormatted}`);
  }

  const dimMatches = Array.from(
    name.matchAll(
      /(?:^|[^\d.,/A-Za-z])((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*[-–/x×*]\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?){0,2}\s*(?:ml|l|litre|litres|kg|g|gb|tb|mah|wh|kva|w|watts?|v|amperes?|amps?|a|bar|mm|cm|meters?|m|inch|inches|ft|feet))\b/gi,
    ),
  )
    .map((m) =>
      m[1]
        .replace(/\s*([-–/x×*])\s*/g, '$1')
        .replace(/\s+(?=(?:ml|l|kg|g|gb|tb|mah|wh|kva|w|v|a|mm|cm|m)\b)/gi, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((v) => !/^[2-6]G$/i.test(v))
    .filter((v, idx, arr) => arr.indexOf(v) === idx);

  if (dimMatches.length > 0 && !ageMatch) {
    specs.push(`Listed specs/ratings: ${dimMatches.slice(0, 5).join(', ')}`);
  }

  const btMatch = name.match(/\bbluetooth\s*(\d+(?:\.\d+)?)\b/i);
  if (btMatch) specs.push(`Bluetooth version ${btMatch[1]}`);

  const usbMatch = name.match(/\b(USB\s*3\.\d|USB[- ]C|Type[- ]C)\b/i);
  if (usbMatch) specs.push(`${usbMatch[1].replace(/\s+/g, ' ')} connector`);

  const cpuMatch = name.match(/\b(Core\s*i[3579]|Ryzen\s*[3579]|Celeron|Pentium)\b/i);
  if (cpuMatch) specs.push(`Processor: ${cpuMatch[1].replace(/\s+/g, ' ')}`);

  return uniqueOrdered(specs);
}

function careGuidanceByDomain(domain: DomainKind, features: string[]): string {
  if (features.some((f) => /washable|reusable/i.test(f))) {
    return 'Washable and reusable design allows straightforward routine cleaning between uses.';
  }
  switch (domain) {
    case 'electronics':
    case 'auto':
      return 'Verify device port, voltage, or model compatibility before ordering and store in a dry place.';
    case 'apparel':
    case 'footwear':
      return 'Check listed sizing and colour details before checkout; gentle cleaning helps preserve finish.';
    case 'beauty':
      return 'Confirm listed length, shade, or texture option before ordering and store neatly between uses.';
    case 'home':
      return 'Confirm listed measurements against your space before checkout and wipe or clean gently as suited to the fabric.';
    case 'tools':
      return 'Select the correct bit or size for the task, keep tips dry, and store neatly after use.';
    case 'accessories':
      return 'Wipe clean with a soft dry cloth and store away from sharp objects to keep the finish tidy.';
    default:
      return 'Confirm your preferred variant, size, or quantity option before checkout and store cleanly when not in use.';
  }
}

export function buildAccurateProductDescription(product: ProductRow): string {
  const rawName = cleanValue(product.name);
  const isUrlTitle = /^https?:\/\//i.test(rawName);
  const name = isUrlTitle ? 'Catalogue product listing' : rawName;
  const meta = product.metadata && typeof product.metadata === 'object' ? product.metadata : {};
  const { label: cleanCategory, domain } = extractCleanCategory(meta, name);
  const brand = cleanValue(meta.brand || meta.specifications?.brand);
  const model = cleanValue(meta.model || meta.specifications?.model);
  const condition = cleanValue(meta.condition);
  const variantsSummary = extractVariantsSummary(meta);

  const rawAttrFacts = isUrlTitle ? { specs: [], extraFeatures: [], extraMaterials: [], rawGender: '' } : extractFactsFromRawAttrDump(product.description);
  const materials = isUrlTitle ? [] : uniqueOrdered([...extractMaterials(name), ...rawAttrFacts.extraMaterials]);
  const features = isUrlTitle
    ? []
    : uniqueOrdered([
        ...FEATURE_PATTERNS.filter(([re]) => re.test(name)).map(([, label]) => label),
        ...rawAttrFacts.extraFeatures,
      ]);
  const styles = isUrlTitle
    ? []
    : uniqueOrdered(STYLE_PATTERNS.filter(([re]) => re.test(name)).map(([, label]) => label));
  const colors = isUrlTitle ? [] : extractColors(name);
  const audience = isUrlTitle ? '' : extractAudience(name, cleanCategory, rawAttrFacts.rawGender);
  const titleSpecs = isUrlTitle ? [] : extractSpecsAndDimensions(name, cleanCategory);
  const useMatch = isUrlTitle ? undefined : USE_PATTERNS.find(([re]) => re.test(name));
  const compatMatch = isUrlTitle ? null : name.match(/\bfor\s+([A-Za-z0-9+/&\s-]{3,42}?)(?:,|\||$)/i);
  const explicitMetaSpecs = extractExplicitSpecs(meta);
  const legacyStubFacts = extractPreservedFactsFromLegacyStub(product.description);

  // Opening overview sentence (customer-friendly & clean in 4-line teaser + QuickView)
  let introTitle = name.replace(/\.+$/, '');
  if (isUsableBrand(brand) && !introTitle.toLowerCase().includes(brand.toLowerCase())) {
    introTitle = `${introTitle} by ${brand}`;
  }
  const overviewParts: string[] = [introTitle];
  if (cleanCategory) {
    overviewParts.push(`listed under ${cleanCategory}`);
  }
  if (useMatch) {
    overviewParts.push(`suited for ${useMatch[1]}`);
  }
  const overview = `${overviewParts.join(', ')}.`;

  const keyFeatureBullets: string[] = [];

  // 1. Design & Visuals
  const designBits: string[] = [];
  if (styles.length > 0) designBits.push(styles.slice(0, 2).join(' with '));
  if (colors.length > 0) designBits.push(`${colors.slice(0, 3).join('/')} finish`);
  if (designBits.length > 0) {
    keyFeatureBullets.push(`**Design & Visuals:** Features a ${designBits.join(' in a ')} as shown in the listing.`);
  } else {
    const catPhrase = cleanCategory ? `the ${cleanCategory} range` : 'practical daily use';
    keyFeatureBullets.push(`**Design & Build:** Purpose-built silhouette tailored for ${catPhrase}.`);
  }

  // 2. Materials & Craftsmanship
  if (materials.length > 0) {
    keyFeatureBullets.push(
      `**Materials & Finish:** Crafted with ${materials.slice(0, 3).join(', ')} for a clean, tactile finish.`,
    );
  } else {
    keyFeatureBullets.push(
      `**Construction & Presentation:** Neatly finished to match the proportions and details pictured in the product gallery.`,
    );
  }

  // 3. Functional Highlights
  if (features.length > 0) {
    keyFeatureBullets.push(`**Key Functional Details:** Incorporates ${features.slice(0, 6).join(', ')}.`);
  } else {
    keyFeatureBullets.push(
      `**Everyday Utility:** Straightforward functional layout focused on dependable day-to-day performance.`,
    );
  }

  // 4. Sizing / Capacity / Technical Specs
  if (titleSpecs.length > 0) {
    keyFeatureBullets.push(`**Sizing & Listed Specs:** ${titleSpecs.join('; ')}.`);
  } else if (variantsSummary) {
    keyFeatureBullets.push(`**Sizing & Selection:** Offered in ${variantsSummary}.`);
  } else {
    keyFeatureBullets.push(
      `**Form Factor:** Balanced, easy-to-store format suited for regular handling and storage.`,
    );
  }

  // 5. Intended Use & Versatility
  if (useMatch) {
    keyFeatureBullets.push(`**Intended Use:** Well suited for ${useMatch[1]}.`);
  } else {
    keyFeatureBullets.push(
      `**Versatile Application:** Adapts easily across home, work, or on-the-go routines.`,
    );
  }

  // 6. Audience / Fit / Compatibility
  const cleanCompat =
    compatMatch &&
    domain !== 'beauty' &&
    !/\b(?:men|women|kids|sale|gift|diy|braiding|spring|summer|fall|autumn|winter|daily|everyday|casual|office|party|wedding|travel|outdoor|irritated|sensitive|dry|oily|all\s+skin)\b/i.test(
      compatMatch[1],
    )
      ? cleanValue(compatMatch[1])
      : '';
  if (audience && cleanCompat) {
    keyFeatureBullets.push(`**Fit & Compatibility:** ${audience}; intended for ${cleanCompat}.`);
  } else if (audience) {
    keyFeatureBullets.push(`**Fit & Audience:** ${audience}.`);
  } else if (cleanCompat) {
    keyFeatureBullets.push(`**Compatibility:** Configured for use with ${cleanCompat}.`);
  } else {
    keyFeatureBullets.push(
      `**Everyday Readiness:** Ready to pair cleanly with standard setups and accessories in this category.`,
    );
  }

  // 7. Care, Setup & Handling
  keyFeatureBullets.push(`**Care & Handling:** ${careGuidanceByDomain(domain, features)}`);

  // Specifications section (adds 3–5 concise spec bullets -> total 10–12 bullets per product!)
  const specBullets: string[] = [];
  if (isUsableBrand(brand)) specBullets.push(`**Brand:** ${brand}`);
  if (model) specBullets.push(`**Model:** ${model}`);
  if (cleanCategory) specBullets.push(`**Category:** ${cleanCategory}`);
  if (variantsSummary) specBullets.push(`**Available Options:** ${variantsSummary}`);

  for (const item of [...explicitMetaSpecs, ...legacyStubFacts]) {
    const labelKey = item.label.toLowerCase();
    const isDupWeight = labelKey.includes('weight') && specBullets.some((b) => /\bweight/i.test(b));
    if (!isDupWeight && !specBullets.some((b) => b.toLowerCase().includes(labelKey))) {
      specBullets.push(`**${item.label}:** ${item.value}`);
    }
  }

  const normalizedCond = /\b(?:refurbished|renewed)\b/i.test(name)
    ? 'Refurbished'
    : condition && /^(?:new|used|refurbished|open box)$/i.test(condition)
      ? condition
      : 'New';
  specBullets.push(`**Condition:** ${normalizedCond}`);

  if (product.sku) {
    specBullets.push(`**Catalogue Reference:** ${cleanValue(product.sku)}`);
  }

  const lines: string[] = [
    overview,
    '',
    'Key Features',
    ...uniqueOrdered(keyFeatureBullets).map((b) => `• ${b}`),
    '',
    'Specifications',
    ...uniqueOrdered(specBullets).map((b) => `• ${b}`),
  ];

  return lines.join('\n');
}

async function run() {
  const rawArgs: string[] = process.argv.slice(2);
  const args = new Set(rawArgs);
  const apply = args.has('--apply');
  const sampleMode = args.has('--sample');
  const allTenants = args.has('--all-tenants');
  const slugArg = rawArgs.find((a: string) => a.startsWith('--slug='))?.split('=')[1]?.trim().toLowerCase() || '';
  const batchArg = Number(rawArgs.find((a: string) => a.startsWith('--batch='))?.split('=')[1] || 250);
  const batchSize = Number.isInteger(batchArg) && batchArg >= 1 && batchArg <= 500 ? batchArg : 250;

  if (!hasDatabaseConfig()) {
    console.error(
      'Database connection not configured. Set DATABASE_URL, POSTGRES_URL, or NEON_DATABASE_URL.',
    );
    process.exit(1);
  }

  const sql = getDb();
  const tenants = allTenants
    ? await sql`SELECT id, name, slug FROM public.tenants ORDER BY created_at ASC`
    : slugArg
      ? await sql`SELECT id, name, slug FROM public.tenants WHERE lower(slug) = ${slugArg} LIMIT 1`
      : await sql`SELECT id, name, slug FROM public.tenants WHERE lower(slug) LIKE '%kingsley%' OR lower(name) LIKE '%kingsley%' ORDER BY created_at ASC LIMIT 1`;

  if (!tenants.length) {
    console.error('Could not find matching tenant(s).');
    process.exit(1);
  }

  if (sampleMode) {
    const t = tenants[0];
    const sampleRows: ProductRow[] = await sql`
      SELECT id, tenant_id, name, description, product_type, sku, metadata
      FROM public.products
      WHERE tenant_id = ${t.id}
        AND (
          description IS NULL OR btrim(description) = ''
          OR description LIKE '• %'
          OR description LIKE '%Confirmed Listing Specifications%'
          OR description LIKE '%Key Specifications & Product Details%'
          OR description ~* 'Specifications:\s*\nSKU:'
        )
      ORDER BY random()
      LIMIT 6
    `;
    for (const row of sampleRows) {
      console.log('====================================');
      console.log('NAME:', row.name);
      console.log('NEW:\n' + buildAccurateProductDescription(row));
    }
    return;
  }

  for (const tenant of tenants) {
    console.log(`Target shop: ${tenant.name} (${tenant.slug}, id=${tenant.id})`);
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
          AND NOT (
            coalesce(description, '') LIKE ${'%\nKey Features\n• %'}
            AND coalesce(description, '') LIKE ${'%\nSpecifications\n• %'}
          )
        ORDER BY id ASC
        LIMIT ${batchSize}
      `;

      if (!rows.length) break;
      lastId = rows[rows.length - 1].id;
      scanned += rows.length;

      const updates: Array<{ id: string; description: string }> = [];
      for (const row of rows) {
        if (!isMissingOrPlaceholderDescription(row.description, row.name, true)) continue;
        needingUpdate++;
        const nextDesc = buildAccurateProductDescription(row);
        if (nextDesc && nextDesc !== String(row.description ?? '').trim()) {
          updates.push({ id: row.id, description: nextDesc });
        }
      }

      if (apply && updates.length > 0) {
        await sql`
          UPDATE public.products AS p
          SET
            description = u.description,
            metadata = CASE
              WHEN p.metadata->>'description_source' = 'pending AI Studio enrichment'
                THEN jsonb_set(COALESCE(p.metadata, '{}'::jsonb), '{description_source}', '"ai_studio_enriched"'::jsonb, true)
              ELSE p.metadata
            END,
            updated_at = now()
          FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) AS u(id uuid, description text)
          WHERE p.id = u.id AND p.tenant_id = ${tenant.id}
        `;
        updated += updates.length;
      }

      if (scanned % 4000 === 0 || rows.length < batchSize) {
        console.log(
          `Progress [${tenant.slug}]: scanned=${scanned}, target=${needingUpdate}, ${apply ? `updated=${updated}` : `would_update=${needingUpdate}`}`,
        );
      }
    }

    console.log(
      `Finished [${tenant.slug}]. Scanned ${scanned} products. Target: ${needingUpdate}. ${apply ? `Updated: ${updated}.` : 'Dry run complete.'}`,
    );
  }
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
