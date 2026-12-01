import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Heart, ShieldCheck, Store } from 'lucide-react';
import { fallbackProductImage, type LiveProduct } from './storefrontMedia';
import { StorefrontImage } from './StorefrontImage';

export { fallbackProductImage, type LiveProduct };

async function readJsonSafe(response: Response) {
  const raw = await response.text();
  let data: any = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {
      error: response.ok
        ? 'The server returned an unreadable response.'
        : `Server error (HTTP ${response.status}). Please retry and share the time if it continues.`,
    };
  }
  if (!response.ok && !data.error) data.error = `Request failed (HTTP ${response.status}).`;
  return data;
}

export function StorefrontProductDetail({
  product,
  products,
  slug,
  shopName,
  cartQuantity,
  onBack,
  onAdd,
  onOpen,
  saved,
  onToggleSaved,
}: {
  product: LiveProduct;
  products: LiveProduct[];
  slug: string;
  shopName: string;
  cartQuantity: number;
  onBack: () => void;
  onAdd: (quantity: number) => void;
  onOpen: (p: LiveProduct) => void;
  saved: boolean;
  onToggleSaved: () => void;
}) {
  const [imageIndex, setImageIndex] = useState(0);
  const [reviews, setReviews] = useState<any[]>([]);
  const [summary, setSummary] = useState({ average: 0, count: 0 });
  const [token, setToken] = useState('');
  const [reviewOrderId, setReviewOrderId] = useState('');
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);

  const variantGroups = Array.isArray(product.variants)
    ? product.variants.filter((g) => g && g.name && Array.isArray(g.options) && g.options.length > 0)
    : [];

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const g of variantGroups) {
      if (g.options[0]?.label) initial[g.name] = g.options[0].label;
    }
    setSelectedVariants(initial);
  }, [product.id]);

  let activePrice = product.price;
  let activeSku = product.sku || '';
  let variantStockLimit: number | null = null;
  for (const g of variantGroups) {
    const chosen = g.options.find((o) => o.label === selectedVariants[g.name]) || g.options[0];
    if (chosen) {
      if (typeof chosen.price === 'number' && Number.isFinite(chosen.price)) activePrice = chosen.price;
      if (chosen.sku) activeSku = chosen.sku;
      if (typeof chosen.stock === 'number' && Number.isInteger(chosen.stock)) {
        variantStockLimit = variantStockLimit === null ? chosen.stock : Math.min(variantStockLimit, chosen.stock);
      }
    }
  }
  const effectiveStock = variantStockLimit !== null ? variantStockLimit : product.stockQuantity;
  const maxAdd = Math.max(0, Math.min(99, effectiveStock ?? 99) - cartQuantity);

  useEffect(() => {
    setQuantity(1);
    setAddedFeedback(false);
  }, [product.id]);

  useEffect(() => {
    setQuantity((q) => Math.max(1, Math.min(q, Math.max(1, maxAdd))));
  }, [maxAdd]);

  const images = (product.images?.length ? product.images : [product.imageUrl || '']).filter(Boolean);
  const related = products.filter((p) => p.id !== product.id && p.category === product.category).slice(0, 4);
  const relatedTrackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    setImageIndex(0);
    fetch(
      '/api/buyer?action=product-reviews&slug=' +
        encodeURIComponent(slug) +
        '&productId=' +
        encodeURIComponent(product.id),
      { cache: 'no-store' },
    )
      .then(async (r) => {
        const d = await readJsonSafe(r);
        if (!r.ok) throw Error(d.error);
        if (live) {
          setReviews(d.reviews || []);
          setSummary(d.summary || { average: 0, count: 0 });
        }
      })
      .catch(() => {});

    try {
      const savedOrders = JSON.parse(localStorage.getItem('dasnet-storefront-orders-' + slug) || '[]');
      const found = Array.isArray(savedOrders)
        ? savedOrders.find((o: any) => (o.lines || []).some((line: any) => line.product?.id === product.id) && o.chatToken)
        : null;
      if (live) setToken(found?.chatToken || '');
    } catch {}

    return () => {
      live = false;
    };
  }, [slug, product.id]);

  useEffect(() => {
    let live = true;
    fetch('/api/buyer?action=customer-orders&slug=' + encodeURIComponent(slug), {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) return null;
        const d = await r.json();
        const match = (d.orders || []).find(
          (o: any) =>
            o.paymentStatus === 'succeeded' &&
            String(o.deliveryStatus || '').toLowerCase() === 'delivered' &&
            (o.items || []).some((item: any) => item.id === product.id),
        );
        if (live) setReviewOrderId(match?.id || '');
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [slug, product.id]);

  async function submitReview(e: any) {
    e.preventDefault();
    if ((!token && !reviewOrderId) || body.trim().length < 8 || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const r = await fetch('/api/buyer?action=product-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          productId: product.id,
          ...(token ? { chatToken: token } : { orderId: reviewOrderId }),
          rating,
          body: body.trim(),
        }),
      });
      const d = await readJsonSafe(r);
      if (!r.ok) throw Error(d.error || 'Review submission failed');
      setReviews(d.reviews || []);
      setSummary(d.summary || { average: 0, count: 0 });
      setBody('');
      setMessage('Your verified-purchase review has been published.');
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleAddToCart() {
    onAdd(quantity);
    setAddedFeedback(true);
    window.setTimeout(() => setAddedFeedback(false), 1800);
  }

  const Stars = ({ value }: { value: number }) => (
    <span className="sf-stars" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      {'★'.repeat(Math.round(value))}
      {'☆'.repeat(5 - Math.round(value))}
    </span>
  );

  return (
    <section className="sf-pdp">
      <div className="sf-container">
        <nav className="sf-breadcrumb" aria-label="Breadcrumb">
          <button type="button" onClick={onBack}>
            <ArrowLeft size={15} /> Back to shop
          </button>
          <span aria-hidden="true">/</span>
          <span>{product.category || 'Products'}</span>
          <span aria-hidden="true">/</span>
          <strong>{product.name}</strong>
        </nav>

        <div className="sf-pdp-layout">
          {/* Left Sticky Gallery */}
          <div className="sf-pdp-gallery">
            <div
              className="sf-pdp-stage"
              onTouchStart={(e) => {
                (e.currentTarget as any).dataset.touchX = String(e.touches[0].clientX);
              }}
              onTouchEnd={(e) => {
                const start = Number((e.currentTarget as any).dataset.touchX || 0);
                const delta = e.changedTouches[0].clientX - start;
                if (Math.abs(delta) > 45 && images.length > 1) {
                  setImageIndex((i) => (i + (delta < 0 ? 1 : images.length - 1)) % images.length);
                }
              }}
            >
              <StorefrontImage
                src={images[imageIndex]}
                alt={product.name}
                preferredWidth={800}
                responsiveWidths={[400, 640, 800, 1080]}
                sizes="(max-width: 900px) 94vw, 560px"
                eager
              />
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    className="sf-pdp-arrow prev"
                    aria-label="Previous product image"
                    onClick={() => setImageIndex((i) => (i + images.length - 1) % images.length)}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="sf-pdp-arrow next"
                    aria-label="Next product image"
                    onClick={() => setImageIndex((i) => (i + 1) % images.length)}
                  >
                    ›
                  </button>
                  <span className="sf-pdp-counter">
                    {imageIndex + 1} / {images.length}
                  </span>
                </>
              )}
            </div>

            {images.length > 1 && (
              <div className="sf-pdp-thumbs">
                {images.map((src, i) => (
                  <button
                    type="button"
                    key={src + i}
                    className={imageIndex === i ? 'active' : ''}
                    aria-label={`View image ${i + 1}`}
                    onClick={() => setImageIndex(i)}
                  >
                    <StorefrontImage
                      src={src}
                      alt={`${product.name} view ${i + 1}`}
                      fallbackLabel={product.name}
                      preferredWidth={180}
                      responsiveWidths={[120, 180, 240]}
                      sizes="90px"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Contiguous Purchase Module */}
          <div className="sf-pdp-summary">
            <header className="sf-pdp-header">
              <div className="sf-pdp-eyebrow">
                <span>{product.category || 'Product'}</span>
                <span aria-hidden="true">·</span>
                <span>{shopName || 'Shop'}</span>
              </div>
              <h1 style={{ fontSize: "clamp(22px, 5.2vw, 30px)", fontWeight: 600, lineHeight: 1.18, letterSpacing: "-0.035em" }}>{product.name}</h1>
              <div className="sf-pdp-submeta">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Stars value={summary.average} />
                  <strong>{summary.average ? summary.average.toFixed(1) : 'New'}</strong>
                  <span>({summary.count} verified ratings)</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="sf-mono">SKU {activeSku || product.id.slice(0, 8).toUpperCase()}</span>
              </div>
            </header>

            <section className="sf-pdp-purchase-box">
              <div className="sf-pdp-price-row">
                <strong className="sf-pdp-price">KES {activePrice.toLocaleString('en-KE')}</strong>
                <span className={`sf-pdp-stock-text ${effectiveStock === 0 ? 'out' : ''}`}>
                  {effectiveStock === 0
                    ? 'Out of stock'
                    : effectiveStock === null
                    ? 'Available'
                    : `${effectiveStock} in stock`}
                </span>
              </div>
              <div className="sf-pdp-stock-track" aria-hidden="true">
                <i
                  style={{
                    width:
                      effectiveStock === null
                        ? '100%'
                        : `${Math.max(0, Math.min(100, effectiveStock))}%`,
                  }}
                />
              </div>

              {variantGroups.length > 0 && (
                <div className="sf-variants-wrap">
                  {variantGroups.map((group) => (
                    <div className="sf-variant-group" key={group.name}>
                      <span className="sf-variant-label">
                        {group.name}: <strong>{selectedVariants[group.name] || group.options[0]?.label}</strong>
                      </span>
                      <div className="sf-variant-options" role="radiogroup" aria-label={group.name}>
                        {group.options.map((opt) => {
                          const isSelected = (selectedVariants[group.name] || group.options[0]?.label) === opt.label;
                          const optOut = typeof opt.stock === 'number' && opt.stock === 0;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              className={`sf-variant-btn${isSelected ? ' is-selected' : ''}${optOut ? ' is-out' : ''}`}
                              onClick={() =>
                                setSelectedVariants((prev) => ({ ...prev, [group.name]: opt.label }))
                              }
                            >
                              <span>{opt.label}</span>
                              {typeof opt.price === 'number' && opt.price !== product.price && (
                                <small>KES {opt.price.toLocaleString('en-KE')}</small>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="sf-qty-row">
                <div className="sf-qty-label">
                  Quantity
                  <small>{maxAdd === 0 ? 'No more units available' : `${maxAdd} available to add`}</small>
                </div>
                <div className="sf-stepper">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={quantity <= 1 || maxAdd === 0}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <output aria-live="polite">{quantity}</output>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={quantity >= maxAdd}
                    onClick={() => setQuantity((q) => Math.min(maxAdd, q + 1))}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="sf-pdp-cta-stack">
                <button
                  type="button"
                  className="sf-btn sf-btn-accent"
                  disabled={maxAdd === 0}
                  onClick={handleAddToCart}
                >
                  {maxAdd === 0 ? 'Out of stock' : addedFeedback ? 'Added to cart' : 'Add to cart'}
                </button>
                <button
                  type="button"
                  className="sf-btn sf-btn-secondary"
                  aria-pressed={saved}
                  onClick={onToggleSaved}
                  aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                >
                  <Heart size={17} fill={saved ? 'currentColor' : 'none'} />
                  <span>{saved ? 'Saved' : 'Save'}</span>
                </button>
              </div>

              <div className="sf-pdp-assurance">
                <ShieldCheck size={16} />
                <span>Secure order record · Seller-managed fulfilment · DASNET buyer support</span>
              </div>
            </section>

            <section className="sf-pdp-block sf-pdp-description" style={{ padding: '14px 0 12px', borderTop: '1px solid #eceff1', borderBottom: '1px solid #eceff1' }}>
              <button
                type="button"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen(true)}
                style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', padding: '0 0 9px', border: 0, background: 'transparent', color: '#282d32', textAlign: 'left', font: 'inherit', cursor: 'pointer' }}
              >
                <span style={{ fontSize: 15, fontWeight: 600 }}>Description</span>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                aria-label="Read full product description"
                style={{ display: '-webkit-box', width: '100%', maxHeight: 'none', overflow: 'hidden', padding: 0, border: 0, background: 'transparent', color: '#454c51', textAlign: 'left', fontFamily: 'inherit', fontSize: 14, fontWeight: 400, lineHeight: 1.5, WebkitBoxOrient: 'vertical', WebkitLineClamp: 4, cursor: 'pointer' } as React.CSSProperties}
              >
                {product.description || 'The seller has not added a product description yet.'}
              </button>
            </section>

            {detailsOpen && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Product Details"
                style={{ position: 'fixed', inset: 0, zIndex: 1000, overflowY: 'auto', background: '#fff', color: '#282d32', fontFamily: 'inherit' }}
              >
                <header style={{ position: 'sticky', top: 0, zIndex: 1, display: 'flex', alignItems: 'center', gap: 14, minHeight: 58, padding: '0 16px', borderBottom: '1px solid #eceff1', background: '#fff', boxShadow: '0 2px 7px #0000000d' }}>
                  <button type="button" onClick={() => setDetailsOpen(false)} aria-label="Back to product" style={{ display: 'inline-flex', alignItems: 'center', padding: 0, border: 0, background: 'transparent', color: '#282d32', cursor: 'pointer' }}>
                    <ArrowLeft size={23} />
                  </button>
                  <strong style={{ fontSize: 19, fontWeight: 600 }}>Product Details</strong>
                </header>
                <article style={{ padding: '18px 15px 30px', fontSize: 14, lineHeight: 1.42, color: '#33383d' }}>
                  <h2 style={{ margin: '0 0 14px', fontSize: 15, fontWeight: 600 }}>Description</h2>
                  {(product.description || 'The seller has not added a product description yet.')
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .map((line, index) => {
                      const clean = line.replace(/^\\s*(?:[•*\\-]|∨|◦|o|°|○)\\s*/, '');
                      const isBullet = /^\\s*(?:[•*\\-]|◦|o|°|○)\\s*/.test(line);
                      const isHeading = /^(specifications|key features|features|what.?s in the box|package contents)\\s*:?$/i.test(clean);
                      const parts = clean.split(/(\\*\\*[^*]+\\*\\*)/g);
                      const formatted = parts.map((part, partIndex) => part.startsWith('**') && part.endsWith('**')
                        ? <strong key={partIndex}>{part.slice(2, -2)}</strong>
                        : part);
                      if (isHeading) return <h3 key={index} style={{ margin: '15px 0 5px', fontSize: 14, fontWeight: 500 }}>{clean.replace(/:$/, '')}</h3>;
                      if (isBullet) { const nested = /^\\s*(?:◦|o|°|○)\\s*/.test(line); return <div key={index} style={{ display: 'flex', gap: 7, margin: '1px 0', paddingLeft: nested ? 27 : 7 }}><span>{nested ? '◦' : '•'}</span><span>{formatted}</span></div>; }
                      return <p key={index} style={{ margin: '0 0 12px' }}>{formatted}</p>;
                    })}
                  {images.length > 0 && (
                    <div style={{ display: 'grid', gap: 12, marginTop: 18 }}>
                      {images.map((src, index) => (
                        <StorefrontImage key={src + index} src={src} alt={`${product.name} detail ${index + 1}`} preferredWidth={900} responsiveWidths={[400, 640, 900, 1200]} sizes="100vw" />
                      ))}
                    </div>
                  )}
                </article>
              </div>
            )}

            <section className="sf-pdp-block">
              <h2>Specifications</h2>
              <div className="sf-specs-grid">
                <div>
                  <span>Condition</span>
                  <strong>{product.condition || 'Not specified'}</strong>
                </div>
                <div>
                  <span>Category</span>
                  <strong>{product.category || 'Product'}</strong>
                </div>
                <div>
                  <span>SKU</span>
                  <strong className="sf-mono">{activeSku || product.id.slice(0, 8).toUpperCase()}</strong>
                </div>
                <div>
                  <span>Availability</span>
                  <strong>
                    {effectiveStock === 0
                      ? 'Out of stock'
                      : effectiveStock === null
                      ? 'Available'
                      : `${effectiveStock} in stock`}
                  </strong>
                </div>
              </div>
            </section>

            <section className="sf-pdp-block">
              <h2>Delivery &amp; Returns</h2>
              <p>
                Delivery arrangements and charges are confirmed with {shopName || 'the shop'} before payment. Review the
                shop's delivery and return policies before placing your order.
              </p>
            </section>

            <div className="sf-pdp-seller-row">
              <span className="sf-assurance-icon">
                <Store size={19} />
              </span>
              <div>
                <strong>{shopName || 'This shop'}</strong>
                <small>Verified seller on DASNET · Contact the shop for product questions</small>
              </div>
            </div>
          </div>
        </div>

        <section className="sf-pdp-safety">
          <h2>
            <ShieldCheck size={18} /> Shop safely
          </h2>
          <ul>
            <li>Check the product details and total cost before ordering.</li>
            <li>Keep order and payment records in your account.</li>
            <li>Never share your M-PESA PIN or one-time password.</li>
          </ul>
        </section>

        <section className="sf-pdp-reviews">
          <div className="sf-pdp-reviews-head">
            <div>
              <span className="sf-kicker">Product rating &amp; reviews</span>
              <h2 style={{ marginTop: 4 }}>Customer reviews</h2>
            </div>
            <div className="sf-pdp-reviews-score">
              <Stars value={summary.average} />
              <strong>{summary.average ? `${summary.average.toFixed(1)}/5` : 'No ratings yet'}</strong>
              <span style={{ color: 'var(--sf-muted)', fontSize: 13 }}>({summary.count} verified ratings)</span>
            </div>
          </div>

          {reviews.length > 0 && (
            <div className="sf-rating-breakdown" aria-label="Rating breakdown">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = reviews.filter((r: any) => Math.round(Number(r.rating || 0)) === star).length;
                const pct = reviews.length ? Math.round((count / reviews.length) * 100) : 0;
                return (
                  <div className="sf-rating-bar-row" key={star}>
                    <span className="sf-mono">{star}★</span>
                    <div className="sf-rating-bar-track">
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <small className="sf-mono">{count}</small>
                  </div>
                );
              })}
            </div>
          )}

          {reviews.length ? (
            <div className="sf-review-grid">
              {reviews.map((r: any) => (
                <article className="sf-review-card" key={r.id}>
                  <div className="sf-review-card-top">
                    <strong>{r.customerName || 'Verified buyer'}</strong>
                    <small>Verified purchase</small>
                  </div>
                  <Stars value={r.rating} />
                  <p>{r.body}</p>
                  <small>{new Date(r.createdAt).toLocaleDateString('en-KE')}</small>
                </article>
              ))}
            </div>
          ) : (
            <p style={{ color: 'var(--sf-muted)', fontSize: 14 }}>No buyer reviews yet.</p>
          )}

          {token || reviewOrderId ? (
            <form className="sf-review-form" onSubmit={submitReview}>
              <h3>Share your experience</h3>
              <label className="sf-field">
                Rating
                <select value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                  <option value={5}>★★★★★ Excellent</option>
                  <option value={4}>★★★★ Good</option>
                  <option value={3}>★★★ Average</option>
                  <option value={2}>★★ Poor</option>
                  <option value={1}>★ Very poor</option>
                </select>
              </label>
              <label className="sf-field">
                Your review
                <textarea
                  required
                  minLength={8}
                  maxLength={1200}
                  rows={4}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="What should other buyers know?"
                />
              </label>
              <button
                type="submit"
                className="sf-btn sf-btn-primary"
                disabled={busy || body.trim().length < 8}
              >
                {busy ? 'Submitting…' : 'Submit verified review'}
              </button>
              {message && (
                <p className="sf-alert success" role="status">
                  {message}
                </p>
              )}
            </form>
          ) : (
            <p style={{ color: 'var(--sf-muted)', fontSize: 13.5, marginTop: 12 }}>
              Only buyers with a completed, paid order for this product can submit a verified review.
            </p>
          )}
        </section>

        {related.length > 0 && (
          <section className="sf-section">
            <div className="sf-section-head">
              <div>
                <span className="sf-kicker">You may also like</span>
                <h2>Related products</h2>
                <p>More from this category in {shopName || 'this shop'}.</p>
              </div>
            </div>
            <div className="sf-product-grid" ref={relatedTrackRef}>
              {related.map((p) => (
                <article className="sf-card" key={p.id}>
                  <button
                    type="button"
                    className="sf-card-open"
                    onClick={() => onOpen(p)}
                    aria-label={`View ${p.name}`}
                  >
                    <span className="sf-card-media">
                      <StorefrontImage
                        src={p.images?.[0] || p.imageUrl}
                        alt={p.name}
                        preferredWidth={360}
                        responsiveWidths={[240, 360, 540, 720]}
                        sizes="(max-width: 520px) 46vw, (max-width: 960px) 31vw, 260px"
                      />
                    </span>
                    <div className="sf-card-body">
                      <span className="sf-card-cat">{p.category || 'Product'}</span>
                      <span className="sf-card-title">{p.name}</span>
                      <div className="sf-card-meta-row">
                        <strong className="sf-card-price">KES {p.price.toLocaleString('en-KE')}</strong>
                        <small className={`sf-card-stock ${p.stockQuantity === 0 ? 'out' : ''}`}>
                          {p.stockQuantity === 0
                            ? 'Out of stock'
                            : p.stockQuantity == null
                            ? 'Available'
                            : `${p.stockQuantity} left`}
                        </small>
                      </div>
                    </div>
                  </button>
                  <div className="sf-card-foot">
                    <button type="button" className="sf-card-add" onClick={() => onOpen(p)}>
                      View product <ArrowRight size={14} style={{ display: 'inline', verticalAlign: 'middle' }} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
