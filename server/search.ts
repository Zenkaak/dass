const SEARCH_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'at', 'best', 'buy', 'cheap', 'cheapest', 'cost',
  'deal', 'deals', 'for', 'from', 'get', 'good', 'great', 'i', 'in', 'is',
  'kenya', 'ksh', 'kes', 'looking', 'me', 'nairobi', 'need', 'new', 'of',
  'on', 'online', 'or', 'order', 'price', 'prices', 'product', 'products',
  'quality', 'search', 'shop', 'show', 'some', 'store', 'that', 'the', 'to',
  'top', 'want', 'with',
]);

const SYNONYM_MAP: Record<string, string[]> = {
  simu: ['phone', 'smartphone'],
  phone: ['smartphone', 'mobile', 'android'],
  phones: ['smartphones', 'mobile', 'android'],
  smartphone: ['phone', 'android'],
  earbuds: ['earphones', 'headphones', 'tws', 'wireless'],
  earphones: ['earbuds', 'headphones', 'audio'],
  headphones: ['earphones', 'earbuds', 'headset'],
  lap: ['laptop', 'notebook', 'computer'],
  laptop: ['notebook', 'computer', 'pc'],
  laptops: ['notebooks', 'computers', 'pc'],
  tv: ['television', 'smart tv', 'led'],
  television: ['tv', 'smart tv'],
  fridge: ['refrigerator', 'freezer'],
  refrigerator: ['fridge', 'freezer'],
  viatu: ['shoes', 'sneakers', 'footwear'],
  shoes: ['sneakers', 'footwear', 'trainers'],
  sneakers: ['shoes', 'trainers', 'running'],
  powerbank: ['power bank', 'charger', 'battery'],
  watch: ['smartwatch', 'smart watch', 'wristwatch'],
  smartwatch: ['smart watch', 'watch', 'tracker'],
  perfume: ['fragrance', 'cologne', 'scent'],
  fragrance: ['perfume', 'cologne'],
  bag: ['handbag', 'backpack', 'tote'],
  bags: ['handbags', 'backpacks'],
  dress: ['gown', 'apparel'],
  cooker: ['stove', 'oven', 'gas'],
  blender: ['mixer', 'juicer'],
};

export type ParsedSearchIntent = {
  raw: string;
  tokens: string[];
  tokenGroups: string[][];
  maxPriceKes: number | null;
  minPriceKes: number | null;
  ftsQuery: string;
};

function parseBudgetNumber(numStr: string, suffix?: string): number | null {
  const n = Number(String(numStr || '').replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const mult = suffix && suffix.toLowerCase() === 'k' ? 1000 : 1;
  return Math.round(n * mult);
}

export function parseSearchIntent(rawQuery: string): ParsedSearchIntent {
  const raw = String(rawQuery || '').trim().slice(0, 140);
  if (!raw) {
    return { raw: '', tokens: [], tokenGroups: [], maxPriceKes: null, minPriceKes: null, ftsQuery: '' };
  }

  let working = raw;
  let maxPriceKes: number | null = null;
  let minPriceKes: number | null = null;

  const maxMatch = working.match(/\b(?:under|below|less\s+than|max|upto|up\s+to|budget(?:\s+of)?)\s*(?:kes|ksh|sh\.?)?\s*(\d[\d,]*)(?:\s*(k))?\b/i);
  if (maxMatch) {
    maxPriceKes = parseBudgetNumber(maxMatch[1], maxMatch[2]);
    working = working.replace(maxMatch[0], ' ');
  }

  const minMatch = working.match(/\b(?:over|above|more\s+than|min|above\s+kes)\s*(?:kes|ksh|sh\.?)?\s*(\d[\d,]*)(?:\s*(k))?\b/i);
  if (minMatch) {
    minPriceKes = parseBudgetNumber(minMatch[1], minMatch[2]);
    working = working.replace(minMatch[0], ' ');
  }

  const rawWords = working
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const meaningful = rawWords.filter((w) => w.length >= 2 && !SEARCH_STOP_WORDS.has(w));
  const tokens = (meaningful.length ? meaningful : rawWords.filter((w) => w.length >= 2)).slice(0, 6);

  const tokenGroups = tokens.map((token) => {
    const group = new Set<string>([token]);
    if (token.endsWith('s') && token.length > 3) group.add(token.slice(0, -1));
    const syns = SYNONYM_MAP[token];
    if (syns) {
      for (const s of syns) group.add(s);
    }
    return [...group].slice(0, 5);
  });

  const ftsQuery = tokenGroups
    .map((group) => group.map((term) => term.replace(/[^a-z0-9]+/g, ' ').trim()).filter(Boolean))
    .filter((g) => g.length > 0)
    .map((group) =>
      group
        .flatMap((phrase) => phrase.split(/\s+/).filter(Boolean))
        .map((word) => `${word}:*`)
        .join(' | '),
    )
    .filter(Boolean)
    .map((part) => `(${part})`)
    .join(' & ');

  return {
    raw,
    tokens,
    tokenGroups,
    maxPriceKes,
    minPriceKes,
    ftsQuery,
  };
}
