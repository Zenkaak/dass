import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Headphones,
  LayoutDashboard,
  MapPin,
  Menu,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Star,
  Truck,
  Tv,
  Upload,
  UserRound,
  Wallet,
  WalletCards,
  Zap,
} from 'lucide-react';

export type SnapshotTabId = 'overview' | 'storefront' | 'orders' | 'products' | 'domains';

export function DesktopScreenFrame({
  baseWidth = 1180,
  baseHeight = 700,
  children,
}: {
  baseWidth?: number;
  baseHeight?: number;
  children: React.ReactNode;
}) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [contentHeight, setContentHeight] = useState(baseHeight);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const measure = () => {
      const available = outer.clientWidth;
      if (available > 0) {
        setScale(Math.min(1, available / baseWidth));
      }
      if (inner.scrollHeight > 0) {
        setContentHeight(inner.scrollHeight);
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [baseWidth]);

  return (
    <div
      ref={outerRef}
      className="dm-desktop-scale-outer"
      style={{ height: `${Math.max(120, Math.round(contentHeight * scale))}px` }}
    >
      <div
        ref={innerRef}
        className="dm-desktop-scale-inner"
        style={{
          width: `${baseWidth}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
      >
        {children}
      </div>
    </div>
  );
}

const DEMO_BARS = [
  { label: '20 Nov', orders: 4, value: 18200, pct: 46 },
  { label: '21 Nov', orders: 6, value: 24500, pct: 62 },
  { label: '22 Nov', orders: 5, value: 21400, pct: 54 },
  { label: '23 Nov', orders: 8, value: 34800, pct: 88 },
  { label: '24 Nov', orders: 5, value: 19900, pct: 50 },
  { label: '25 Nov', orders: 9, value: 39600, pct: 100 },
  { label: '26 Nov', orders: 5, value: 26250, pct: 66 },
] as const;

const DEMO_ORDERS = [
  { num: '#DM-4821', customer: 'Brian Otieno', total: 'KES 4,850', status: 'Processing' },
  { num: '#DM-4820', customer: 'Faith Njeri', total: 'KES 2,300', status: 'Confirmed' },
  { num: '#DM-4819', customer: 'Kevin Mwangi', total: 'KES 6,400', status: 'Fulfilled' },
  { num: '#DM-4818', customer: 'Amina Hassan', total: 'KES 1,950', status: 'Pending' },
] as const;

const DEMO_TOP_PRODUCTS = [
  { name: 'Samsung Galaxy A55 5G 256GB', meta: 'Phones & Tablets · Published', sold: '14 sold', icon: Smartphone },
  { name: 'Sony WH-CH720N Wireless', meta: 'Audio · Published', sold: '11 sold', icon: Headphones },
  { name: 'Hisense 43" Full HD Smart TV', meta: 'Electronics · Published', sold: '7 sold', icon: Tv },
] as const;

const DEMO_PRODUCTS = [
  {
    name: 'Samsung Galaxy A55 5G 256GB',
    sku: 'SKU-PHN-01',
    category: 'Phones & Tablets',
    price: 'KES 44,500',
    stock: '12',
    status: 'published',
    label: 'Published',
  },
  {
    name: 'Sony WH-CH720N Wireless Headphones',
    sku: 'SKU-AUD-08',
    category: 'Audio & Headphones',
    price: 'KES 14,800',
    stock: '4',
    status: 'published',
    label: 'Published',
  },
  {
    name: 'Oraimo 20000mAh Fast PowerBank',
    sku: 'SKU-ACC-14',
    category: 'Accessories',
    price: 'KES 2,450',
    stock: '38',
    status: 'published',
    label: 'Published',
  },
  {
    name: 'Hisense 43" Full HD Smart LED TV',
    sku: 'SKU-TVS-11',
    category: 'TVs & Audio',
    price: 'KES 28,500',
    stock: '6',
    status: 'published',
    label: 'Published',
  },
  {
    name: 'Anker USB-C 65W GaN Charger',
    sku: 'SKU-ACC-03',
    category: 'Chargers & Cables',
    price: 'KES 3,200',
    stock: '0',
    status: 'hidden',
    label: 'Hidden',
  },
] as const;

const STOREFRONT_PRODUCTS = [
  {
    name: 'Sony WH-CH720N Wireless Headphones',
    category: 'Audio',
    price: 'KES 14,800',
    stockNote: '4 left',
    icon: Headphones,
  },
  {
    name: 'Oraimo 20000mAh Fast PowerBank',
    category: 'Accessories',
    price: 'KES 2,450',
    stockNote: 'In stock',
    icon: Zap,
  },
  {
    name: 'Redmi Note 13 Pro 256GB',
    category: 'Phones & Tablets',
    price: 'KES 32,900',
    stockNote: 'In stock',
    icon: Smartphone,
  },
  {
    name: 'Hisense 43" Full HD Smart LED TV',
    category: 'TVs & Audio',
    price: 'KES 28,500',
    stockNote: 'In stock',
    icon: Tv,
  },
] as const;

const NAV_ITEMS: Array<{
  id: SnapshotTabId | string;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'Storefront' | 'Catalogue & Sales' | 'Billing & Settings';
  badge?: string;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Storefront' },
  { id: 'domains', label: 'Custom Domain', icon: Globe, group: 'Storefront' },
  { id: 'settings', label: 'Shop Settings', icon: Settings, group: 'Storefront' },
  { id: 'policies', label: 'Shop Policies', icon: FileText, group: 'Storefront' },
  { id: 'products', label: 'Products', icon: Package, group: 'Catalogue & Sales' },
  { id: 'orders', label: 'Orders & Sales', icon: ShoppingBag, group: 'Catalogue & Sales', badge: '4' },
  { id: 'paystack', label: 'Paystack Payments', icon: CreditCard, group: 'Billing & Settings' },
  { id: 'payouts', label: 'Payout Settings', icon: Wallet, group: 'Billing & Settings' },
];

const TITLES: Record<Exclude<SnapshotTabId, 'storefront'>, string> = {
  overview: 'Overview',
  orders: 'Order #DM-4821',
  products: 'Products',
  domains: 'Custom Domain',
};

const URL_SUFFIX: Record<SnapshotTabId, string> = {
  overview: 'dasmarket.co.ke/dashboard',
  storefront: 'kileleretail.co.ke',
  orders: 'dasmarket.co.ke/dashboard/DM-4821',
  products: 'dasmarket.co.ke/dashboard/products',
  domains: 'dasmarket.co.ke/dashboard/domains',
};

function BrowserTopBar({
  url,
  rightSlot,
}: {
  url: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="sd-snap-browser-bar">
      <div className="sd-snap-browser-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="sd-snap-url sd-mono">
        <span>https://{url}</span>
      </div>
      {rightSlot ?? <span className="sd-snap-demo-tag">Desktop view · Sample store</span>}
    </div>
  );
}

function SnapshotChrome({
  activeTab,
  browserRightSlot,
  onSelectTab,
  children,
}: {
  activeTab: Exclude<SnapshotTabId, 'storefront'>;
  browserRightSlot?: React.ReactNode;
  onSelectTab?: (tab: SnapshotTabId) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="sd-snap-window">
      <BrowserTopBar url={URL_SUFFIX[activeTab]} rightSlot={browserRightSlot} />

      <div className="sd-snap-shell">
        <aside className="sd-snap-rail" aria-label="Dashboard navigation preview">
          <div className="sd-snap-brand">
            <span className="sd-snap-brand-mark">D</span>
            <strong>DASMARKET</strong>
          </div>

          <div className="sd-snap-profile">
            <div className="sd-snap-avatar">W</div>
            <div>
              <strong>Wanjiku Kamau</strong>
              <small>Kilele Retail</small>
            </div>
          </div>

          {(['Storefront', 'Catalogue & Sales', 'Billing & Settings'] as const).map((group) => (
            <div key={group} className="sd-snap-nav-group">
              <div className="sd-snap-nav-cap">{group}</div>
              <div className="sd-snap-nav-list">
                {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                  const Icon = item.icon;
                  const isActive = item.id === activeTab;
                  const clickable =
                    onSelectTab &&
                    (item.id === 'overview' ||
                      item.id === 'orders' ||
                      item.id === 'products' ||
                      item.id === 'domains');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={isActive ? 'sd-snap-nav-btn is-active' : 'sd-snap-nav-btn'}
                      onClick={clickable ? () => onSelectTab(item.id as SnapshotTabId) : undefined}
                      tabIndex={clickable ? 0 : -1}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{item.label}</span>
                      {item.badge && <b>{item.badge}</b>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        <div className="sd-snap-workarea">
          <div className="sd-snap-topbar">
            <div className="sd-snap-breadcrumb">
              <span>Kilele Retail</span>
              <span aria-hidden="true">/</span>
              <strong>{TITLES[activeTab]}</strong>
            </div>
            <div className="sd-snap-top-actions">
              <span className="sd-snap-visit-pill">
                Visit store <ArrowUpRight size={12} />
              </span>
              <span className="sd-snap-icon-btn" aria-hidden="true">
                <Bell size={14} />
                <b>3</b>
              </span>
              <span className="sd-snap-icon-btn" aria-hidden="true">
                <RefreshCw size={14} />
              </span>
              <span className="sd-snap-user-chip">
                <b>W</b>
                <strong>Wanjiku Kamau</strong>
              </span>
            </div>
          </div>

          <div className="sd-snap-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

function OverviewBody() {
  return (
    <>
      <div className="sd-snap-welcome">
        <div className="sd-snap-welcome-copy">
          <strong>Welcome back, Wanjiku Kamau</strong>
          <div className="sd-snap-welcome-meta">
            <span>kileleretail.co.ke</span>
            <span aria-hidden="true">·</span>
            <span>Standard Plan · Renews 18 Dec 2026</span>
          </div>
        </div>
        <div className="sd-snap-welcome-actions">
          <span className="sd-snap-btn-outline">Copy store link</span>
          <span className="sd-snap-btn-primary">
            Visit store <ArrowUpRight size={13} />
          </span>
        </div>
      </div>

      <div className="sd-snap-kpis">
        <div className="sd-snap-kpi">
          <div className="sd-snap-kpi-top">
            <label>Total order value</label>
            <span className="sd-snap-kpi-ic" aria-hidden="true">
              <WalletCards size={15} />
            </span>
          </div>
          <strong className="sd-mono">KES 184,650</strong>
          <small>Value of orders recorded</small>
        </div>
        <div className="sd-snap-kpi">
          <div className="sd-snap-kpi-top">
            <label>Orders</label>
            <span className="sd-snap-kpi-ic" aria-hidden="true">
              <ShoppingBag size={15} />
            </span>
          </div>
          <strong className="sd-mono">42</strong>
          <small>4 awaiting fulfilment</small>
        </div>
        <div className="sd-snap-kpi">
          <div className="sd-snap-kpi-top">
            <label>Products</label>
            <span className="sd-snap-kpi-ic" aria-hidden="true">
              <Package size={15} />
            </span>
          </div>
          <strong className="sd-mono">28</strong>
          <small>26 published listings</small>
        </div>
        <div className="sd-snap-kpi">
          <div className="sd-snap-kpi-top">
            <label>Low stock</label>
            <span className="sd-snap-kpi-ic" aria-hidden="true">
              <Truck size={15} />
            </span>
          </div>
          <strong className="sd-mono">2</strong>
          <small>Products with 5 or fewer left</small>
        </div>
      </div>

      <div className="sd-snap-ov-grid">
        <div className="sd-snap-ov-col">
          <div className="sd-snap-panel sd-snap-trend">
            <div className="sd-snap-panel-head">
              <div>
                <h3>Order activity</h3>
                <p>Order value recorded over time</p>
              </div>
              <span className="sd-snap-select-mock">Last 7 days</span>
            </div>
            <div className="sd-snap-chart">
              {DEMO_BARS.map((bar) => (
                <div key={bar.label} className="sd-snap-chart-col">
                  <div className="sd-snap-bar-wrap">
                    <div
                      className="sd-snap-bar"
                      style={{ height: `${bar.pct}%` }}
                      title={`${bar.label}: KES ${bar.value.toLocaleString('en-KE')} (${bar.orders} orders)`}
                    />
                  </div>
                  <small>{bar.label}</small>
                </div>
              ))}
            </div>
            <div className="sd-snap-chart-foot">
              <strong className="sd-mono">KES 184,650</strong>
              <span>42 orders in selected period</span>
            </div>
          </div>

          <div className="sd-snap-panel">
            <div className="sd-snap-panel-head">
              <div>
                <h3>Top products</h3>
                <p>Best performing storefront listings</p>
              </div>
              <span className="sd-snap-text-act">
                Catalogue <ArrowRight size={12} />
              </span>
            </div>
            <div className="sd-snap-top-products">
              {DEMO_TOP_PRODUCTS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.name} className="sd-snap-top-product-row">
                    <span className="sd-snap-product-thumb" aria-hidden="true">
                      <Icon size={14} />
                    </span>
                    <div>
                      <strong>{item.name}</strong>
                      <small>{item.meta}</small>
                    </div>
                    <span className="sd-mono sd-snap-top-sold">{item.sold}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="sd-snap-ov-col">
          <div className="sd-snap-panel sd-snap-recent">
            <div className="sd-snap-panel-head">
              <div>
                <h3>Recent orders</h3>
                <p>Latest customer activity</p>
              </div>
              <span className="sd-snap-text-act">
                View all <ArrowRight size={12} />
              </span>
            </div>
            <div className="sd-snap-mini-table">
              <div className="sd-snap-mini-head">
                <span>Order</span>
                <span>Customer</span>
                <span className="sd-right">Amount</span>
                <span>Status</span>
              </div>
              {DEMO_ORDERS.map((order) => (
                <div key={order.num} className="sd-snap-mini-row">
                  <strong className="sd-mono">{order.num}</strong>
                  <span>{order.customer}</span>
                  <span className="sd-mono sd-right">{order.total}</span>
                  <em className={`sd-snap-status is-${order.status.toLowerCase()}`}>{order.status}</em>
                </div>
              ))}
            </div>
          </div>

          <div className="sd-snap-panel">
            <div className="sd-snap-panel-head">
              <div>
                <h3>Quick actions</h3>
                <p>Common daily store tasks</p>
              </div>
            </div>
            <div className="sd-snap-quick-actions">
              <span className="sd-snap-qa-btn">
                <Plus size={13} /> Add new product
              </span>
              <span className="sd-snap-qa-btn">
                <Upload size={13} /> Bulk import CSV
              </span>
              <span className="sd-snap-qa-btn">
                <Globe size={13} /> Manage domain DNS
              </span>
              <span className="sd-snap-qa-btn">
                <CreditCard size={13} /> M-PESA &amp; Paystack setup
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export function StorefrontDesktopPreview({
  browserRightSlot,
}: {
  browserRightSlot?: React.ReactNode;
}) {
  return (
    <div className="sd-snap-window sf-snap-window">
      <BrowserTopBar url={URL_SUFFIX.storefront} rightSlot={browserRightSlot} />

      <div className="sf-snap-announcement">
        <span>
          Direct from <b>Kilele Retail</b>
        </span>
        <div className="sf-snap-ann-right">
          <span>Call or WhatsApp +254 712 345 678</span>
          <span className="sf-snap-ann-cta">
            Shop Now <ArrowRight size={12} />
          </span>
        </div>
      </div>

      <div className="sf-snap-header">
        <div className="sf-snap-brand-group">
          <Menu size={18} aria-hidden="true" />
          <span className="sf-snap-brand-name">KILELE</span>
          <span className="sf-snap-brand-star" aria-hidden="true">
            <Star size={11} fill="#ffffff" />
          </span>
        </div>

        <div className="sf-snap-search">
          <Search size={15} aria-hidden="true" />
          <span>Search products, categories and brands</span>
        </div>

        <div className="sf-snap-header-actions">
          <span>
            <UserRound size={15} /> Account
          </span>
          <span>
            <Bell size={15} /> Updates
          </span>
          <span className="sf-snap-cart-act">
            <ShoppingCart size={15} /> Cart <b>2</b>
          </span>
        </div>
      </div>

      <div className="sf-snap-container">
        <div className="sf-snap-hero">
          <div className="sf-snap-hero-copy">
            <span className="sf-snap-hero-cat">Phones &amp; Tablets · 01/03</span>
            <h3>Samsung Galaxy A55 5G 256GB</h3>
            <p>
              6.6&quot; Super AMOLED 120Hz display, 50MP OIS triple camera, 5,000mAh battery, and
              IP67 water resistance with Kenyan warranty.
            </p>
            <strong className="sd-mono sf-snap-hero-price">KES 44,500</strong>
            <span className="sf-snap-btn-accent">
              View product <ArrowRight size={13} />
            </span>
          </div>
          <div className="sf-snap-hero-media">
            <div className="sf-snap-device-art" aria-hidden="true">
              <div className="sf-snap-device-phone">
                <div className="sf-snap-device-screen">
                  <Smartphone size={44} strokeWidth={1.5} />
                  <span>Galaxy A55 5G</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="sf-snap-cat-section">
          <div className="sf-snap-cat-head">
            <div>
              <small>Store catalogue</small>
              <h4>All Products</h4>
            </div>
            <span className="sf-snap-link-action">Browse full catalogue →</span>
          </div>

          <div className="sf-snap-cat-tabs">
            <span className="is-active">All Categories</span>
            <span>Phones &amp; Tablets</span>
            <span>TVs &amp; Audio</span>
            <span>Accessories</span>
            <span>Computing</span>
            <span>Home Appliances</span>
          </div>

          <div className="sf-snap-product-grid">
            {STOREFRONT_PRODUCTS.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.name} className="sf-snap-product-card">
                  <div className="sf-snap-product-img">
                    <Icon size={34} strokeWidth={1.5} />
                  </div>
                  <div className="sf-snap-product-body">
                    <small>{item.category} · {item.stockNote}</small>
                    <h5>{item.name}</h5>
                    <strong className="sd-mono">{item.price}</strong>
                    <span className="sf-snap-add-btn">Add to cart</span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeroDesktopShowcase({
  mode,
  onChangeMode,
}: {
  mode: 'dashboard' | 'storefront';
  onChangeMode: (next: 'dashboard' | 'storefront') => void;
}) {
  const browserSwitch = (
    <div className="dm-hero-browser-switch" role="tablist" aria-label="Switch computer screen view">
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'dashboard'}
        className={mode === 'dashboard' ? 'is-active' : ''}
        onClick={() => onChangeMode('dashboard')}
      >
        Seller dashboard
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'storefront'}
        className={mode === 'storefront' ? 'is-active' : ''}
        onClick={() => onChangeMode('storefront')}
      >
        Customer storefront
      </button>
    </div>
  );

  return (
    <DesktopScreenFrame baseWidth={1180} baseHeight={680}>
      {mode === 'storefront' ? (
        <StorefrontDesktopPreview browserRightSlot={browserSwitch} />
      ) : (
        <SnapshotChrome activeTab="overview" browserRightSlot={browserSwitch}>
          <OverviewBody />
        </SnapshotChrome>
      )}
    </DesktopScreenFrame>
  );
}

export function CatalogueDesktopPreview() {
  return (
    <DesktopScreenFrame baseWidth={760} baseHeight={430}>
      <div className="sd-snap-window">
        <BrowserTopBar
          url={URL_SUFFIX.products}
          rightSlot={<span className="sd-snap-demo-tag">28 / 50 products</span>}
        />
        <div className="sd-snap-body">
          <div className="sd-snap-page-head">
            <div>
              <h3>Product catalogue</h3>
              <p>Upload photos, variants, KES pricing &amp; CSV batches</p>
            </div>
            <div className="sd-snap-head-acts">
              <span className="sd-snap-btn-outline">
                <Download size={12} /> CSV template
              </span>
              <span className="sd-snap-btn-primary">
                <Plus size={12} /> Add product
              </span>
            </div>
          </div>
          <div className="sd-snap-panel">
            <table className="sd-snap-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th className="sd-right">Price</th>
                  <th className="sd-right">Stock</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {DEMO_PRODUCTS.slice(0, 4).map((p) => (
                  <tr key={p.sku}>
                    <td>
                      <strong>{p.name}</strong>
                      <small className="sd-mono">{p.sku}</small>
                    </td>
                    <td>{p.category}</td>
                    <td className="sd-right sd-mono">{p.price}</td>
                    <td className="sd-right sd-mono">{p.stock}</td>
                    <td>
                      <em className={`sd-snap-status is-${p.status}`}>{p.label}</em>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DesktopScreenFrame>
  );
}

export function OverviewSnapshot() {
  return (
    <DesktopScreenFrame baseWidth={1180} baseHeight={700}>
      <SnapshotChrome activeTab="overview">
        <OverviewBody />
      </SnapshotChrome>
    </DesktopScreenFrame>
  );
}

export function DashboardSnapshotExplorer({
  activeTab,
  onSelectTab,
}: {
  activeTab: SnapshotTabId;
  onSelectTab: (tab: SnapshotTabId) => void;
}) {
  if (activeTab === 'storefront') {
    return (
      <DesktopScreenFrame baseWidth={1180} baseHeight={680}>
        <StorefrontDesktopPreview />
      </DesktopScreenFrame>
    );
  }

  if (activeTab === 'overview') {
    return (
      <DesktopScreenFrame baseWidth={1180} baseHeight={700}>
        <SnapshotChrome activeTab="overview" onSelectTab={onSelectTab}>
          <OverviewBody />
        </SnapshotChrome>
      </DesktopScreenFrame>
    );
  }

  if (activeTab === 'orders') {
    return (
      <DesktopScreenFrame baseWidth={1180} baseHeight={660}>
        <SnapshotChrome activeTab="orders" onSelectTab={onSelectTab}>
          <div className="sd-snap-order-page">
            <div className="sd-snap-order-hero">
              <div className="sd-snap-order-hero-left">
                <div className="sd-snap-order-hero-ic" aria-hidden="true">
                  <Check size={16} />
                </div>
                <div className="sd-snap-order-hero-main">
                  <span>Order record</span>
                  <h3>Order #DM-4821</h3>
                  <p>
                    <Calendar size={12} aria-hidden="true" /> 26 Nov 2026 · 14:22
                  </p>
                </div>
              </div>
              <div className="sd-snap-order-hero-right">
                <span className="sd-snap-status is-fulfilled">
                  <Check size={12} /> Payment verified
                </span>
                <div className="sd-snap-order-amt">
                  <strong className="sd-mono">KES 4,850</strong>
                  <span>Total amount</span>
                </div>
              </div>
            </div>

            <div className="sd-snap-order-two-col">
              <div className="sd-snap-panel">
                <div className="sd-snap-cust-row">
                  <span className="sd-snap-round-ic" aria-hidden="true">
                    <UserRound size={14} />
                  </span>
                  <div>
                    <small>Customer</small>
                    <strong>Brian Otieno</strong>
                    <span>
                      <Phone size={11} aria-hidden="true" /> +254 712 489 310
                    </span>
                  </div>
                </div>
                <div className="sd-snap-cust-row">
                  <span className="sd-snap-round-ic" aria-hidden="true">
                    <CreditCard size={14} />
                  </span>
                  <div>
                    <small>Payment method</small>
                    <strong>M-PESA · Till / Buy Goods</strong>
                    <span className="sd-mono">Receipt: SLK89X42MP</span>
                  </div>
                </div>
              </div>

              <div className="sd-snap-panel">
                <div className="sd-snap-panel-head">
                  <div>
                    <h3>
                      <MapPin size={13} aria-hidden="true" /> Delivery details
                    </h3>
                    <p>Submitted by buyer at checkout</p>
                  </div>
                </div>
                <div className="sd-snap-deliv-grid">
                  <div>
                    <small>Method</small>
                    <strong>Home delivery</strong>
                  </div>
                  <div>
                    <small>County / Area</small>
                    <strong>Nairobi · Westlands</strong>
                  </div>
                  <div>
                    <small>Address / Landmark</small>
                    <strong>Rhapta Rd, Apt 4B (near TotalEnergies)</strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="sd-snap-order-two-col">
              <div className="sd-snap-panel">
                <div className="sd-snap-panel-head">
                  <div>
                    <h3>
                      <Package size={13} aria-hidden="true" /> Order items
                    </h3>
                  </div>
                  <span className="sd-snap-mono-label sd-mono">2 items</span>
                </div>
                <div className="sd-snap-items-list">
                  <div className="sd-snap-item-row">
                    <div>
                      <strong>Oraimo 20000mAh Fast PowerBank</strong>
                      <small className="sd-mono">SKU-ACC-14 · Qty 1</small>
                    </div>
                    <strong className="sd-mono">KES 2,450</strong>
                  </div>
                  <div className="sd-snap-item-row">
                    <div>
                      <strong>Anker USB-C 65W GaN Charger</strong>
                      <small className="sd-mono">SKU-ACC-03 · Qty 1</small>
                    </div>
                    <strong className="sd-mono">KES 2,400</strong>
                  </div>
                </div>
              </div>

              <div className="sd-snap-panel">
                <div className="sd-snap-panel-head">
                  <div>
                    <h3>
                      <Zap size={13} aria-hidden="true" /> Request customer payment
                    </h3>
                    <p>M-PESA STK Push configuration</p>
                  </div>
                </div>
                <div className="sd-snap-stk-methods">
                  <div className="sd-snap-stk-opt is-selected">
                    <strong>Till / Buy Goods</strong>
                    <small className="sd-mono">BuyGoods · 842910</small>
                  </div>
                  <div className="sd-snap-stk-opt">
                    <strong>PayBill</strong>
                    <small className="sd-mono">PayBillOnline</small>
                  </div>
                </div>
                <div className="sd-snap-stk-foot">
                  <span className="sd-snap-phone-chip sd-mono">+254 712 489 310</span>
                  <span className="sd-snap-btn-success">
                    <Send size={12} /> Payment verified
                  </span>
                </div>
              </div>
            </div>
          </div>
        </SnapshotChrome>
      </DesktopScreenFrame>
    );
  }

  if (activeTab === 'products') {
    return (
      <DesktopScreenFrame baseWidth={1180} baseHeight={660}>
        <SnapshotChrome activeTab="products" onSelectTab={onSelectTab}>
          <div className="sd-snap-page-head">
            <div>
              <h3>Product catalogue</h3>
              <p>28 of 50 plan products used · 26 published · 2 hidden</p>
            </div>
            <div className="sd-snap-head-acts">
              <span className="sd-snap-btn-outline">
                <Download size={12} /> CSV template
              </span>
              <span className="sd-snap-btn-outline">
                <Upload size={12} /> Bulk CSV / ZIP
              </span>
              <span className="sd-snap-btn-primary">
                <Plus size={12} /> Add product
              </span>
            </div>
          </div>

          <div className="sd-snap-panel">
            <div className="sd-snap-search-mock">
              <Search size={13} aria-hidden="true" />
              <span>Search products by name, SKU or category</span>
            </div>
            <div className="sd-snap-table-wrap">
              <table className="sd-snap-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="sd-right">Price</th>
                    <th className="sd-right">Stock</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {DEMO_PRODUCTS.map((p) => (
                    <tr key={p.sku}>
                      <td>
                        <strong>{p.name}</strong>
                        <small className="sd-mono">{p.sku}</small>
                      </td>
                      <td>{p.category}</td>
                      <td className="sd-right sd-mono">{p.price}</td>
                      <td className="sd-right sd-mono">{p.stock}</td>
                      <td>
                        <em className={`sd-snap-status is-${p.status}`}>{p.label}</em>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </SnapshotChrome>
      </DesktopScreenFrame>
    );
  }

  return (
    <DesktopScreenFrame baseWidth={1180} baseHeight={660}>
      <SnapshotChrome activeTab="domains" onSelectTab={onSelectTab}>
        <div className="sd-snap-page-head">
          <div>
            <h3>Custom domain</h3>
            <p>
              Connect your own domain once to publish your branded buyer storefront.
            </p>
          </div>
        </div>

        <div className="sd-snap-panel sd-snap-domain-add">
          <div className="sd-snap-input-mock sd-mono">yourbusiness.co.ke</div>
          <span className="sd-snap-btn-primary">
            <Plus size={12} /> Connect domain
          </span>
        </div>

        <div className="sd-snap-domain-row">
          <div className="sd-snap-domain-main">
            <Globe size={16} aria-hidden="true" />
            <div>
              <strong>kileleretail.co.ke</strong>
              <small>Primary domain · Storefront ready · SSL active</small>
            </div>
            <em className="sd-snap-status is-fulfilled">Connected</em>
          </div>
          <div className="sd-snap-domain-links">
            <span>
              <ExternalLink size={12} /> Visit storefront
            </span>
          </div>
        </div>

        <div className="sd-snap-panel">
          <div className="sd-snap-panel-head">
            <div>
              <h3>DNS records for kileleretail.co.ke</h3>
              <p>Add these records at your domain registrar</p>
            </div>
            <span className="sd-snap-mono-label sd-mono">2 records</span>
          </div>

          <table className="sd-snap-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Host / Name</th>
                <th>Value / Points to</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <span className="sd-snap-dns-type sd-mono">A</span>
                </td>
                <td className="sd-mono">@</td>
                <td>
                  <div className="sd-snap-dns-val">
                    <code className="sd-mono">76.76.21.21</code>
                    <Copy size={12} aria-hidden="true" />
                  </div>
                </td>
              </tr>
              <tr>
                <td>
                  <span className="sd-snap-dns-type sd-mono">CNAME</span>
                </td>
                <td className="sd-mono">www</td>
                <td>
                  <div className="sd-snap-dns-val">
                    <code className="sd-mono">cname.dasmarket.co.ke</code>
                    <Copy size={12} aria-hidden="true" />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </SnapshotChrome>
    </DesktopScreenFrame>
  );
}
