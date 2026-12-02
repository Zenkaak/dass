import { useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Heart, ShieldCheck, Star, X } from 'lucide-react';
import { type LiveProduct } from './storefrontMedia';
import { StorefrontImage } from './StorefrontImage';
export function StorefrontQuickView({
  product,
  shopName,
  cartQuantity,
  saved,
  onClose,
  onAdd,
  onToggleSaved,
  onOpenFullDetails,
}: {
  product: LiveProduct | null;
  shopName: string;
  cartQuantity: number;
  saved: boolean;
  onClose: () => void;
  onAdd: (quantity: number) => void;
  onToggleSaved: () => void;
  onOpenFullDetails: (p: LiveProduct) => void;
}) {
  const [imageIndex, setImageIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});

  const variantGroups = product && Array.isArray(product.variants)
    ? product.variants.filter((g) => g && g.name && Array.isArray(g.options) && g.options.length > 0)
    : [];

  let activePrice = product ? product.price : 0;
  let activeSku = product?.sku || '';
  for (const g of variantGroups) {
    const chosen = g.options.find((o) => o.label === selectedVariants[g.name]) || g.options[0];
    if (chosen) {
      if (typeof chosen.price === 'number' && Number.isFinite(chosen.price)) activePrice = chosen.price;
      if (chosen.sku) activeSku = chosen.sku;
    }
  }

  const effectiveStock = product && product.stockQuantity !== null && product.stockQuantity > 0 ? product.stockQuantity : null;
  const maxAdd = product ? Math.max(0, Math.min(99, effectiveStock ?? 99) - cartQuantity) : 0;

  useEffect(() => {
    if (!product) return;
    setImageIndex(0);
    setQuantity(1);
    setAddedFeedback(false);
    const initial: Record<string, string> = {};
    for (const g of variantGroups) {
      if (g.options[0]?.label) initial[g.name] = g.options[0].label;
    }
    setSelectedVariants(initial);
  }, [product?.id]);

  useEffect(() => {
    setQuantity((q) => Math.max(1, Math.min(q, Math.max(1, maxAdd))));
  }, [maxAdd]);

  useEffect(() => {
    if (!product) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [product, onClose]);

  if (!product) return null;

  const images = (product.images?.length ? product.images : [product.imageUrl || '']).filter(Boolean);
  const activeImage = images[imageIndex] || '';
  const outOfStock = maxAdd <= 0;

  return (
    <div className="sf-qv-backdrop" role="presentation" onClick={onClose}>
      <section
        className="sf-qv-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sf-qv-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="sf-qv-close"
          aria-label="Close quick view"
          onClick={onClose}
        >
          <X size={18} />
        </button>

        <div className="sf-qv-grid">
          <div className="sf-qv-gallery">
            <div className="sf-qv-stage">
              <StorefrontImage
                src={activeImage}
                alt={product.name}
                preferredWidth={540}
                responsiveWidths={[240, 360, 540, 720]}
                sizes="(max-width: 767px) 232px, 360px"
                eager
              />
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    className="sf-qv-arrow prev"
                    aria-label="Previous image"
                    onClick={() => setImageIndex((i) => (i - 1 + images.length) % images.length)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="sf-qv-arrow next"
                    aria-label="Next image"
                    onClick={() => setImageIndex((i) => (i + 1) % images.length)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
            </div>
            {images.length > 1 && (
              <div className="sf-qv-thumbs">
                {images.slice(0, 5).map((src, idx) => (
                  <button
                    type="button"
                    key={`${product.id}-qv-img-${idx}`}
                    className={idx === imageIndex ? 'is-active' : ''}
                    aria-label={`View image ${idx + 1}`}
                    onClick={() => setImageIndex(idx)}
                  >
                    <StorefrontImage
                      src={src}
                      alt={`${product.name} view ${idx + 1}`}
                      fallbackLabel={product.name}
                      preferredWidth={180}
                      responsiveWidths={[120, 180, 240]}
                      sizes="80px"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="sf-qv-info">
            <div className="sf-qv-eyebrow">
              <span>{product.category || 'Shop product'}</span>
              {activeSku ? <span className="sf-mono">{activeSku}</span> : null}
            </div>

            <h2 id="sf-qv-title">{product.name}</h2>

            {(
              <div className="sf-qv-rating">
                <Star size={14} fill="currentColor" />
                <strong>{Number((product.ratingCount ?? 0) > 0 ? product.ratingAverage : product.catalogRating || 5).toFixed(1)}</strong>
                <span>{(product.ratingCount ?? 0) > 0 ? `(${product.ratingCount} ${product.ratingCount === 1 ? 'review' : 'reviews'})` : 'Catalogue rating'}</span>
              </div>
            )}

            <div className="sf-qv-price-row">
              <strong className="sf-qv-price sf-num">KES {activePrice.toLocaleString('en-KE')}</strong>
              <span className="sf-qv-stock">
                {effectiveStock === null ? 'In stock' : `${effectiveStock} available`}
              </span>
            </div>

            {variantGroups.length > 0 && (
              <div className="sf-variants-wrap">
                {variantGroups.map((group) => (
                  <div className="sf-variant-group" key={group.name}>
                    <span className="sf-variant-label">
                      {group.name}: <strong>{selectedVariants[group.name] || group.options[0]?.label}</strong>
                    </span>
                    <div className="sf-variant-options">
                      {group.options.map((opt) => {
                        const isSelected = (selectedVariants[group.name] || group.options[0]?.label) === opt.label;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            className={`sf-variant-btn${isSelected ? ' is-selected' : ''}`}
                            onClick={() =>
                              setSelectedVariants((prev) => ({ ...prev, [group.name]: opt.label }))
                            }
                          >
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="sf-qv-desc">
              {(() => {
                const raw = (product.description || '')
                  .replace(/\*\*([^*]+)\*\*/g, '$1')
                  .replace(/\r?\n+\s*(?:Key Features|Specifications)\s*\r?\n+/gi, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                if (!raw) return `Sold by ${shopName}. Open full details for specifications and delivery options.`;
                if (raw.length <= 140) return raw;
                const slice = raw.slice(0, 140);
                const lastSpace = slice.lastIndexOf(' ');
                return (lastSpace > 80 ? slice.slice(0, lastSpace) : slice).replace(/[.,;:\-]+$/, '') + '…';
              })()}
            </div>

            <div className="sf-qv-controls">
              <div className="sf-stepper" aria-label="Quantity">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={quantity <= 1 || outOfStock}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                >
                  −
                </button>
                <output className="sf-num">{outOfStock ? 0 : quantity}</output>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={quantity >= maxAdd || outOfStock}
                  onClick={() => setQuantity((q) => Math.min(maxAdd, q + 1))}
                >
                  +
                </button>
              </div>

              <button
                type="button"
                className="sf-btn sf-btn-accent sf-qv-add"
                disabled={outOfStock}
                onClick={() => {
                  onAdd(quantity);
                  setAddedFeedback(true);
                  window.setTimeout(() => setAddedFeedback(false), 1600);
                }}
              >
                {maxAdd <= 0 ? (
                  `Max in cart (${cartQuantity})`
                ) : addedFeedback ? (
                  <>
                    <Check size={16} /> Added to cart
                  </>
                ) : (
                  `Add to cart${cartQuantity > 0 ? ` (${cartQuantity} in cart)` : ''}`
                )}
              </button>

              <button
                type="button"
                className={'sf-btn sf-btn-secondary sf-qv-save' + (saved ? ' is-saved' : '')}
                aria-label={saved ? 'Remove from saved items' : 'Save item'}
                aria-pressed={saved}
                onClick={onToggleSaved}
              >
                <Heart size={16} fill={saved ? 'currentColor' : 'none'} />
              </button>
            </div>

            <div className="sf-qv-footer">
              <span className="sf-qv-assurance">
                <ShieldCheck size={15} /> Direct from {shopName}
              </span>
              <button
                type="button"
                className="sf-link-action"
                onClick={() => {
                  onClose();
                  onOpenFullDetails(product);
                }}
              >
                View full details <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
