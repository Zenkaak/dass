import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  buildProductImageSrcSet,
  fallbackProductImage,
  optimizeProductImageUrl,
} from './storefrontMedia';

const BLANK_PIXEL_SVG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

export type StorefrontImageProps = {
  src?: string | null;
  alt: string;
  fallbackLabel?: string;
  preferredWidth?: number;
  responsiveWidths?: number[];
  sizes?: string;
  eager?: boolean;
  rootMargin?: string;
  className?: string;
  width?: number;
  height?: number;
};

type TrimStyle = {
  '--sf-img-tx': string;
  '--sf-img-ty': string;
  '--sf-img-scale': string;
};

function supportsCorsPixelRead(url: string): boolean {
  if (!url || url === BLANK_PIXEL_SVG) return false;
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(url, window.location.href);
    if (parsed.origin === window.location.origin) return true;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('aliexpress-media.com') ||
      host === 'images.unsplash.com' ||
      host === 'images.pexels.com' ||
      host === 'cdn.shopify.com'
    );
  } catch {
    return false;
  }
}

function isSameOriginUrl(url: string): boolean {
  if (!url || url === BLANK_PIXEL_SVG) return false;
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function detectUniformBorderTrim(img: HTMLImageElement): TrimStyle | null {
  try {
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const isBorderPixel = (idx: number) => {
      const a = data[idx + 3];
      if (a < 20) return true;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const isWhite = r >= 236 && g >= 236 && b >= 236;
      const isBlack = r <= 22 && g <= 22 && b <= 22;
      return isWhite || isBlack;
    };

    const rowIsBorder = (y: number) => {
      let borderCount = 0;
      for (let x = 0; x < size; x++) {
        if (isBorderPixel((y * size + x) * 4)) borderCount++;
      }
      return borderCount >= size - 2;
    };

    const colIsBorder = (x: number) => {
      let borderCount = 0;
      for (let y = 0; y < size; y++) {
        if (isBorderPixel((y * size + x) * 4)) borderCount++;
      }
      return borderCount >= size - 2;
    };

    let top = 0;
    let bottom = size - 1;
    let left = 0;
    let right = size - 1;

    while (top < size * 0.35 && rowIsBorder(top)) top++;
    while (bottom > size * 0.65 && rowIsBorder(bottom)) bottom--;
    while (left < size * 0.35 && colIsBorder(left)) left++;
    while (right > size * 0.65 && colIsBorder(right)) right--;

    const contentW = (right - left + 1) / size;
    const contentH = (bottom - top + 1) / size;
    if (contentW < 0.35 || contentH < 0.35) return null;

    const minContent = Math.min(contentW, contentH);
    if (minContent >= 0.9) return null;

    const scale = Math.min(2.4, 1 / minContent);
    const cx = (left + right + 1) / (2 * size);
    const cy = (top + bottom + 1) / (2 * size);
    const tx = ((0.5 - cx) * 100).toFixed(2);
    const ty = ((0.5 - cy) * 100).toFixed(2);

    return {
      '--sf-img-tx': `${tx}%`,
      '--sf-img-ty': `${ty}%`,
      '--sf-img-scale': scale.toFixed(3),
    };
  } catch {
    return null;
  }
}

export function StorefrontImage({
  src,
  alt,
  fallbackLabel,
  preferredWidth = 360,
  responsiveWidths = [240, 360, 540, 720],
  sizes = '(max-width: 520px) 46vw, (max-width: 960px) 31vw, 260px',
  eager = false,
  rootMargin = '280px 0px',
  className = '',
  width,
  height,
}: StorefrontImageProps) {
  const rawSrc = String(src || '').trim();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [inView, setInView] = useState(
    () => Boolean(eager) || typeof IntersectionObserver === 'undefined',
  );
  const [loaded, setLoaded] = useState(false);
  const [disableCors, setDisableCors] = useState(false);
  const [useRawFallback, setUseRawFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [trimStyle, setTrimStyle] = useState<TrimStyle | null>(null);

  useEffect(() => {
    setFailed(false);
    setDisableCors(false);
    setUseRawFallback(false);
    setLoaded(false);
    setTrimStyle(null);
  }, [rawSrc]);

  useEffect(() => {
    if (eager) {
      setInView(true);
      return;
    }
    if (inView) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const el = imgRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting || entry.intersectionRatio > 0)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin, threshold: 0.01 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [eager, inView, rootMargin]);

  const fallbackUrl = fallbackProductImage(fallbackLabel || alt || 'Product');
  const optimizedUrl = rawSrc ? optimizeProductImageUrl(rawSrc, preferredWidth) : '';
  const activeUrl =
    !inView
      ? BLANK_PIXEL_SVG
      : failed || !rawSrc
        ? fallbackUrl
        : useRawFallback
          ? rawSrc
          : optimizedUrl || rawSrc || fallbackUrl;

  const activeSrcSet =
    inView && !failed && !useRawFallback && rawSrc
      ? buildProductImageSrcSet(rawSrc, responsiveWidths)
      : undefined;

  const canReadPixels = !failed && !disableCors && supportsCorsPixelRead(activeUrl);
  const crossOriginAttr = canReadPixels && !isSameOriginUrl(activeUrl) ? 'anonymous' : undefined;

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el || !inView) return;
    if (el.complete && el.naturalWidth > 0 && activeUrl !== BLANK_PIXEL_SVG) {
      setLoaded(true);
      if (canReadPixels) {
        const nextTrim = detectUniformBorderTrim(el);
        if (nextTrim) setTrimStyle(nextTrim);
      }
    }
  }, [activeUrl, inView, canReadPixels]);

  const stateClass = !inView ? 'is-pending' : loaded || failed || !rawSrc ? 'is-loaded' : 'is-loading';

  return (
    <img
      ref={imgRef}
      className={['sf-lazy-img', stateClass, trimStyle ? 'is-trimmed' : '', className].filter(Boolean).join(' ')}
      style={trimStyle as React.CSSProperties | undefined}
      src={activeUrl}
      srcSet={activeSrcSet}
      sizes={activeSrcSet ? sizes : undefined}
      crossOrigin={crossOriginAttr}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={eager ? 'high' : undefined}
      onLoad={(e) => {
        if (inView) {
          setLoaded(true);
          if (canReadPixels) {
            const nextTrim = detectUniformBorderTrim(e.currentTarget);
            if (nextTrim) setTrimStyle(nextTrim);
          }
        }
      }}
      onError={() => {
        if (!inView || !rawSrc) return;
        if (crossOriginAttr && !disableCors) {
          setDisableCors(true);
          return;
        }
        if (!useRawFallback && optimizedUrl && optimizedUrl !== rawSrc) {
          setUseRawFallback(true);
          return;
        }
        if (!failed) {
          setFailed(true);
          setLoaded(true);
        }
      }}
    />
  );
}
