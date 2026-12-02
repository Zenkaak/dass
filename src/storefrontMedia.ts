export type ProductVariantOption = {
  label: string;
  price?: number | null;
  stock?: number | null;
  sku?: string;
};

export type ProductVariantGroup = {
  name: string;
  options: ProductVariantOption[];
};

export type LiveProduct = {
  id: string;
  name: string;
  description: string;
  category: string;
  parentCategory?: string;
  condition?: string;
  variants?: ProductVariantGroup[];
  type: string;
  price: number;
  currency: string;
  stockQuantity: number | null;
  active: boolean;
  spotlight?: boolean;
  testProduct?: boolean;
  sku?: string;
  images?: string[];
  imageUrl?: string;
  ratingAverage?: number;
  ratingCount?: number;
  catalogRating?: number | null;
  catalogRatingCount?: number | null;
  brand?: string;
  seoKeywords?: string;
};

export function fallbackProductImage(label: string) {
  const safe = String(label || 'Product').replace(/[<>&"]/g, '').slice(0, 42);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">' +
    '<rect width="640" height="480" fill="#f1f5f9"/>' +
    '<rect x="225" y="105" width="190" height="170" rx="14" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>' +
    '<path d="M275 225l45-55 38 42 25-28 38 41" fill="none" stroke="#94a3b8" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="360" cy="145" r="12" fill="#94a3b8"/>' +
    '<text x="320" y="335" font-family="sans-serif" font-size="20" fill="#64748b" text-anchor="middle">' +
    safe +
    '</text></svg>';
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

/**
 * Safely rewrites resize-capable CDN image URLs (such as Jumia fit-in, Unsplash,
 * Pexels, or Shopify CDN) so grid cards download lightweight thumbnails instead of
 * full-resolution hero assets. Presigned S3/object URLs and data URIs are untouched.
 */
export function optimizeProductImageUrl(url: string, targetSize = 360): string {
  const raw = String(url || '').trim();
  if (!raw || raw.startsWith('data:') || raw.startsWith('blob:') || raw.includes('X-Amz-Signature=')) return raw;
  try {
    const parsed = new URL(raw);
    const fitInMatch = parsed.hostname.endsWith('jumia.is')
      ? parsed.pathname.match(/\/unsafe\/(?:trim\/)?fit-in\/(\d+)x(\d+)\/(?:filters:[^/]+\/)?/i)
      : null;
    if (fitInMatch) {
      const safeSize = Math.max(120, Math.min(1200, Math.round(targetSize || 360)));
      parsed.pathname = parsed.pathname.replace(
        /\/unsafe\/(?:trim\/)?fit-in\/\d+x\d+\/(?:filters:[^/]+\/)?/i,
        `/unsafe/trim/fit-in/${safeSize}x${safeSize}/`,
      );
      return parsed.toString();
    }
    if (parsed.hostname === 'images.unsplash.com') {
      parsed.searchParams.set('w', String(targetSize));
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('q', '75');
      return parsed.toString();
    }
    if (parsed.hostname === 'images.pexels.com') {
      parsed.searchParams.set('w', String(targetSize));
      parsed.searchParams.set('auto', 'compress');
      return parsed.toString();
    }
    if (parsed.hostname === 'cdn.shopify.com') {
      parsed.searchParams.set('width', String(targetSize));
      return parsed.toString();
    }
    return raw;
  } catch {
    return raw;
  }
}

export function isResizeCapableImageUrl(url: string): boolean {
  const raw = String(url || '').trim();
  if (!raw || raw.startsWith('data:') || raw.startsWith('blob:') || raw.includes('X-Amz-Signature=')) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return (
      (parsed.hostname.endsWith('jumia.is') && /\/unsafe\/(?:trim\/)?fit-in\/\d+x\d+\//i.test(parsed.pathname)) ||
      parsed.hostname === 'images.unsplash.com' ||
      parsed.hostname === 'images.pexels.com' ||
      parsed.hostname === 'cdn.shopify.com'
    );
  } catch {
    return false;
  }
}

export function buildProductImageSrcSet(
  url: string,
  widths: number[] = [240, 360, 540, 720],
): string | undefined {
  if (!isResizeCapableImageUrl(url)) return undefined;
  const uniqueWidths = Array.from(new Set(widths.filter((w) => Number.isFinite(w) && w > 0))).sort((a, b) => a - b);
  if (!uniqueWidths.length) return undefined;
  return uniqueWidths.map((w) => `${optimizeProductImageUrl(url, w)} ${w}w`).join(', ');
}

export async function compressImageForUpload(
  file: File,
  options: { maxDimension?: number; quality?: number; preferWebp?: boolean } = {},
): Promise<File> {
  const { maxDimension = 1200, quality = 0.82, preferWebp = true } = options;
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read image'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = dataUrl;
    });
    const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxDimension) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxDimension) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    const mime = preferWebp ? 'image/webp' : file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
    if (!blob || (blob.size >= file.size && scale === 1)) return file;
    const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.${ext}`, { type: mime });
  } catch {
    return file;
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Image read failed'));
    reader.readAsDataURL(file);
  });
}
