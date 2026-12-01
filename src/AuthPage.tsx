import './auth-pages.css';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Mail } from 'lucide-react';

type Mode = 'signup' | 'login' | 'reset';

function BrandMark() {
  return (
    <a className="dm-auth-brand" href="/" aria-label="DASMARKET home">
      <svg className="dm-auth-brand-mark" viewBox="0 0 40 40" role="img" aria-label="DASMARKET mark">
        <rect x="1" y="1" width="38" height="38" rx="9" fill="#0068B5" />
        <path
          d="M11 10h8.8c6.7 0 11.2 4.1 11.2 10s-4.5 10-11.2 10H11V10Zm8.3 15.6c3.8 0 6.1-2 6.1-5.6s-2.3-5.6-6.1-5.6h-2.8v11.2h2.8Z"
          fill="#ffffff"
        />
        <rect x="28" y="9" width="3.2" height="8" rx="1" fill="#f59e0b" />
      </svg>
      <span className="dm-auth-brand-text">
        <b>DASMARKET</b>
        <small>Seller Workspace</small>
      </span>
    </a>
  );
}

const SIGNUP_STEPS = [
  { id: 1, num: '01', label: 'Details' },
  { id: 2, num: '02', label: 'Shop URL' },
  { id: 3, num: '03', label: 'Verify' },
] as const;

export function AuthPage({ initial = 'signup' }: { initial?: Mode }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [step, setStep] = useState(1);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [shop, setShop] = useState('');
  const [slug, setSlug] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [emailChangeMode, setEmailChangeMode] = useState(false);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState(
    new URLSearchParams(window.location.search).get('emailVerified') === '1'
      ? 'Your email has been verified. You can now sign in.'
      : ''
  );

  async function call(action: string, payload: Record<string, string> = {}) {
    const r = await fetch('/api/auth?action=' + encodeURIComponent(action), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err: any = new Error(d.error || 'Request failed. Please try again.');
      err.code = d.code;
      err.email = d.email;
      throw err;
    }
    return d;
  }

  async function sendCode() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const d = await call(mode === 'signup' ? 'signup-code' : 'reset-code', { email });
      setSent(true);
      setMessage(d.message || 'Check your email for the 6-digit code.');
      if (mode === 'signup') setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    if (mode === 'signup' && step === 1) {
      setStep(2);
      return;
    }
    if (mode === 'signup' && step === 2) {
      setStep(3);
      return;
    }
    if (mode === 'signup' && step === 3) {
      await sendCode();
      return;
    }
    if (mode === 'reset' && !sent) {
      await sendCode();
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const d = await call('signup', {
          phone,
          code,
          email,
          displayName: name,
          shopName: shop,
          slug,
          password,
        });
        setVerificationEmail(d.verificationEmail || email);
        setEmailVerificationRequired(true);
        setMode('login');
        setStep(1);
        setSent(false);
        setCode('');
        setMessage(
          d.verificationSent
            ? 'We sent a one-time verification link to your email. Open it to activate your account.'
            : 'Your shop is created, but we could not send the verification email. Use the resend button below.'
        );
      } else if (mode === 'login') {
        await call('login', { phone, password });
        window.location.href = '/dashboard';
      } else {
        const d = await call('reset-password', { email, code, password });
        setMessage(d.message || 'Password reset. Sign in again.');
        setMode('login');
        setStep(1);
        setSent(false);
        setCode('');
        setPassword('');
      }
    } catch (err: any) {
      if (err?.code === 'EMAIL_NOT_VERIFIED') {
        setEmailVerificationRequired(true);
        setVerificationEmail(err.email || '');
        setEmail(err.email || '');
        setEmailChangeMode(false);
      }
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function resendEmail() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const d = emailChangeMode
        ? await call('set-email-for-verification', { phone, email, password })
        : await call('resend-email-verification', { phone });
      if (emailChangeMode) {
        setVerificationEmail(email);
        if (d.phone) setPhone(d.phone);
        setEmailChangeMode(false);
        setPassword('');
      }
      setMessage(d.message || 'Verification email sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setBusy(false);
    }
  }

  function changeMode(next: Mode) {
    setEmailVerificationRequired(false);
    setEmailChangeMode(false);
    setVerificationEmail('');
    setEmail('');
    setMode(next);
    setStep(1);
    setSent(false);
    setCode('');
    setPassword('');
    setError('');
    setMessage('');
  }

  const activeStepNumber = step >= 3 ? 3 : step;

  return (
    <main className="dm-auth-shell">
      <section className="dm-auth-main">
        <header className="dm-auth-top">
          <BrandMark />
          <a className="dm-auth-home-link" href="/">
            <ArrowLeft size={14} /> Home
          </a>
        </header>

        <div className="dm-auth-center">
          <div className="dm-auth-heading">
            <h1>
              {mode === 'signup'
                ? 'Create your shop'
                : mode === 'login'
                ? 'Sign in to DASMARKET'
                : 'Reset password'}
            </h1>
            <p>
              {mode === 'signup'
                ? 'Set up your branded storefront and seller workspace.'
                : mode === 'login'
                ? 'Access your orders, catalogue, and M-PESA settlement controls.'
                : 'Enter your registered email address to receive a reset code.'}
            </p>
          </div>

          {mode === 'signup' && (
            <div
              className="dm-auth-steps"
              aria-label={`Signup step ${activeStepNumber} of 3`}
            >
              {SIGNUP_STEPS.map((item) => (
                <div
                  key={item.id}
                  className={activeStepNumber >= item.id ? 'dm-auth-step active' : 'dm-auth-step'}
                >
                  <div className="dm-auth-step-bar" />
                  <div className="dm-auth-step-label">
                    <span className="dm-auth-step-num">{item.num}</span>
                    <span>{item.label}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <section className="dm-auth-card">
            {emailVerificationRequired && mode === 'login' ? (
              <div className="dm-auth-verify">
                <div className="dm-auth-verify-ico">
                  <Mail size={20} />
                </div>
                <h2>Verify your email to continue</h2>
                <p>
                  We need to confirm your email address before you can access your seller
                  dashboard.
                </p>

                {emailChangeMode ? (
                  <div className="dm-auth-form">
                    <label className="dm-auth-field">
                      New email address
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value.trim())}
                        required
                        maxLength={254}
                        autoComplete="email"
                        placeholder="name@example.com"
                      />
                    </label>
                    <label className="dm-auth-field">
                      Confirm your password
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={10}
                        maxLength={128}
                        autoComplete="current-password"
                        placeholder="Enter your account password"
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <p className="dm-auth-verify-address">
                      {verificationEmail
                        ? 'Verification link sent to: '
                        : 'No email address is on file. '}
                      <b>{verificationEmail || 'Email unavailable'}</b>
                    </p>
                    <button
                      className="dm-auth-link"
                      type="button"
                      onClick={() => {
                        setEmail(verificationEmail);
                        setEmailChangeMode(true);
                        setError('');
                        setMessage('');
                      }}
                    >
                      Update email address
                    </button>
                  </>
                )}

                {error && (
                  <div className="dm-auth-alert error" role="alert">
                    {error}
                  </div>
                )}
                {message && (
                  <div className="dm-auth-alert notice" role="status">
                    {message}
                  </div>
                )}

                <button
                  className="dm-auth-submit"
                  type="button"
                  disabled={busy || (emailChangeMode && (!email.trim() || !password))}
                  onClick={resendEmail}
                >
                  {busy
                    ? 'Sending…'
                    : emailChangeMode
                    ? 'Send link to new email'
                    : 'Resend verification email'}
                  <ArrowRight size={16} />
                </button>

                <button
                  className="dm-auth-link"
                  type="button"
                  onClick={() => {
                    setEmailVerificationRequired(false);
                    setError('');
                    setMessage('');
                  }}
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <>
                <form className="dm-auth-form" onSubmit={submit}>
                  {mode === 'signup' && step === 1 && (
                    <>
                      <label className="dm-auth-field">
                        Your full name
                        <input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          required
                          maxLength={100}
                          autoComplete="name"
                          placeholder="Enter your full name"
                        />
                      </label>
                      <label className="dm-auth-field">
                        Business / shop name
                        <input
                          value={shop}
                          onChange={(e) => {
                            setShop(e.target.value);
                            if (!slug) {
                              setSlug(
                                e.target.value
                                  .toLowerCase()
                                  .trim()
                                  .replace(/[^a-z0-9]+/g, '-')
                                  .replace(/^-|-$/g, '')
                              );
                            }
                          }}
                          required
                          maxLength={100}
                          placeholder="e.g. Kingsley Stores"
                        />
                      </label>
                    </>
                  )}

                  {mode === 'signup' && step === 2 && (
                    <label className="dm-auth-field">
                      Choose your shop address
                      <div className="dm-auth-domain">
                        <input
                          value={slug}
                          onChange={(e) =>
                            setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                          }
                          required
                          minLength={3}
                          maxLength={50}
                          pattern="[a-z0-9][a-z0-9-]{1,48}[a-z0-9]"
                          placeholder="your-shop"
                        />
                        <span className="dm-auth-domain-suffix">.dasmarket.co.ke</span>
                      </div>
                      <span className="dm-auth-hint">
                        You can connect your own .co.ke or .com domain anytime later.
                      </span>
                    </label>
                  )}

                  {((mode === 'signup' && step === 3) || mode !== 'signup') && (
                    <label className="dm-auth-field">
                      {mode === 'login'
                        ? 'Phone number or email address'
                        : mode === 'reset'
                        ? 'Registered email address'
                        : 'Mobile number'}
                      <input
                        type={mode === 'login' ? 'text' : mode === 'reset' ? 'email' : 'tel'}
                        value={mode === 'reset' ? email : phone}
                        onChange={(e) =>
                          mode === 'reset' ? setEmail(e.target.value.trim()) : setPhone(e.target.value)
                        }
                        required
                        placeholder={
                          mode === 'login'
                            ? '07XX XXX XXX or name@example.com'
                            : mode === 'reset'
                            ? 'name@example.com'
                            : '07XX XXX XXX'
                        }
                        autoComplete={mode === 'login' ? 'username' : mode === 'reset' ? 'email' : 'tel'}
                      />
                    </label>
                  )}

                  {((mode === 'signup' && step === 4) || (mode === 'reset' && sent)) && (
                    <>
                      <label className="dm-auth-field">
                        Verification code
                        <input
                          inputMode="numeric"
                          value={code}
                          onChange={(e) =>
                            setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                          }
                          required
                          minLength={6}
                          maxLength={6}
                          autoComplete="one-time-code"
                          placeholder="Enter 6-digit email code"
                        />
                      </label>
                      <button
                        className="dm-auth-link"
                        type="button"
                        disabled={busy || !(mode === 'reset' ? email.trim() : email.trim())}
                        onClick={sendCode}
                      >
                        {busy ? 'Sending…' : 'Resend verification code'}
                      </button>
                    </>
                  )}

                  {mode === 'signup' && step === 4 && (
                    <label className="dm-auth-field">
                      Email address
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value.trim())}
                        required
                        maxLength={254}
                        autoComplete="email"
                        placeholder="name@example.com"
                      />
                      <span className="dm-auth-hint">
                        We’ll send a one-time verification link to activate your shop.
                      </span>
                    </label>
                  )}

                  {(mode === 'login' ||
                    (mode === 'signup' && step === 4) ||
                    (mode === 'reset' && sent)) && (
                    <label className="dm-auth-field">
                      {mode === 'reset' ? 'New password' : 'Password'}
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={10}
                        maxLength={128}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        placeholder="At least 10 characters"
                      />
                    </label>
                  )}

                  {error && (
                    <div className="dm-auth-alert error" role="alert">
                      {error}
                    </div>
                  )}
                  {message && (
                    <div className="dm-auth-alert notice" role="status">
                      {message}
                    </div>
                  )}

                  <div className="dm-auth-actions">
                    {mode === 'signup' && step > 1 && (
                      <button
                        type="button"
                        className="dm-auth-secondary"
                        onClick={() => setStep((s) => Math.max(1, s - 1))}
                      >
                        <ArrowLeft size={15} /> Back
                      </button>
                    )}
                    <button className="dm-auth-submit" disabled={busy}>
                      {busy
                        ? 'Please wait…'
                        : mode === 'signup'
                        ? step < 3
                          ? 'Continue'
                          : step === 3
                          ? 'Send verification code'
                          : 'Create shop'
                        : mode === 'login'
                        ? 'Sign in'
                        : sent
                        ? 'Reset password'
                        : 'Send reset code'}
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </form>

                {((mode === 'signup' || mode === 'reset') && sent) ||
                (mode === 'login' && !emailVerificationRequired) ||
                mode === 'reset' ? (
                  <div className="dm-auth-links-row">
                    {(mode === 'signup' || mode === 'reset') && sent && (
                      <button
                        className="dm-auth-link"
                        type="button"
                        onClick={() => {
                          setSent(false);
                          setCode('');
                          setMessage('');
                          setStep(3);
                        }}
                      >
                        Change email address
                      </button>
                    )}
                    {mode === 'login' && !emailVerificationRequired && (
                      <button
                        className="dm-auth-link"
                        type="button"
                        onClick={() => changeMode('reset')}
                      >
                        Forgot your password?
                      </button>
                    )}
                    {mode === 'reset' && (
                      <button
                        className="dm-auth-link"
                        type="button"
                        onClick={() => changeMode('login')}
                      >
                        Back to sign in
                      </button>
                    )}
                  </div>
                ) : null}
              </>
            )}
          </section>

          {mode === 'signup' && !emailVerificationRequired && (
            <p className="dm-auth-legal">
              By creating a shop, you agree to DASMARKET&apos;s{' '}
              <a href="/terms">Terms &amp; Conditions</a> and{' '}
              <a href="/privacy">Privacy Policy</a>.
            </p>
          )}

          {!emailVerificationRequired && (
            <div className="dm-auth-switch">
              {mode === 'login' ? (
                <>
                  New to DASMARKET?{' '}
                  <button type="button" onClick={() => changeMode('signup')}>
                    Create a shop
                  </button>
                </>
              ) : (
                <>
                  Already registered?{' '}
                  <button type="button" onClick={() => changeMode('login')}>
                    Sign in
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <footer className="dm-auth-footer">
          <span>© {new Date().getFullYear()} DASMARKET · Nairobi, Kenya</span>
          <a href="mailto:support@dasmarket.co.ke">Need help? Contact support</a>
        </footer>
      </section>

      <aside className="dm-auth-aside" aria-label="Platform overview">
        <div>
          <div className="dm-auth-aside-kicker">DASMARKET COMMERCE OS</div>
          <h2>Everything your Kenyan online shop needs in one workspace.</h2>
          <p>
            Launch with your dedicated URL, connect M-PESA Till or PayBill STK prompts, and manage
            orders, stock, and custom domains from one account.
          </p>
          <ul className="dm-auth-aside-list">
            <li>
              <span className="dm-auth-aside-check">
                <Check size={12} />
              </span>
              <span>Isolated public storefront on dasmarket.co.ke or your own domain</span>
            </li>
            <li>
              <span className="dm-auth-aside-check">
                <Check size={12} />
              </span>
              <span>M-PESA Till, PayBill STK push &amp; Paystack card checkout</span>
            </li>
            <li>
              <span className="dm-auth-aside-check">
                <Check size={12} />
              </span>
              <span>Bulk CSV/ZIP product catalogue importer with live stock sync</span>
            </li>
            <li>
              <span className="dm-auth-aside-check">
                <Check size={12} />
              </span>
              <span>Kenyan county, sub-county &amp; estate delivery ledger</span>
            </li>
          </ul>
        </div>

        <div className="dm-auth-aside-meta">
          <div>
            <strong>0%</strong>
            <span>Sales commission</span>
          </div>
          <div>
            <strong>KES</strong>
            <span>Native local currency</span>
          </div>
        </div>
      </aside>
    </main>
  );
}
