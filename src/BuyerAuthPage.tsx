import './storefront-redesign.css';
import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';

type Mode = 'login' | 'signup' | 'reset';

const SIGNUP_STEPS = [
  { id: 1, num: '01', label: 'Details' },
  { id: 2, num: '02', label: 'Security' },
  { id: 3, num: '03', label: 'Verify' },
] as const;

export function BuyerAuthPage({
  slug,
  shopName,
  shopLogoUrl,
  initial = 'login',
  theme = 'light',
  onToggleTheme,
  onBack,
  onAuthenticated,
  onPolicyNavigate,
}: {
  slug: string;
  shopName: string;
  shopLogoUrl?: string;
  initial?: Mode;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onBack: () => void;
  onAuthenticated: (user: any) => void;
  onPolicyNavigate: (page: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(initial);
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function call(action: string, payload: any = {}) {
    const r = await fetch('/api/buyer-auth?action=' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ slug, ...payload }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(d.error || 'Request failed');
    return d;
  }

  async function sendCode(resend = false) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const d = await call(mode === 'reset' ? 'send-reset-code' : 'send-code', { email });
      setSent(true);
      setNotice(
        d.message ||
          (resend ? 'A new code has been sent to your email.' : 'Check your email for the 6-digit code.')
      );
      return true;
    } catch (e: any) {
      setError(e.message || 'Could not send verification email.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: any) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (mode === 'signup' && step < 3) {
      if (step === 2 && !phone.trim()) {
        setError('Enter your mobile number.');
        return;
      }
      setStep((s) => s + 1);
      return;
    }
    if (mode === 'signup' && step === 3) {
      if (password !== confirmPassword) {
        setError('Your passwords do not match.');
        return;
      }
      if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        setError('Use at least 10 characters, including letters and numbers.');
        return;
      }
      if (await sendCode()) setStep(4);
      return;
    }
    if (mode === 'reset' && !sent) {
      await sendCode();
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const d = await call('signup', { name, email, phone, password, code });
        onAuthenticated(d.customer);
      } else if (mode === 'login') {
        const d = await call('login', { phone, password });
        onAuthenticated(d.customer);
      } else {
        await call('reset-password', { email, password, code });
        setMode('login');
        setStep(1);
        setSent(false);
        setCode('');
        setPassword('');
        setConfirmPassword('');
        setNotice('Password updated. Please sign in.');
      }
    } catch (e: any) {
      setError(e.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  function changeMode(next: Mode) {
    setMode(next);
    setStep(1);
    setSent(false);
    setCode('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError('');
    setNotice('');
  }

  const title =
    mode === 'signup'
      ? 'Create your account'
      : mode === 'reset'
      ? 'Reset your password'
      : 'Welcome back';
  const intro =
    mode === 'signup'
      ? `Create your buyer account to shop faster with ${shopName}.`
      : mode === 'reset'
      ? 'Enter your registered email address to recover your account.'
      : `Sign in to your ${shopName} buyer account.`;

  const activeStepNumber = step <= 2 ? 1 : step === 3 ? 2 : 3;

  return (
    <main className="sf-auth-shell is-split" data-sf-theme={theme}>
      <section className="sf-auth-main">
        <header className="sf-auth-top">
          <button type="button" className="sf-auth-brand" onClick={onBack}>
            <span className={'sf-auth-mark' + (shopLogoUrl ? ' has-logo' : '')} aria-hidden="true">
              {shopLogoUrl ? (
                <img src={shopLogoUrl} alt="" />
              ) : (
                (shopName || 'D').trim().charAt(0).toUpperCase()
              )}
            </span>
            <span className="sf-auth-brand-text">
              <b>{shopName}</b>
              <small>Buyer account</small>
            </span>
          </button>

          <div className="sf-auth-top-actions">
            {onToggleTheme && (
              <button
                type="button"
                className="sf-theme-toggle-chip"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-pressed={theme === 'dark'}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              >
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </button>
            )}
            <button className="sf-back-btn sf-auth-back-btn" type="button" onClick={onBack}>
              <ArrowLeft size={15} /> Back to shop
            </button>
          </div>
        </header>

        <div className="sf-auth-center">
          <div className="sf-auth-heading">
            <h1 id="buyer-auth-title">{title}</h1>
            <p>{intro}</p>
          </div>

          {mode === 'signup' && (
            <div className="sf-auth-steps" aria-label={`Signup step ${activeStepNumber} of 3`}>
              {SIGNUP_STEPS.map((item) => (
                <div
                  key={item.id}
                  className={`sf-auth-step ${activeStepNumber >= item.id ? 'active' : ''}`}
                >
                  <div className="sf-auth-step-bar" />
                  <div className="sf-auth-step-label">
                    <span className="sf-auth-step-num">{item.num}</span>
                    <span>{item.label}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <section className="sf-auth-card" aria-labelledby="buyer-auth-title">
            <form className="sf-auth-form" onSubmit={submit}>
              {mode === 'signup' && step === 1 && (
                <>
                  <label className="sf-field">
                    Full name
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      minLength={2}
                      maxLength={120}
                      autoComplete="name"
                      placeholder="e.g. Jane Wanjiku"
                    />
                  </label>
                  <label className="sf-field">
                    Email address
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      maxLength={254}
                      autoComplete="email"
                      placeholder="e.g. you@example.com"
                    />
                  </label>
                </>
              )}

              {((mode === 'signup' && step === 2) || mode !== 'signup') && (
                <label className="sf-field">
                  {mode === 'login'
                    ? 'Phone number or email address'
                    : mode === 'reset'
                    ? 'Registered email address'
                    : 'Mobile number'}
                  <input
                    type={mode === 'login' ? 'text' : mode === 'reset' ? 'email' : 'tel'}
                    inputMode={mode === 'login' ? 'text' : mode === 'reset' ? 'email' : 'tel'}
                    value={mode === 'reset' ? email : phone}
                    onChange={(e) =>
                      mode === 'reset' ? setEmail(e.target.value.trim()) : setPhone(e.target.value)
                    }
                    required
                    placeholder={
                      mode === 'login'
                        ? '07XX XXX XXX or you@example.com'
                        : mode === 'reset'
                        ? 'you@example.com'
                        : 'e.g. 0712 345 678'
                    }
                    autoComplete={
                      mode === 'login' ? 'username' : mode === 'reset' ? 'email' : 'tel'
                    }
                  />
                </label>
              )}

              {mode === 'signup' && step === 3 && (
                <>
                  <label className="sf-field">
                    Password
                    <div className="sf-auth-password-wrap">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={10}
                        maxLength={128}
                        autoComplete="new-password"
                        placeholder="At least 10 characters"
                      />
                      <button
                        type="button"
                        className="sf-auth-eye-btn"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    <small>Use at least 10 characters, including letters and numbers.</small>
                  </label>
                  <label className="sf-field">
                    Confirm password
                    <div className="sf-auth-password-wrap">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        minLength={10}
                        maxLength={128}
                        autoComplete="new-password"
                        placeholder="Re-enter your password"
                      />
                      <button
                        type="button"
                        className="sf-auth-eye-btn"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                      >
                        {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>
                </>
              )}

              {((mode === 'signup' && step === 4) || (mode === 'reset' && sent)) && (
                <>
                  <label className="sf-field">
                    Verification code
                    <input
                      className="sf-num"
                      inputMode="numeric"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      minLength={6}
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="Enter 6-digit code"
                    />
                  </label>
                  <button
                    className="sf-auth-link"
                    style={{ alignSelf: 'flex-start' }}
                    type="button"
                    disabled={busy || !email.trim()}
                    onClick={() => sendCode(true)}
                  >
                    {busy ? 'Sending…' : 'Resend verification code'}
                  </button>
                </>
              )}

              {mode === 'login' && (
                <label className="sf-field">
                  <span className="sf-auth-label-row">
                    <span>Password</span>
                    <button
                      className="sf-auth-link"
                      type="button"
                      onClick={() => changeMode('reset')}
                    >
                      Forgot password?
                    </button>
                  </span>
                  <div className="sf-auth-password-wrap">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={10}
                      maxLength={128}
                      autoComplete="current-password"
                      placeholder="Your password"
                    />
                    <button
                      type="button"
                      className="sf-auth-eye-btn"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>
              )}

              {mode === 'reset' && sent && (
                <label className="sf-field">
                  New password
                  <div className="sf-auth-password-wrap">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={10}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="At least 10 characters"
                    />
                    <button
                      type="button"
                      className="sf-auth-eye-btn"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>
              )}

              {error && (
                <div className="sf-alert error" role="alert">
                  {error}
                </div>
              )}
              {notice && (
                <div className="sf-alert success" role="status">
                  {notice}
                </div>
              )}

              <div className="sf-auth-actions">
                {mode === 'signup' && step > 1 && (
                  <button
                    className="sf-btn sf-btn-secondary"
                    type="button"
                    onClick={() => setStep((s) => Math.max(1, s - 1))}
                  >
                    Back
                  </button>
                )}
                <button className="sf-btn sf-btn-accent" disabled={busy}>
                  {busy
                    ? 'Please wait…'
                    : mode === 'signup'
                    ? step < 4
                      ? 'Continue'
                      : 'Create account'
                    : mode === 'login'
                    ? 'Sign in'
                    : sent
                    ? 'Update password'
                    : 'Continue'}
                  {!busy && <ArrowRight size={16} />}
                </button>
              </div>
            </form>

            <div className="sf-auth-switch">
              {mode === 'login' ? (
                <>
                  Don&apos;t have an account?{' '}
                  <button type="button" onClick={() => changeMode('signup')}>
                    Sign up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button type="button" onClick={() => changeMode('login')}>
                    Sign in
                  </button>
                </>
              )}
            </div>
          </section>

          {mode === 'signup' && (
            <p className="sf-auth-terms">
              By proceeding, you agree to this shop&apos;s{' '}
              <a
                href="/shop-terms"
                onClick={(e) => {
                  e.preventDefault();
                  onPolicyNavigate('shop-terms');
                }}
              >
                Terms &amp; Conditions
              </a>{' '}
              and{' '}
              <a
                href="/shop-privacy"
                onClick={(e) => {
                  e.preventDefault();
                  onPolicyNavigate('shop-privacy');
                }}
              >
                Privacy Policy
              </a>
              .
            </p>
          )}
        </div>

        <footer className="sf-auth-footer">
          <span className="sf-auth-footer-trust">
            <ShieldCheck size={14} />
            <span>Secure buyer access · {shopName}</span>
          </span>
          <span>Powered by DASMARKET</span>
        </footer>
      </section>

      <aside className="sf-auth-aside" aria-label="Buyer account benefits">
        <div>
          <div className="sf-auth-aside-kicker">{shopName}</div>
          <h2>Everything for faster ordering and delivery tracking.</h2>
          <p>
            Manage your checkout details once, save products for later, and follow every order from
            payment confirmation through delivery.
          </p>
          <ul className="sf-auth-aside-list">
            <li>
              <span className="sf-auth-aside-check">
                <Check size={12} />
              </span>
              <span>Track live M-PESA payments, receipts, and delivery progress</span>
            </li>
            <li>
              <span className="sf-auth-aside-check">
                <Check size={12} />
              </span>
              <span>Save delivery addresses and favourite items across sessions</span>
            </li>
            <li>
              <span className="sf-auth-aside-check">
                <Check size={12} />
              </span>
              <span>Message {shopName} directly about any order or delivery update</span>
            </li>
          </ul>
        </div>

        <div className="sf-auth-aside-foot">
          <strong>Private buyer workspace</strong>
          <span>Your details are scoped securely to {shopName} orders and support.</span>
        </div>
      </aside>
    </main>
  );
}
