import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  Mail,
  PencilLine,
  Phone,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  TicketPercent,
  Trash2,
  Truck,
  WalletCards,
} from 'lucide-react';
import {
  defaultDelivery,
  defaultPrivacy,
  defaultReturns,
  defaultTerms,
} from './shopPolicyDefaults';

type Props = {
  section: 'policies' | 'coupons';
  shopName?: string;
  shopWhatsappNumber?: string;
  shopContactEmail?: string;
  onNotice?: (message: string) => void;
};

async function responseData(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.error || 'Request failed.');
  return d;
}

const emptyPolicy = {
  contactPhone: '',
  contactEmail: '',
  termsAndConditions: '',
  privacyPolicy: '',
  returnPolicy: '',
  deliveryPolicy: '',
  deliveryHomeFee: 0,
  deliveryPickupFee: 0,
  cashOnDeliveryEnabled: false,
  cashOnPickupEnabled: false,
  faqs: [] as any[],
};

const policySections = [
  { id: 'overview', label: 'Overview', icon: Store, title: 'Shop information' },
  {
    id: 'terms',
    label: 'Terms',
    icon: FileText,
    title: 'Terms & conditions',
    field: 'termsAndConditions',
    hint: 'Explain order acceptance, pricing, payment, warranties and buyer responsibilities.',
  },
  {
    id: 'privacy',
    label: 'Privacy',
    icon: ShieldCheck,
    title: 'Privacy policy',
    field: 'privacyPolicy',
    hint: 'Explain what buyer information you receive, why you use it, how it is protected and how buyers can contact you.',
  },
  {
    id: 'returns',
    label: 'Returns',
    icon: RotateCcw,
    title: 'Returns, refunds & exchanges',
    field: 'returnPolicy',
    hint: 'Set your return window, eligible conditions, refund method, exchange rules and exclusions.',
  },
  {
    id: 'delivery',
    label: 'Delivery',
    icon: Truck,
    title: 'Delivery & collection',
    field: 'deliveryPolicy',
    hint: 'Set delivery areas, fees, estimated timelines, collection arrangements and delays.',
  },
  {
    id: 'cash',
    label: 'Cash payments',
    icon: WalletCards,
    title: 'Cash on delivery & pickup',
    hint: 'Choose whether buyers can pay in cash when an order is delivered or collected.',
  },
  {
    id: 'contact',
    label: 'Contact',
    icon: Phone,
    title: 'Customer contact details',
  },
  {
    id: 'faqs',
    label: 'FAQs',
    icon: FileText,
    title: 'Frequently asked questions',
  },
] as const;

export function SellerShopControls({
  section,
  shopName = 'Your shop',
  shopWhatsappNumber = '',
  shopContactEmail = '',
  onNotice,
}: Props) {
  const [policy, setPolicy] = useState<any>(emptyPolicy);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activePolicy, setActivePolicy] = useState('overview');
  const [preview, setPreview] = useState(true);
  const [faqQuestion, setFaqQuestion] = useState('');
  const [faqAnswer, setFaqAnswer] = useState('');
  const [draft, setDraft] = useState<any>({
    code: '',
    discountType: 'percentage',
    discountValue: '10',
    minimumOrder: '0',
    maxUses: '',
    expiresAt: '',
  });

  const policyDefaults = useMemo(
    () => ({
      termsAndConditions: defaultTerms(shopName),
      privacyPolicy: defaultPrivacy(shopName),
      returnPolicy: defaultReturns(shopName),
      deliveryPolicy: defaultDelivery(shopName),
    }),
    [shopName]
  );

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [a, b] = await Promise.all([
        fetch('/api/store?action=store-settings', {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/store?action=coupons', {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);
      const [pd, cd] = await Promise.all([responseData(a), responseData(b)]);
      const saved = pd.settings || {};
      setPolicy({
        ...emptyPolicy,
        ...saved,
        contactPhone: saved.contactPhone || shopWhatsappNumber,
        contactEmail: saved.contactEmail || shopContactEmail,
        termsAndConditions:
          saved.termsAndConditions || policyDefaults.termsAndConditions,
        privacyPolicy: saved.privacyPolicy || policyDefaults.privacyPolicy,
        returnPolicy: saved.returnPolicy || policyDefaults.returnPolicy,
        deliveryPolicy: saved.deliveryPolicy || policyDefaults.deliveryPolicy,
      });
      setCoupons(cd.coupons || []);
    } catch (e: any) {
      setError(e.message || 'Could not load shop settings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [section, shopName, shopWhatsappNumber, shopContactEmail]);

  async function savePolicies(e?: any) {
    e?.preventDefault();
    setSaving(true);
    setError('');
    try {
      await responseData(
        await fetch('/api/store?action=store-settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(policy),
        })
      );
      onNotice?.('Shop policies and contact details saved and published.');
    } catch (e: any) {
      setError(e.message || 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function addCoupon(e: any) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const d = await responseData(
        await fetch('/api/store?action=coupon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(draft),
        })
      );
      setCoupons((v) => [d.coupon, ...v]);
      setDraft({
        code: '',
        discountType: 'percentage',
        discountValue: '10',
        minimumOrder: '0',
        maxUses: '',
        expiresAt: '',
      });
      onNotice?.('Coupon created and published to your shop.');
    } catch (e: any) {
      setError(e.message || 'Could not create coupon.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleCoupon(c: any) {
    setError('');
    try {
      const d = await responseData(
        await fetch('/api/store?action=coupon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ id: c.id, isActive: !c.is_active }),
        })
      );
      setCoupons((v) => v.map((x) => (x.id === c.id ? d.coupon : x)));
    } catch (e: any) {
      setError(e.message || 'Could not update coupon.');
    }
  }

  async function deleteCoupon(id: string) {
    if (!window.confirm('Delete this coupon?')) return;
    try {
      await responseData(
        await fetch('/api/store?action=coupon&id=' + encodeURIComponent(id), {
          method: 'DELETE',
          credentials: 'same-origin',
        })
      );
      setCoupons((v) => v.filter((x) => x.id !== id));
    } catch (e: any) {
      setError(e.message || 'Could not delete coupon.');
    }
  }

  if (loading) {
    return (
      <div className="seller-loading">
        <span className="seller-spinner" />
        Loading shop controls…
      </div>
    );
  }

  const active =
    policySections.find((x) => x.id === activePolicy) || policySections[0];
  const field = 'field' in active ? active.field : null;
  const content = field ? String(policy[field] || '') : '';
  const update = (key: string, value: any) =>
    setPolicy((p: any) => ({ ...p, [key]: value }));
  const contactPhone =
    policy.contactPhone || shopWhatsappNumber || 'Not added yet';
  const contactEmail = policy.contactEmail || shopContactEmail || 'Not added yet';

  return (
    <section className="seller-shop-controls seller-policy-center">
      {section === 'policies' ? (
        <>
          <header className="seller-policy-heading">
            <div>
              <span className="seller-policy-eyebrow">Storefront settings</span>
              <h2>Shop policies</h2>
              <p>
                Manage the information buyers see before and after placing an order.
                Your shop identity and contact details are automatically shown with
                every policy.
              </p>
            </div>
            <button
              type="button"
              className="seller-primary-btn"
              onClick={() => savePolicies()}
              disabled={saving}
            >
              <Save size={16} />
              {saving ? 'Publishing…' : 'Save & publish'}
            </button>
          </header>

          <div className="seller-policy-identity">
            <div className="seller-policy-shop-icon">
              <Store size={21} />
            </div>
            <div className="seller-policy-shop-copy">
              <strong>{shopName}</strong>
              <span>
                Shop identity · Automatically displayed on buyer-facing policy pages
              </span>
            </div>
            <div className="seller-policy-contact-chip">
              <Phone size={14} />
              {contactPhone}
            </div>
            <div className="seller-policy-contact-chip">
              <Mail size={14} />
              {contactEmail}
            </div>
          </div>

          <div className="seller-policy-layout">
            <nav className="seller-policy-nav" aria-label="Shop policy sections">
              {policySections.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={activePolicy === item.id ? 'active' : ''}
                  onClick={() => setActivePolicy(item.id)}
                >
                  <item.icon size={17} />
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="seller-policy-main">
              <div className="seller-policy-section-head">
                <div>
                  <h3>{active.title}</h3>
                  <p>
                    {activePolicy === 'overview'
                      ? 'Your public shop details and the publishing status of each buyer-facing policy.'
                      : activePolicy === 'contact'
                      ? 'Buyers use these details for order questions, returns and delivery support.'
                      : activePolicy === 'faqs'
                      ? 'Add clear answers to the questions buyers ask most often.'
                      : 'hint' in active
                      ? active.hint
                      : ''}
                  </p>
                </div>
                {activePolicy !== 'overview' && activePolicy !== 'faqs' && (
                  <button
                    type="button"
                    className="seller-policy-preview-toggle"
                    onClick={() => setPreview(!preview)}
                  >
                    <Eye size={15} />
                    {preview ? 'Hide preview' : 'Show preview'}
                  </button>
                )}
              </div>

              {activePolicy === 'overview' && (
                <div className="seller-policy-overview-grid">
                  {policySections
                    .filter((x) => x.id !== 'overview')
                    .map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        onClick={() => setActivePolicy(item.id)}
                        className="seller-policy-overview-card"
                      >
                        <span className="seller-policy-overview-icon">
                          <item.icon size={18} />
                        </span>
                        <strong>{item.title}</strong>
                        <small>
                          {item.id === 'contact'
                            ? 'Shop phone and email'
                            : item.id === 'cash'
                            ? policy.cashOnDeliveryEnabled ||
                              policy.cashOnPickupEnabled
                              ? 'Cash methods enabled'
                              : 'No cash methods enabled'
                            : item.id === 'faqs'
                            ? (policy.faqs || []).length + ' published answers'
                            : String(policy[item.field as string] || '').trim()
                            ? 'Ready to publish'
                            : 'Default draft ready'}
                        </small>
                        <span className="seller-policy-edit">
                          <PencilLine size={13} /> Edit
                        </span>
                      </button>
                    ))}
                </div>
              )}

              {field && (
                <div className="seller-policy-editor-card">
                  <label
                    className="seller-policy-field-label"
                    htmlFor={'policy-' + field}
                  >
                    Your shop policy
                  </label>
                  <textarea
                    id={'policy-' + field}
                    rows={16}
                    maxLength={
                      field === 'termsAndConditions' || field === 'privacyPolicy'
                        ? 20000
                        : 12000
                    }
                    value={content}
                    onChange={(e) => update(field, e.target.value)}
                  />
                  <div className="seller-policy-editor-foot">
                    <span>
                      {content.length.toLocaleString()} characters · Buyers see the
                      published text
                    </span>
                    <button
                      type="button"
                      className="seller-policy-reset"
                      onClick={() =>
                        update(
                          field,
                          policyDefaults[field as keyof typeof policyDefaults]
                        )
                      }
                    >
                      Restore suggested draft
                    </button>
                  </div>
                </div>
              )}

              {activePolicy === 'contact' && (
                <div className="seller-policy-contact-form">
                  <label>
                    Customer support phone
                    <input
                      type="tel"
                      value={policy.contactPhone || ''}
                      onChange={(e) => update('contactPhone', e.target.value)}
                      placeholder="0712 345 678 or +254712345678"
                    />
                    <small>
                      Defaults to the WhatsApp number saved in Shop Settings. This
                      number appears on policy pages and shop contact links.
                    </small>
                  </label>
                  <label>
                    Customer support email
                    <input
                      type="email"
                      value={policy.contactEmail || ''}
                      onChange={(e) => update('contactEmail', e.target.value)}
                      placeholder="support@yourshop.co.ke"
                    />
                    <small>
                      Defaults to the shop email address when one is available.
                    </small>
                  </label>
                  <div className="seller-policy-contact-preview">
                    <strong>Buyer-facing contact card</strong>
                    <b>{shopName}</b>
                    <span>
                      <Phone size={14} />
                      {contactPhone}
                    </span>
                    <span>
                      <Mail size={14} />
                      {contactEmail}
                    </span>
                  </div>
                </div>
              )}

              {activePolicy === 'delivery' && (
                <div className="seller-policy-fees">
                  <h4>Checkout delivery charges</h4>
                  <p>
                    These charges are added automatically to the buyer’s checkout
                    total and saved with each order. Enter 0 for free delivery or
                    collection.
                  </p>
                  <label>
                    Home delivery fee (KES)
                    <input
                      type="number"
                      min="0"
                      max="1000000"
                      step="0.01"
                      value={policy.deliveryHomeFee ?? 0}
                      onChange={(e) => update('deliveryHomeFee', e.target.value)}
                    />
                  </label>
                  <label>
                    Pickup / collection fee (KES)
                    <input
                      type="number"
                      min="0"
                      max="1000000"
                      step="0.01"
                      value={policy.deliveryPickupFee ?? 0}
                      onChange={(e) => update('deliveryPickupFee', e.target.value)}
                    />
                  </label>
                </div>
              )}

              {activePolicy === 'cash' && (
                <div className="seller-cash-payment-settings seller-cash-payment-settings-page">
                  <p>
                    Enable only the cash methods your shop can reliably support.
                    Buyers will see the relevant option at checkout only when it is
                    enabled here. Both options are off by default.
                  </p>
                  <label className="seller-cash-payment-toggle">
                    <input
                      type="checkbox"
                      checked={!!policy.cashOnDeliveryEnabled}
                      onChange={(e) =>
                        update('cashOnDeliveryEnabled', e.target.checked)
                      }
                    />
                    <span>
                      <strong>Accept cash on delivery (COD)</strong>
                      <small>
                        Buyers can pay in cash when their home-delivery order
                        arrives. This option applies to home delivery.
                      </small>
                    </span>
                  </label>
                  <label className="seller-cash-payment-toggle">
                    <input
                      type="checkbox"
                      checked={!!policy.cashOnPickupEnabled}
                      onChange={(e) =>
                        update('cashOnPickupEnabled', e.target.checked)
                      }
                    />
                    <span>
                      <strong>Accept pay on pickup (POD)</strong>
                      <small>
                        Buyers can pay in cash when they collect their order. This
                        option applies to pickup / collection.
                      </small>
                    </span>
                  </label>
                  <div className="seller-cash-payment-note">
                    <ShieldCheck size={17} />
                    <span>
                      Remember to click <strong>Save &amp; publish</strong> above.
                      The checkout will not offer a cash method until the setting
                      is saved.
                    </span>
                  </div>
                </div>
              )}

              {activePolicy === 'faqs' && (
                <div className="seller-policy-faqs">
                  <label>
                    Question
                    <input
                      maxLength={240}
                      value={faqQuestion}
                      onChange={(e) => setFaqQuestion(e.target.value)}
                      placeholder="e.g. How long does delivery take?"
                    />
                  </label>
                  <label>
                    Answer
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={faqAnswer}
                      onChange={(e) => setFaqAnswer(e.target.value)}
                      placeholder="Write a clear answer for your customers."
                    />
                  </label>
                  <button
                    type="button"
                    className="seller-secondary-btn"
                    onClick={() => {
                      if (
                        faqQuestion.trim().length < 3 ||
                        faqAnswer.trim().length < 3
                      ) {
                        setError('Enter an FAQ question and answer.');
                        return;
                      }
                      if ((policy.faqs || []).length >= 30) {
                        setError('You can publish up to 30 FAQs.');
                        return;
                      }
                      update('faqs', [
                        ...(policy.faqs || []),
                        {
                          question: faqQuestion.trim(),
                          answer: faqAnswer.trim(),
                        },
                      ]);
                      setFaqQuestion('');
                      setFaqAnswer('');
                      setError('');
                    }}
                  >
                    <Plus size={14} /> Add FAQ
                  </button>
                  {(policy.faqs || []).map((faq: any, index: number) => (
                    <article className="seller-policy-faq-row" key={index}>
                      <div>
                        <strong>{faq.question}</strong>
                        <p>{faq.answer}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          update(
                            'faqs',
                            policy.faqs.filter((_: any, i: number) => i !== index)
                          )
                        }
                        aria-label="Remove FAQ"
                      >
                        <Trash2 size={15} />
                      </button>
                    </article>
                  ))}
                </div>
              )}

              {preview &&
                activePolicy !== 'overview' &&
                activePolicy !== 'faqs' && (
                  <aside className="seller-policy-live-preview">
                    <div className="seller-policy-preview-top">
                      <span>
                        <Eye size={14} /> Buyer preview
                      </span>
                      <CheckCircle2 size={17} />
                    </div>
                    <div className="seller-policy-preview-brand">
                      <span>{shopName}</span>
                      <small>Shop policy</small>
                    </div>
                    <h4>{active.title}</h4>
                    {activePolicy === 'contact' ? (
                      <>
                        <p>{shopName}</p>
                        <p>Phone: {contactPhone}</p>
                        <p>Email: {contactEmail}</p>
                      </>
                    ) : (
                      <p className="seller-policy-preview-text">{content}</p>
                    )}
                    <div className="seller-policy-preview-contact">
                      <Phone size={13} />
                      {contactPhone}
                      <span>·</span>
                      <Mail size={13} />
                      {contactEmail}
                    </div>
                  </aside>
                )}

              <div className="seller-policy-bottom-actions">
                <span>
                  <ShieldCheck size={15} /> DASMARKET minimum platform notices
                  remain visible to buyers and cannot be removed.
                </span>
                <button
                  type="button"
                  className="seller-primary-btn"
                  onClick={() => savePolicies()}
                  disabled={saving}
                >
                  <Save size={15} />
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="seller-page-heading">
            <div>
              <h2>Coupons &amp; promotions</h2>
              <p>
                Create discount codes buyers can view and redeem during checkout.
              </p>
            </div>
          </div>

          <form className="seller-editor seller-settings-form" onSubmit={addCoupon}>
            <h3>
              <TicketPercent size={17} /> Create a coupon
            </h3>
            <label>
              Coupon code
              <input
                required
                maxLength={32}
                value={draft.code}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    code: e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9_-]/g, ''),
                  })
                }
                placeholder="WELCOME10"
              />
            </label>
            <label>
              Discount type
              <select
                value={draft.discountType}
                onChange={(e) =>
                  setDraft({ ...draft, discountType: e.target.value })
                }
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed amount (KES)</option>
              </select>
            </label>
            <label>
              Discount value
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={draft.discountValue}
                onChange={(e) =>
                  setDraft({ ...draft, discountValue: e.target.value })
                }
              />
            </label>
            <label>
              Minimum order (KES)
              <input
                type="number"
                min="0"
                step="1"
                value={draft.minimumOrder}
                onChange={(e) =>
                  setDraft({ ...draft, minimumOrder: e.target.value })
                }
              />
            </label>
            <label>
              Maximum redemptions
              <input
                type="number"
                min="1"
                step="1"
                value={draft.maxUses}
                onChange={(e) => setDraft({ ...draft, maxUses: e.target.value })}
                placeholder="Unlimited"
              />
            </label>
            <label>
              Expiry date
              <input
                type="date"
                value={draft.expiresAt}
                onChange={(e) =>
                  setDraft({ ...draft, expiresAt: e.target.value })
                }
              />
            </label>
            <button className="seller-primary-btn" disabled={saving}>
              <Plus size={15} />
              {saving ? 'Saving…' : 'Create coupon'}
            </button>
          </form>

          <div className="seller-table-panel">
            <div className="seller-table-scroll">
              <table className="seller-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Offer</th>
                    <th>Redemptions</th>
                    <th>Expiry</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {coupons.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong className="sd-mono">{c.code}</strong>
                      </td>
                      <td>
                        {c.discount_type === 'percentage'
                          ? c.discount_value + '% off'
                          : 'KES ' +
                            Number(c.discount_value).toLocaleString('en-KE') +
                            ' off'}
                        <small>
                          Minimum KES{' '}
                          {(
                            Number(c.minimum_order_minor || 0) / 100
                          ).toLocaleString('en-KE')}
                        </small>
                      </td>
                      <td className="sd-mono">
                        {c.used_count}
                        {c.max_uses ? ' / ' + c.max_uses : ' / ∞'}
                      </td>
                      <td>
                        {c.expires_at
                          ? new Date(c.expires_at).toLocaleDateString('en-KE')
                          : 'No expiry'}
                      </td>
                      <td>
                        <span
                          className={
                            c.is_active
                              ? 'seller-status-success'
                              : 'seller-status-muted'
                          }
                        >
                          {c.is_active ? 'Active' : 'Paused'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="seller-secondary-btn"
                          onClick={() => toggleCoupon(c)}
                        >
                          {c.is_active ? 'Pause' : 'Activate'}
                        </button>{' '}
                        <button
                          type="button"
                          className="seller-secondary-btn"
                          onClick={() => deleteCoupon(c.id)}
                          aria-label="Delete coupon"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!coupons.length && (
                <p className="seller-empty">
                  No coupons yet. Create your first discount code above.
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {error && (
        <p className="auth-message error seller-alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
