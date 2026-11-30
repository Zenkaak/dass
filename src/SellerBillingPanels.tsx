import { useEffect, useState } from "react";
import { ArrowLeft, Check, CreditCard, ShieldCheck } from "lucide-react";

async function readApiResponse(response: Response) {
  const raw = await response.text();
  let data: any = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {
      error: response.ok
        ? "The server returned an unreadable response."
        : `Server error (HTTP ${response.status}). Please retry and share the time if it continues.`,
    };
  }
  if (!response.ok && !data.error) data.error = `Request failed (HTTP ${response.status}).`;
  return data;
}

export function SellerSubscriptionsPanel({
  data,
  onRefresh,
  phone,
  checkoutPlanId,
  onCheckout,
  onBack,
}: {
  data: any;
  onRefresh: () => void;
  phone?: string;
  checkoutPlanId?: string;
  onCheckout: (id: string) => void;
  onBack: () => void;
}) {
  const [selected, setSelected] = useState(checkoutPlanId || "");
  const [mobile, setMobile] = useState(phone || "");
  const [billingEmail, setBillingEmail] = useState(String(data?.billingEmail || ""));
  const [billingSaving, setBillingSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now());

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const paymentReturn = String(params.get("payment") || "").toLowerCase();
      const reason = String(params.get("reason") || "").toLowerCase();
      if (!paymentReturn || params.get("subscription") !== "1") return;
      if (paymentReturn === "processing") {
        setMessage("Paystack verified your card checkout. Confirming your subscription activation…");
      } else if (paymentReturn === "cancelled" || paymentReturn === "failed") {
        const detail =
          reason === "3ds_authentication_failed"
            ? "3-D Secure cardholder authentication was not completed or failed verification."
            : reason === "cardholder_unauthorized"
            ? "Your card issuer declined authorization."
            : reason === "provider_unauthorized"
            ? "Paystack rejected authorization for this payment check."
            : "Card payment was not completed.";
        setError(detail + " Choose a plan to retry.");
      } else if (paymentReturn === "pending") {
        setMessage("Your subscription card payment is still awaiting Paystack confirmation.");
      }
    } catch {}
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (phone && !mobile) setMobile(phone);
  }, [phone, mobile]);

  useEffect(() => {
    setSelected(checkoutPlanId || "");
  }, [checkoutPlanId]);

  useEffect(() => {
    setBillingEmail(String(data?.billingEmail || ""));
  }, [data?.billingEmail]);

  const plans = (data?.plans || []).filter((p: any) => p.is_active !== false);
  const lifetimePlan = plans.find((p: any) => p.code === "lifetime-license");
  const recurringPlans = plans.filter((p: any) => p.code !== "lifetime-license");
  const trialDays = Math.max(0, Math.min(30, Number(data?.trialDays ?? 7)));
  const current = data?.subscription;
  const ownsLifetime = current?.code === "lifetime-license";
  const trialEnd = current?.trial_ends_at || current?.current_period_end;
  const trialRemaining = Math.max(0, new Date(trialEnd || 0).getTime() - clock);
  const trialExpired = current?.status === "trialing" && trialRemaining <= 0;
  const trialCountdown =
    Math.floor(trialRemaining / 86400000) +
    "d " +
    Math.floor((trialRemaining % 86400000) / 3600000) +
    "h " +
    Math.floor((trialRemaining % 3600000) / 60000) +
    "m " +
    Math.floor((trialRemaining % 60000) / 1000) +
    "s";
  const payment = data?.lastPayment;

  async function pay() {
    if (!selected) {
      setError("Choose a subscription plan first.");
      return;
    }
    if (!mobile.trim()) {
      setError("Enter the M-PESA phone number to receive the STK prompt.");
      return;
    }
    setSending(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/merchant?action=subscription-stk", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: selected, phone: mobile.trim() }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not send M-PESA prompt.");
      setMessage(d.message || "M-PESA prompt sent. Enter your PIN to complete payment.");
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  async function saveBillingEmail() {
    const value = billingEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError("Enter a valid billing email address.");
      return;
    }
    setBillingSaving(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/merchant?action=subscription-billing-email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billingEmail: value }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not save billing email.");
      setBillingEmail(d.billingEmail || value);
      setMessage("Billing email saved for this shop.");
    } catch (e: any) {
      setError(e.message || "Could not save billing email.");
    } finally {
      setBillingSaving(false);
    }
  }

  async function payCard() {
    if (!selected) {
      setError("Choose a subscription plan first.");
      return;
    }
    setSending(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/merchant?action=subscription-paystack", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: selected }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not start card checkout.");
      if (!d.authorizationUrl) throw Error("Paystack did not return a secure checkout URL.");
      window.location.assign(d.authorizationUrl);
    } catch (e: any) {
      setError(e.message);
      setSending(false);
    }
  }

  useEffect(() => {
    if (payment?.status !== "pending" && payment?.status !== "initiated") return;
    const timer = window.setInterval(() => {
      if (!document.hidden) onRefresh();
    }, 10000);
    const onVis = () => {
      if (!document.hidden) onRefresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [payment?.status, onRefresh]);

  const selectedPlan = plans.find((p: any) => p.id === selected);

  return (
    <section className={"seller-subscriptions" + (checkoutPlanId ? " is-checkout-route" : "")}>
      <div className="seller-page-heading">
        <div>
          <span className="seller-sub-eyebrow">Shop billing</span>
          <h2>Subscription access</h2>
          <p>
            Choose a recurring subscription or pay once for a lifetime platform-use licence. Hosting,
            domains and optional maintenance remain separate.
          </p>
        </div>
        <span className={"seller-sub-status " + (current?.status === "active" ? "active" : "")}>
          {current?.status === "active"
            ? "Active subscription"
            : trialExpired
            ? "Trial expired"
            : current?.status === "trialing"
            ? "Free trial"
            : current?.status || "No subscription"}
        </span>
      </div>

      <div className="seller-sub-trial">
        <div className="seller-sub-trial-icon">
          <CreditCard size={20} />
        </div>
        <div>
          <strong>
            {trialDays > 0
              ? `${trialDays}-day free trial for new sellers`
              : "No free trial for new sellers"}
          </strong>
          <p>
            Your customer sales remain commission-free. Subscription fees are paid separately to
            DASMARKET.
          </p>
        </div>
        <span className="seller-sub-trial-tag">0% commission</span>
      </div>

      {current && (
        <div className="seller-sub-selection">
          <div>
            <span>Current plan</span>
            <strong>
              {current.name} ·{" "}
              {ownsLifetime
                ? "Lifetime licence"
                : current.status === "trialing"
                ? "Free trial"
                : current.status === "active"
                ? "Paid subscription"
                : current.status}
            </strong>
            <small>
              {ownsLifetime
                ? "One-time payment · lifetime platform-use access"
                : current.status === "trialing"
                ? "Trial ends: " +
                  new Date(current.trial_ends_at || current.current_period_end).toLocaleDateString(
                    "en-KE"
                  ) +
                  (trialExpired ? " · expired" : " · " + trialCountdown + " remaining")
                : "Current period ends: " +
                  new Date(current.current_period_end).toLocaleDateString("en-KE")}
            </small>
          </div>
          <span className="seller-sub-current-price sd-num">
            KSh {(Number(current.price_minor || 0) / 100).toLocaleString("en-KE")}{" "}
            {ownsLifetime
              ? "· paid once"
              : "/ " +
                (Number(current.interval_days) === 30
                  ? "month"
                  : Number(current.interval_days) === 90
                  ? "3 months"
                  : Number(current.interval_days) === 180
                  ? "6 months"
                  : "year")}
          </span>
        </div>
      )}

      {payment && (
        <div className={"seller-sub-payment-status " + payment.status}>
          <strong>Latest payment: {payment.status}</strong>
          <span>
            {payment.status === "pending" || payment.status === "initiated"
              ? "A payment is awaiting provider confirmation."
              : payment.status === "succeeded"
              ? "Receipt: " + (payment.provider_receipt || "Verified")
              : payment.status === "failed" || payment.status === "cancelled"
              ? "You can try again by selecting a plan."
              : ""}
          </span>
        </div>
      )}

      <div className="seller-sub-benefits">
        <div>
          <strong className="sd-num">0%</strong>
          <span>Sales commission</span>
        </div>
        <div>
          <strong className="sd-num">100%</strong>
          <span>Your customer sales belong to you</span>
        </div>
        <div>
          <strong>Full</strong>
          <span>Access to all features</span>
        </div>
      </div>

      {lifetimePlan && (
        <article
          className={
            "seller-sub-plan featured seller-sub-lifetime-plan " + (ownsLifetime ? "selected" : "")
          }
        >
          <div className="seller-sub-plan-top">
            <div>
              <h3>Lifetime platform licence</h3>
              <span>One payment. No recurring subscription fee.</span>
            </div>
            <span className="seller-sub-popular">One-time</span>
          </div>
          <div className="seller-sub-price">
            <strong className="sd-num">
              KSh {(Number(lifetimePlan.price_minor || 0) / 100).toLocaleString("en-KE")}
            </strong>
            <span>once · lifetime access</span>
          </div>
          <p className="seller-sub-lifetime-copy">
            A lifetime licence to use the full DASMARKET platform for this shop, including all
            standard seller tools and features.
          </p>
          <div className="seller-sub-feature-heading">Included</div>
          <ul>
            <li>
              <Check size={15} />
              Full DASMARKET platform access
            </li>
            <li>
              <Check size={15} />
              Unlimited product listings and staff
            </li>
            <li>
              <Check size={15} />
              Custom domains, analytics and promotions
            </li>
            <li>
              <Check size={15} />
              0% sales commission
            </li>
          </ul>
          <p className="seller-sub-lifetime-exclusions">
            Hosting, domain renewals, third-party services and optional maintenance are charged
            separately.
          </p>
          <button
            type="button"
            disabled={ownsLifetime}
            className={ownsLifetime ? "seller-sub-select selected" : "seller-sub-select"}
            onClick={() => {
              setError("");
              setMessage("");
              onCheckout(lifetimePlan.id);
            }}
          >
            {ownsLifetime ? "Lifetime licence active" : "Buy lifetime licence"}
          </button>
        </article>
      )}

      <div className="seller-sub-plan-grid">
        {recurringPlans.map((plan: any) => (
          <article
            key={plan.id}
            className={
              "seller-sub-plan " +
              (plan.is_featured ? "featured " : "") +
              (selected === plan.id ? "selected" : "")
            }
          >
            <div className="seller-sub-plan-top">
              <div>
                <h3>{plan.name}</h3>
                <span>{plan.description || "Subscription plan"}</span>
              </div>
              {plan.is_featured && <span className="seller-sub-popular">Popular</span>}
            </div>
            <div className="seller-sub-price">
              <strong className="sd-num">
                KSh {(Number(plan.price_minor || 0) / 100).toLocaleString("en-KE")}
              </strong>
              <span>
                /{" "}
                {Number(plan.interval_days) === 30
                  ? "month"
                  : Number(plan.interval_days) === 90
                  ? "3 months"
                  : Number(plan.interval_days) === 180
                  ? "6 months"
                  : "year"}
              </span>
            </div>
            <div className="seller-sub-feature-heading">Everything included</div>
            <ul>
              <li>
                <Check size={15} />
                All DASMARKET features
              </li>
              <li>
                <Check size={15} />
                Unlimited product listings
              </li>
              <li>
                <Check size={15} />
                Full seller dashboard and tools
              </li>
              <li>
                <Check size={15} />
                0% sales commission
              </li>
            </ul>
            <button
              type="button"
              className={selected === plan.id ? "seller-sub-select selected" : "seller-sub-select"}
              onClick={() => {
                setError("");
                setMessage("");
                onCheckout(plan.id);
              }}
            >
              {selected === plan.id ? "Selected plan" : "Choose " + plan.name}
            </button>
          </article>
        ))}
      </div>

      {checkoutPlanId && selected && (
        <section className="seller-sub-checkout-page">
          <div className="seller-sub-checkout-page-top">
            <button type="button" className="seller-secondary-btn" onClick={onBack}>
              <ArrowLeft size={15} /> Back to subscription plans
            </button>
            <span>Secure billing</span>
          </div>
          <div
            className="seller-sub-checkout-modal seller-sub-checkout-standalone"
            role="region"
            aria-labelledby="seller-sub-checkout-title"
          >
            <header>
              <div>
                <span>
                  {selectedPlan?.code === "lifetime-license"
                    ? "One-time licence checkout"
                    : "Subscription checkout"}
                </span>
                <h3 id="seller-sub-checkout-title">
                  {selectedPlan?.code === "lifetime-license"
                    ? "Lifetime platform licence"
                    : selectedPlan?.name || "Selected plan"}
                </h3>
              </div>
            </header>
            <div className="seller-sub-checkout-plan">
              <strong className="sd-num">
                KSh {(Number(selectedPlan?.price_minor || 0) / 100).toLocaleString("en-KE")}
              </strong>
              <span>
                {selectedPlan?.code === "lifetime-license"
                  ? "once · lifetime access"
                  : "/ " +
                    (Number(selectedPlan?.interval_days) === 30
                      ? "month"
                      : Number(selectedPlan?.interval_days) === 90
                      ? "3 months"
                      : Number(selectedPlan?.interval_days) === 180
                      ? "6 months"
                      : "year")}
              </span>
              <small>{selectedPlan?.description || "Subscription plan"}</small>
            </div>
            <label>
              M-PESA phone number
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="07XXXXXXXX or 2547XXXXXXXX"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </label>
            <div className="seller-sub-billing-email">
              <label>
                Billing email for card payments
                <input
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="billing@yourshop.co.ke"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                />
                <small>
                  Used for DASMARKET subscription receipts. Saved separately for this shop; it does
                  not change your login email.
                </small>
              </label>
              <button
                type="button"
                className="seller-secondary-btn"
                disabled={billingSaving || !billingEmail.trim()}
                onClick={saveBillingEmail}
              >
                {billingSaving ? "Saving…" : "Save billing email"}
              </button>
            </div>
            <button
              type="button"
              className="seller-sub-pay-button"
              disabled={!selected || sending || !data?.payment?.configured}
              onClick={pay}
            >
              {sending
                ? "Sending prompt…"
                : selectedPlan?.code === "lifetime-license"
                ? "Pay once with M-PESA"
                : "Pay with M-PESA"}
            </button>
            <button
              type="button"
              className="seller-sub-pay-button"
              disabled={!selected || sending}
              onClick={payCard}
            >
              {sending ? "Opening secure checkout…" : "Pay with Card (Paystack)"}
            </button>
            {!data?.payment?.configured && (
              <p className="seller-sub-modal-warning">
                M-PESA subscription payment destination is not configured yet. Card subscription
                payments are collected by DASMARKET&apos;s central Paystack account; seller
                settlement KYC is not required for subscription fees.
              </p>
            )}
            {error && <div className="auth-message error">{error}</div>}
            {message && <div className="auth-message success">{message}</div>}
            <p className="seller-sub-modal-note">
              Your access is activated only after the payment provider independently confirms the
              payment.
            </p>
          </div>
        </section>
      )}

      <div className="seller-sub-footnote">
        <ShieldCheck size={16} />
        <p>
          <strong>No sales commission.</strong> Customer payments go directly to the seller.
          DASMARKET subscription fees are separate.
        </p>
      </div>
      <p className="seller-sub-review-note">
        Your subscription is activated or changed only after the M-PESA payment is independently
        verified.
      </p>
    </section>
  );
}

export function SellerPaystackPanel() {
  const [config, setConfig] = useState<any>(null);
  const [mode, setMode] = useState("central_subaccount");
  const [email, setEmail] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bank, setBank] = useState({
    businessName: "",
    accountName: "",
    accountNumber: "",
    bankCode: "",
    bankName: "",
  });
  const [kyc, setKyc] = useState<any>(null);
  const [identity, setIdentity] = useState({
    fullName: "",
    idNumber: "",
    phone: "",
    businessName: "",
  });
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);

  async function load() {
    const [a, b] = await Promise.all([
      fetch("/api/merchant?action=paystack-seller", {
        credentials: "same-origin",
        cache: "no-store",
      }),
      fetch("/api/merchant?action=card-kyc", { credentials: "same-origin", cache: "no-store" }),
    ]);
    const ad = await readApiResponse(a);
    const bd = await readApiResponse(b);
    if (!a.ok) throw Error(ad.error || "Could not load Paystack settings");
    if (!b.ok) throw Error(bd.error || "Could not load card KYC status");
    setConfig(ad.paystack);
    setMode(ad.paystack?.accountMode || "central_subaccount");
    setEmail(ad.paystack?.accountEmail || "");
    setKyc(bd.kyc);
    if (bd.kyc?.phone) setIdentity((v) => ({ ...v, phone: bd.kyc.phone }));
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function save(e: any) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/merchant?action=paystack-seller", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountMode: mode, accountEmail: email, secretKey: secret }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not save Paystack settings");
      setSecret("");
      setNotice(
        mode === "own_paystack"
          ? "Your Paystack account was verified and securely connected. No charge was made."
          : "Central DASMARKET Paystack selected and your preference has been saved. Seller settlement onboarding is a separate step; complete it below before accepting card payments for shop orders. Subscription payments do not require a seller subaccount."
      );
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function createSubaccount(e: any) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/merchant?action=paystack-subaccount", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bank),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not create settlement subaccount");
      setNotice(
        d.isVerified
          ? "Paystack has verified the settlement subaccount. Card payments can be enabled."
          : "Subaccount created successfully. Paystack settlement verification is still pending; card payments remain disabled until Paystack confirms it."
      );
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshSubaccountStatus() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/merchant?action=paystack-subaccount-status", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not refresh Paystack settlement status");
      setNotice(
        d.isVerified
          ? "Paystack confirms your settlement account is verified and active."
          : "Paystack has not verified this settlement account yet. Card checkout remains disabled until verification is complete."
      );
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function requestOtp() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/merchant?action=card-kyc-otp", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "request" }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not send verification code");
      setOtpSent(true);
      setNotice(d.message || "Verification code sent.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/merchant?action=card-kyc-otp", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "verify", code: otp }),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Phone verification failed");
      setOtp("");
      setOtpSent(false);
      setNotice("Seller phone verified successfully.");
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadKycDocument(kind: string, file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (file.size > 5242880) throw Error("Each document must be 5 MB or smaller.");
      const start = await fetch("/api/merchant?action=card-kyc-document-upload", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          fileName: file.name,
          contentType: file.type,
          size: file.size,
        }),
      });
      const d = await readApiResponse(start);
      if (!start.ok) throw Error(d.error || "Could not prepare document upload");
      const put = await fetch(d.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!put.ok) throw Error("Secure document upload failed. Please retry.");
      const confirm = await fetch("/api/merchant?action=card-kyc-document-confirm", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          objectKey: d.objectKey,
          contentType: file.type,
          size: file.size,
        }),
      });
      const done = await readApiResponse(confirm);
      if (!confirm.ok) throw Error(done.error || "Could not verify uploaded document");
      setNotice("Document uploaded and verified securely.");
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveKyc(e: any) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/merchant?action=card-kyc", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(identity),
      });
      const d = await readApiResponse(r);
      if (!r.ok) throw Error(d.error || "Could not save KYC details");
      setNotice(
        d.message ||
          "Identity details saved. Supporting documents and phone verification are still required."
      );
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="seller-paystack-onboarding">
      <div className="seller-page-heading">
        <div>
          <h2>Card payments · Paystack</h2>
          <p>
            Connect your own Paystack account or create your seller settlement subaccount
            automatically through the DASMARKET central Paystack API.
          </p>
        </div>
        <span className={"seller-sub-status " + (config?.connectionStatus === "connected" ? "active" : "")}>
          {config?.connectionStatus === "connected" ? "Account connected" : "Setup required"}
        </span>
      </div>

      <form className="seller-editor" onSubmit={save}>
        <label>
          Paystack account mode
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="central_subaccount">
              DASMARKET central account (seller subaccount)
            </option>
            <option value="own_paystack">Connect my own Paystack account</option>
          </select>
        </label>

        {mode === "own_paystack" ? (
          <>
            <label>
              Paystack account email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="billing@example.com"
              />
            </label>
            <label>
              Paystack secret key
              <input
                type="password"
                autoComplete="off"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="sk_test_… or sk_live_…"
              />
              <small>
                Stored encrypted. The key is checked using Paystack&apos;s balance endpoint; no
                payment or transfer is initiated. Never share this key in chat.
              </small>
            </label>
          </>
        ) : (
          <>
            <div className="seller-feature-card">
              <strong>Central Paystack settlement</strong>
              <span>
                Enter your settlement bank details here. DASMARKET verifies the account and creates
                your subaccount through Paystack&apos;s API. Current DASMARKET commission:{" "}
                {Number(config?.centralCommissionPercent ?? 5)}% of eligible card sales.
              </span>
              <em>
                {config?.settlementStatus === "verified"
                  ? "Verified"
                  : config?.settlementStatus === "pending_verification"
                  ? "Pending Paystack verification"
                  : config?.settlementStatus === "action_required"
                  ? "Action required"
                  : config?.subaccountStatus || "not_created"}
              </em>
              {config?.subaccountCode && <small>Subaccount: {config.subaccountCode}</small>}
              {config?.subaccountCode && config?.settlementStatus !== "verified" && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={refreshSubaccountStatus}
                >
                  {busy ? "Checking Paystack…" : "Refresh Paystack verification"}
                </button>
              )}
            </div>

            {!config?.subaccountCode && (
              <div className="seller-paystack-subform">
                <label>
                  Registered business name
                  <input
                    required
                    value={bank.businessName}
                    onChange={(e) => setBank((v) => ({ ...v, businessName: e.target.value }))}
                  />
                </label>
                <label>
                  Bank account holder name
                  <input
                    required
                    value={bank.accountName}
                    onChange={(e) => setBank((v) => ({ ...v, accountName: e.target.value }))}
                  />
                </label>
                <label>
                  Bank code
                  <input
                    required
                    value={bank.bankCode}
                    onChange={(e) => setBank((v) => ({ ...v, bankCode: e.target.value }))}
                    placeholder="Paystack bank code"
                  />
                </label>
                <label>
                  Bank name (for your reference)
                  <input
                    value={bank.bankName}
                    onChange={(e) => setBank((v) => ({ ...v, bankName: e.target.value }))}
                  />
                </label>
                <label>
                  Bank account number
                  <input
                    required
                    inputMode="numeric"
                    value={bank.accountNumber}
                    onChange={(e) =>
                      setBank((v) => ({
                        ...v,
                        accountNumber: e.target.value.replace(/\D/g, ""),
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() => createSubaccount({ preventDefault: () => {} })}
                >
                  {busy ? "Verifying bank and creating…" : "Verify bank & create seller subaccount"}
                </button>
                <small>
                  Bank details are encrypted in DASMARKET storage. The account number is verified
                  directly with Paystack. No payout or charge is initiated by this setup step.
                </small>
              </div>
            )}
          </>
        )}

        <button className="button primary" disabled={busy}>
          {busy
            ? "Saving securely…"
            : mode === "own_paystack"
            ? "Verify and connect Paystack"
            : "Save central account preference"}
        </button>
      </form>

      {config?.webhookUrl && (
        <div className="seller-feature-card">
          <strong>Paystack webhook URL</strong>
          <span>{config.webhookUrl}</span>
          <strong>Return / callback URL</strong>
          <span>{config.callbackUrl}</span>
          <small>
            These shared endpoints identify the correct seller account from the payment reference.
            Add them to your Paystack dashboard only after the feature is deployed and we confirm
            the live URLs.
          </small>
        </div>
      )}

      <div className="seller-page-heading seller-paystack-heading-spaced">
        <div>
          <h2>Card payment KYC</h2>
          <p>Card processing requires identity review and phone verification. M-PESA STK is not affected.</p>
        </div>
        <span className="seller-sub-status">{kyc?.status || "not_submitted"}</span>
      </div>

      <form className="seller-editor" onSubmit={saveKyc}>
        <label>
          Legal full name
          <input
            required
            value={identity.fullName}
            onChange={(e) => setIdentity((v) => ({ ...v, fullName: e.target.value }))}
            placeholder="As shown on your national ID"
          />
        </label>
        <label>
          National ID number
          <input
            required
            value={identity.idNumber}
            onChange={(e) => setIdentity((v) => ({ ...v, idNumber: e.target.value }))}
            placeholder="National ID number"
          />
        </label>
        <label>
          Verified seller phone
          <input
            required
            type="tel"
            value={identity.phone}
            onChange={(e) => setIdentity((v) => ({ ...v, phone: e.target.value }))}
            placeholder="+254…"
          />
          <small>
            Must match the phone number already verified on your DASMARKET seller account.
          </small>
        </label>
        <label>
          Registered business or shop name
          <input
            required
            value={identity.businessName}
            onChange={(e) => setIdentity((v) => ({ ...v, businessName: e.target.value }))}
          />
        </label>

        <div className="seller-feature-card">
          <strong>Phone verification</strong>
          <span>
            {kyc?.phoneVerified
              ? "Your seller phone is verified."
              : "Verify the phone number registered on your seller account with a one-time SMS code."}
          </span>
          {!kyc?.phoneVerified && (
            <>
              <button
                type="button"
                className="button secondary"
                disabled={busy || !kyc?.identitySaved}
                onClick={requestOtp}
              >
                {busy ? "Sending…" : "Send phone verification code"}
              </button>
              {!kyc?.identitySaved && (
                <small>Save your identity details first to enable phone verification.</small>
              )}
              {otpSent && (
                <div className="seller-paystack-subform">
                  <label>
                    Six-digit SMS code
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </label>
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy || otp.length !== 6}
                    onClick={verifyOtp}
                  >
                    {busy ? "Verifying…" : "Verify phone"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="seller-feature-card">
          <strong>Identity documents</strong>
          <span>
            Upload clear images or PDF scans of both sides of your national ID. Documents are
            stored privately and checked before submission.
          </span>
          <label>
            National ID · Front
            <input
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              disabled={busy}
              onChange={(e) => uploadKycDocument("id_front", e.target.files?.[0])}
            />
            <small>
              {kyc?.idFrontUploaded
                ? "Front document uploaded"
                : "Required · JPG, PNG or PDF · max 5 MB"}
            </small>
          </label>
          <label>
            National ID · Back
            <input
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              disabled={busy}
              onChange={(e) => uploadKycDocument("id_back", e.target.files?.[0])}
            />
            <small>
              {kyc?.idBackUploaded
                ? "Back document uploaded"
                : "Required · JPG, PNG or PDF · max 5 MB"}
            </small>
          </label>
          <label>
            Business registration document (optional)
            <input
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              disabled={busy}
              onChange={(e) => uploadKycDocument("business_document", e.target.files?.[0])}
            />
            <small>
              {kyc?.businessDocumentUploaded
                ? "Business document uploaded"
                : "Optional supporting document"}
            </small>
          </label>
        </div>

        <p className="catalogue-note">
          Your details are encrypted and documents are stored privately. Formal review begins only
          after both ID sides and phone OTP are verified.
        </p>
        <button className="button secondary" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save identity details"}
        </button>
      </form>

      {error && <div className="auth-message error">{error}</div>}
      {notice && <div className="auth-message success">{notice}</div>}
    </div>
  );
}
