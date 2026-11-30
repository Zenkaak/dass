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
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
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
  const activeUrl =
    !inView
      ? BLANK_PIXEL_SVG
      : failed || !rawSrc
        ? fallbackUrl
        : optimizeProductImageUrl(rawSrc, preferredWidth) || fallbackUrl;

  const activeSrcSet =
    inView && !failed && rawSrc
      ? buildProductImageSrcSet(rawSrc, responsiveWidths)
      : undefined;

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el || !inView) return;
    if (el.complete && el.naturalWidth > 0 && activeUrl !== BLANK_PIXEL_SVG) {
      setLoaded(true);
    }
  }, [activeUrl, inView]);

  const stateClass = !inView ? 'is-pending' : loaded || failed || !rawSrc ? 'is-loaded' : 'is-loading';

  return (
    <img
      ref={imgRef}
      className={['sf-lazy-img', stateClass, className].filter(Boolean).join(' ')}
      src={activeUrl}
      srcSet={activeSrcSet}
      sizes={activeSrcSet ? sizes : undefined}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={eager ? 'high' : undefined}
      onLoad={() => {
        if (inView) setLoaded(true);
      }}
      onError={() => {
        if (inView && !failed && rawSrc) {
          setFailed(true);
          setLoaded(true);
        }
      }}
    />
  );
}
