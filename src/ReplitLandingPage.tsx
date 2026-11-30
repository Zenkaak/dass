import { useEffect, useState } from 'react';
import './replit-landing.css';
import heroWorkspacePhoto from './assets/images/hero_commerce_workspace_1796030772651.jpg';
import {
  CatalogueDesktopPreview,
  DashboardSnapshotExplorer,
  DesktopScreenFrame,
  StorefrontDesktopPreview,
  type SnapshotTabId,
} from './DashboardSnapshotPreview';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Globe,
  Layers,
  MapPin,
  Menu,
  MessageSquare,
  PackageCheck,
  Palette,
  ShieldCheck,
  Store,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PwaInstall';

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className={compact ? 'dm-brand dm-brand-compact' : 'dm-brand'} href="/" aria-label="DASMARKET home">
      <svg className="dm-brand-mark" viewBox="0 0 40 40" role="img" aria-label="DASMARKET mark">
        <rect x="1" y="1" width="38" height="38" rx="9" fill="#0068B5" />
        <path
          d="M11 10h8.8c6.7 0 11.2 4.1 11.2 10s-4.5 10-11.2 10H11V10Zm8.3 15.6c3.8 0 6.1-2 6.1-5.6s-2.3-5.6-6.1-5.6h-2.8v11.2h2.8Z"
          fill="#ffffff"
        />
        <rect x="28" y="9" width="3.2" height="8" rx="1" fill="#f59e0b" />
      </svg>
      <span className="dm-brand-word">DASMARKET</span>
    </a>
  );
}

const HERO_CHECKS = [
  'Dedicated storefront on dasmarket.co.ke or your own .co.ke domain',
  'M-PESA Till, PayBill STK push & Paystack card payments',
  'KES pricing, stock quantities & bulk CSV/ZIP product import',
  'Kenyan county, sub-county, estate & pickup order ledger',
] as const;

const STATS_BAR = [
  {
    icon: Store,
    value: '100%',
    label: 'Isolated shop per business',
  },
  {
    icon: Wallet,
    value: 'M-PESA',
    label: 'Till, PayBill STK & cards ready',
  },
  {
    icon: PackageCheck,
    value: '1 Workspace',
    label: 'Storefront, stock & orders',
  },
  {
    icon: Globe,
    value: '.co.ke',
    label: 'Instant URL or custom domain',
  },
] as const;

const SNAPSHOT_TABS: Array<{
  id: SnapshotTabId;
  label: string;
  summary: string;
}> = [
  {
    id: 'overview',
    label: 'Seller overview',
    summary: 'Daily sales value, pending fulfilment counts, 7-day trend chart, and recent orders on one screen.',
  },
  {
    id: 'storefront',
    label: 'Customer storefront',
    summary: 'Your branded public shop with search, category filters, featured spotlight, KES pricing, and WhatsApp.',
  },
  {
    id: 'orders',
    label: 'Orders & M-PESA',
    summary: 'Verify M-PESA receipts, issue Till or PayBill STK prompts, and review Nairobi & countrywide delivery zones.',
  },
  {
    id: 'products',
    label: 'Product catalogue',
    summary: 'Manage KES pricing, live stock counts, SKU search, and bulk CSV or ZIP image batches.',
  },
  {
    id: 'domains',
    label: 'Custom domain',
    summary: 'Point any .co.ke or .com domain using guided A and CNAME DNS records with automatic SSL.',
  },
];

const BENTO_FEATURES = [
  {
    icon: Wallet,
    wide: true,
    title: 'M-PESA Till, PayBill STK & Paystack Verification',
    body: 'Connect your business Till or PayBill alongside Paystack card checkout, verify payment status on every order, and match M-PESA receipts before packing.',
  },
  {
    icon: Globe,
    wide: true,
    title: 'Instant Storefront URL or Custom .co.ke Domain',
    body: 'Share yourshop.dasmarket.co.ke immediately across WhatsApp and social channels, or map your own .co.ke or .com domain anytime with guided DNS records.',
  },
  {
    icon: Palette,
    wide: false,
    title: 'Store Theme & Logo',
    body: 'Upload your brand mark and choose a storefront accent colour that carries cleanly through your buyer shop.',
  },
  {
    icon: MapPin,
    wide: false,
    title: 'County & Estate Delivery',
    body: 'Set home delivery and pickup fees while capturing county, sub-county, estate, and exact landmarks at checkout.',
  },
  {
    icon: Tag,
    wide: false,
    title: 'Promo Codes & Policies',
    body: 'Create discount vouchers and publish clear delivery, return, privacy, and terms pages for buyer confidence.',
  },
  {
    icon: MessageSquare,
    wide: false,
    title: 'Buyer Accounts & Order Chat',
    body: 'Let returning buyers track active orders, save wishlists, and message your shop directly on individual orders.',
  },
] as const;

const STEPS = [
  {
    num: '1',
    title: 'Register your business shop',
    body: 'Create your seller account, enter your shop name, and claim your dedicated DASMARKET storefront link.',
  },
  {
    num: '2',
    title: 'Add catalogue & M-PESA',
    body: 'Upload products with KES prices and stock counts, set your Till or PayBill number, and configure delivery zones.',
  },
  {
    num: '3',
    title: 'Publish & fulfil orders',
    body: 'Share your storefront or connected custom domain with customers and verify payments before dispatching.',
  },
] as const;

const GUIDES = [
  { href: '/create-online-store', label: 'How to create an online store' },
  { href: '/ecommerce-platform', label: 'DASMARKET ecommerce platform' },
  { href: '/sell-online-with-mpesa', label: 'M-PESA merchant payment setup' },
  { href: '/custom-domain-online-store', label: 'Connecting a custom domain' },
  { href: '/online-store-management', label: 'Managing products and orders' },
] as const;

const FAQS = [
  {
    q: 'How do I create an online shop in Kenya?',
    a: 'Create a DASMARKET seller account, choose your shop name, add products and shop details, configure supported payment options, then publish and share your storefront address.',
  },
  {
    q: 'Can I use my own domain for my online store?',
    a: 'Yes. You start with a shareable DASMARKET shop address immediately and can connect a .co.ke or .com domain you already own anytime inside your seller dashboard.',
  },
  {
    q: 'Can customers pay with M-PESA?',
    a: 'Sellers can configure supported M-PESA merchant Till or PayBill details as well as Paystack card checkout. Available payment methods at checkout depend on your shop configuration.',
  },
  {
    q: 'Can I manage products and orders from one dashboard?',
    a: 'Yes. Your seller workspace keeps products, stock levels, customer orders, payment verification, shop policies, and domain settings together under one account.',
  },
] as const;

export function ReplitLandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeSnapshot, setActiveSnapshot] = useState<SnapshotTabId>('overview');
  const [openFaq, setOpenFaq] = useState<number>(0);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const closeMenu = () => setMenuOpen(false);
  const currentTab = SNAPSHOT_TABS.find((t) => t.id === activeSnapshot) || SNAPSHOT_TABS[0];

  return (
    <div className="dm-land" id="top">
      {/* Strict 3-Zone Top Bar transitioning cleanly from Hero Overlay to Frosted Light Bar */}
      <header className={scrolled ? 'dm-nav-wrap is-scrolled' : 'dm-nav-wrap is-overlay'}>
        <div className="dm-nav dm-container">
          <Brand />

          <nav className={menuOpen ? 'dm-nav-links is-open' : 'dm-nav-links'} aria-label="Primary navigation">
            <a href="#workspace" onClick={closeMenu}>Screens</a>
            <a href="#capabilities" onClick={closeMenu}>Features</a>
            <a href="#how-it-works" onClick={closeMenu}>How it works</a>
            <a href="#faq" onClick={closeMenu}>FAQ</a>
            <a href="/login" onClick={closeMenu} data-testid="link-sign-in">Sign in</a>
            <a className="dm-mobile-cta" href="/signup" onClick={closeMenu}>
              Create your shop <ArrowRight size={15} />
            </a>
          </nav>

          <div className="dm-nav-action-zone">
            <a className="dm-btn dm-btn-primary dm-nav-cta" href="/signup">
              Create your shop
            </a>
            <button
              className="dm-mobile-toggle"
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              data-testid="button-mobile-menu"
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* 1. Full-Bleed Editorial Hero Stage with Scrim Overlay */}
        <section className="dm-hero-photo" aria-labelledby="hero-title">
          <img
            className="dm-hero-photo-img"
            src={heroWorkspacePhoto}
            alt="Merchant preparing retail orders beside a laptop workspace"
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
          />
          <div className="dm-hero-photo-overlay" aria-hidden="true" />

          <div className="dm-container dm-hero-photo-inner">
            <div className="dm-hero-photo-content">
              <p className="dm-eyebrow dm-hero-eyebrow">DASMARKET workspace</p>
              <h1 id="hero-title">
                Your own online shop, <span>built to sell cleanly.</span>
              </h1>
              <p className="dm-hero-lead">
                Launch a dedicated buyer storefront in KES and run catalogue stock, M-PESA
                verification, county delivery, and custom domains from one place.
              </p>

              <ul className="dm-hero-checks">
                {HERO_CHECKS.map((line) => (
                  <li key={line}>
                    <Check size={16} aria-hidden="true" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className="dm-hero-actions">
                <a className="dm-btn dm-btn-primary dm-btn-lg" href="/signup" data-testid="button-start-shop">
                  Create your shop <ArrowRight size={16} />
                </a>
                <a className="dm-btn dm-btn-ghost-photo dm-btn-lg" href="/login" data-testid="button-hero-sign-in">
                  Sign in
                </a>
                <PWAInstallButton variant="landing" />
              </div>
            </div>
          </div>
        </section>

        {/* Overlapping 4-Column Proof Bar */}
        <div className="dm-container dm-stats-wrap">
          <div className="dm-stats-panel" aria-label="Platform highlights">
            {STATS_BAR.map((stat) => {
              const Icon = stat.icon;
              return (
                <div className="dm-statp-item" key={stat.value}>
                  <div className="dm-statp-ico" aria-hidden="true">
                    <Icon size={20} />
                  </div>
                  <div>
                    <div className="dm-statp-value dm-mono">{stat.value}</div>
                    <div className="dm-statp-label">{stat.label}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 2. Interactive Software Tour & Live Desktop Previews */}
        <section className="dm-section" id="workspace" aria-labelledby="workspace-heading">
          <div className="dm-container">
            <div className="dm-section-center">
              <p className="dm-eyebrow">Take a look inside</p>
              <h2 id="workspace-heading">The actual storefront &amp; dashboard, not a mockup</h2>
              <p className="dm-section-lead">
                Switch between your five daily workspace screens—from live analytics and buyer
                storefront to M-PESA order verification and custom DNS records.
              </p>
            </div>

            <div className="dm-snap-explorer">
              <div className="dm-workflow-tabs" role="tablist" aria-label="DASMARKET desktop screens">
                {SNAPSHOT_TABS.map((item) => {
                  const selected = item.id === currentTab.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={selected ? 'dm-workflow-tab is-active' : 'dm-workflow-tab'}
                      onClick={() => setActiveSnapshot(item.id)}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="dm-snap-stage-note">
                <p>{currentTab.summary}</p>
                <a className="dm-inline-cta" href="/signup">
                  Open this workspace <ArrowRight size={14} />
                </a>
              </div>

              <div className="dm-snap-stage" role="tabpanel">
                <DashboardSnapshotExplorer
                  activeTab={activeSnapshot}
                  onSelectTab={setActiveSnapshot}
                />
              </div>
            </div>

            {/* Alternating Tour Rows showcasing Storefront + Catalogue */}
            <div className="dm-tour-stack">
              <div className="dm-tour-row">
                <div className="dm-tour-text">
                  <p className="dm-eyebrow">Customer storefront</p>
                  <h3>A complete shop your buyers can trust on any screen</h3>
                  <p>
                    Every store launches with a dedicated public URL, live search, category tabs,
                    featured product spotlight, KES pricing, wishlist saving, and direct WhatsApp
                    support—ready to share immediately or map to your own domain.
                  </p>
                  <a className="dm-inline-cta" href="/signup">
                    Launch your buyer storefront <ArrowRight size={14} />
                  </a>
                </div>
                <div className="dm-tour-shot">
                  <div className="dm-shot-frame" aria-label="Customer storefront desktop view">
                    <DesktopScreenFrame baseWidth={1180} baseHeight={680}>
                      <StorefrontDesktopPreview />
                    </DesktopScreenFrame>
                  </div>
                </div>
              </div>

              <div className="dm-tour-row dm-tour-row-rev">
                <div className="dm-tour-text">
                  <p className="dm-eyebrow">Catalogue &amp; inventory</p>
                  <h3>Update KES pricing, stock quantities &amp; CSV imports in minutes</h3>
                  <p>
                    Publish products individually or batch import spreadsheets and image archives via
                    CSV or ZIP. Out-of-stock limits sync automatically with buyer checkout so you
                    never oversell inventory.
                  </p>
                  <a className="dm-inline-cta" href="/online-store-management">
                    Explore catalogue management <ArrowRight size={14} />
                  </a>
                </div>
                <div className="dm-tour-shot">
                  <div className="dm-shot-frame" aria-label="Product catalogue desktop view">
                    <CatalogueDesktopPreview />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Bento Capabilities Grid */}
        <section className="dm-section dm-section-alt" id="capabilities" aria-labelledby="capabilities-heading">
          <div className="dm-container">
            <div className="dm-section-center">
              <p className="dm-eyebrow">Everything included</p>
              <h2 id="capabilities-heading">One system instead of five disconnected tools</h2>
              <p className="dm-section-lead">
                Stop stitching together chat apps, spreadsheets, and manual payment confirmation.
                DASMARKET links your storefront, inventory, M-PESA checks, and fulfilment ledger.
              </p>
            </div>

            <div className="dm-bento">
              {BENTO_FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <article
                    key={feat.title}
                    className={feat.wide ? 'dm-bento-item dm-bento-md' : 'dm-bento-item'}
                  >
                    <div className="dm-bento-ico" aria-hidden="true">
                      <Icon size={20} />
                    </div>
                    <h3>{feat.title}</h3>
                    <p>{feat.body}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. Three-Step Onboarding + FAQ & Platform Guides */}
        <section className="dm-section" id="how-it-works" aria-labelledby="steps-heading">
          <div className="dm-container">
            <div className="dm-section-center">
              <p className="dm-eyebrow">How it works</p>
              <h2 id="steps-heading">Up and selling without the busywork</h2>
            </div>

            <div className="dm-steps">
              {STEPS.map((step) => (
                <article key={step.num} className="dm-step">
                  <div className="dm-step-num dm-mono">{step.num}</div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </article>
              ))}
            </div>

            <div className="dm-faq-layout" id="faq" aria-labelledby="faq-heading">
              <div className="dm-faq-intro">
                <p className="dm-eyebrow">Common questions</p>
                <h2 id="faq-heading">Clear answers before you launch.</h2>
                <p>
                  Your business stays in complete control of products, pricing, policies, and
                  customer fulfilment while DASMARKET powers your storefront and order ledger.
                </p>

                <div className="dm-guide-links" aria-label="Platform guides">
                  <span className="dm-guide-links-label">Platform guides</span>
                  {GUIDES.map((guide) => (
                    <a key={guide.href} href={guide.href}>
                      <span>{guide.label}</span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>

              <div className="dm-faq-list">
                {FAQS.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <article key={item.q} className={isOpen ? 'dm-faq-item is-open' : 'dm-faq-item'}>
                      <button
                        type="button"
                        className="dm-faq-trigger"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      >
                        <span>{item.q}</span>
                        <ChevronDown size={18} aria-hidden="true" />
                      </button>
                      {isOpen && <p className="dm-faq-answer">{item.a}</p>}
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 5. Dotted Cobalt Conversion Band */}
        <section className="dm-cta-section" aria-labelledby="cta-heading">
          <div className="dm-container">
            <div className="dm-cta-band">
              <h2 id="cta-heading">Ready to bring your store together?</h2>
              <p>
                Create your merchant account, publish your product catalogue, and accept local
                M-PESA and card orders cleanly from one workspace.
              </p>
              <div className="dm-cta-actions">
                <a className="dm-btn dm-btn-contrast dm-btn-lg" href="/signup">
                  Create your shop <ArrowRight size={16} />
                </a>
                <a className="dm-btn dm-btn-ghost-photo dm-btn-lg" href="/contact/">
                  Talk to us
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Architectural Footer */}
      <footer className="dm-footer">
        <div className="dm-footer-blob" aria-hidden="true" />
        <div className="dm-container">
          <div className="dm-footer-inner">
            <div className="dm-footer-brand">
              <div className="dm-footer-brand-head">
                <Brand compact />
                <span className="dm-footer-copy">© 2026 DASMARKET · Nairobi</span>
              </div>
              <p className="dm-footer-tag">
                Storefronts, M-PESA checkout, and custom domains for Kenyan merchants.
              </p>
            </div>

            <div className="dm-footer-cols">
              <div className="dm-footer-col">
                <div className="dm-footer-col-title">
                  <Layers size={13} aria-hidden="true" />
                  <span>Platform</span>
                </div>
                <a href="#workspace">Screens</a>
                <a href="#capabilities">Features</a>
                <a href="/signup">Create shop</a>
                <a href="/login">Sign in</a>
                <a href="#top">Back to top</a>
              </div>

              <div className="dm-footer-col">
                <div className="dm-footer-col-title">
                  <ShieldCheck size={13} aria-hidden="true" />
                  <span>Guides</span>
                </div>
                <a href="/create-online-store">Create online store</a>
                <a href="/ecommerce-platform">Store platform</a>
                <a href="/sell-online-with-mpesa">M-PESA setup</a>
                <a href="/custom-domain-online-store">Custom domains</a>
                <a href="/online-store-management">Orders &amp; stock</a>
              </div>

              <div className="dm-footer-col">
                <div className="dm-footer-col-title">
                  <MessageSquare size={13} aria-hidden="true" />
                  <span>Support</span>
                </div>
                <a href="mailto:support@dasmarket.co.ke">support@dasmarket.co.ke</a>
                <a href="tel:+254758884861">+254 758 884 861</a>
                <a href="https://wa.me/254758884861" target="_blank" rel="noreferrer">
                  WhatsApp Support
                </a>
                <a href="/contact/">Contact</a>
                <div className="dm-footer-inline-links">
                  <a href="/terms/">Terms</a>
                  <span aria-hidden="true">·</span>
                  <a href="/privacy/">Privacy</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default ReplitLandingPage;
