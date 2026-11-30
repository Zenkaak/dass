import { useEffect, useState } from 'react';
import {
  Copy,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';

type Domain = {
  hostname: string;
  adminHostname?: string;
  isPrimary: boolean;
  verified: boolean;
  storefrontVerified?: boolean;
  adminVerified?: boolean;
  status: string;
  verification?: any;
  lastCheckedAt?: string;
};

async function read(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.error || 'Domain request failed.');
  return d;
}

export function SellerDomains() {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [hostname, setHostname] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [instructions, setInstructions] = useState<any>(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const d = await read(
        await fetch('/api/custom-domain', {
          credentials: 'same-origin',
          cache: 'no-store',
        })
      );
      setDomains(d.domains || []);
    } catch (e: any) {
      setError(e.message || 'Could not load domains.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function add(e: any) {
    e.preventDefault();
    if (!hostname.trim() || busy) return;
    setBusy('add');
    setError('');
    setNotice('');
    try {
      const d = await read(
        await fetch('/api/custom-domain', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostname }),
        })
      );
      setInstructions({
        hostname: d.domain.hostname,
        dns: d.dns,
        challenge: d.challenge || [],
      });
      setNotice(d.message || 'Domain added.');
      setHostname('');
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not add domain.');
    } finally {
      setBusy('');
    }
  }

  async function verify(domain: Domain) {
    setBusy(domain.hostname);
    setError('');
    setNotice('');
    try {
      const d = await read(
        await fetch('/api/custom-domain', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify', hostname: domain.hostname }),
        })
      );
      setNotice(d.message || 'Verification checked.');
      setInstructions({
        hostname: domain.hostname,
        dns: d.dns,
        challenge: d.challenge || [],
      });
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not verify domain.');
    } finally {
      setBusy('');
    }
  }

  async function remove(domain: Domain) {
    if (
      !window.confirm(
        'Disconnect ' +
          domain.hostname +
          ' from your shop? Your DASMARKET subdomain will remain active.'
      )
    )
      return;
    setBusy(domain.hostname);
    setError('');
    try {
      const d = await read(
        await fetch('/api/custom-domain', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostname: domain.hostname }),
        })
      );
      setNotice(d.message || 'Domain disconnected.');
      if (instructions?.hostname === domain.hostname) setInstructions(null);
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not disconnect domain.');
    } finally {
      setBusy('');
    }
  }

  function copy(value: string) {
    navigator.clipboard
      ?.writeText(value)
      .then(() => setNotice('DNS value copied.'))
      .catch(() => setNotice(value));
  }

  return (
    <section className="seller-editor seller-domains-panel">
      <div className="seller-page-heading">
        <div>
          <h2>
            <Globe size={19} /> Custom domain
          </h2>
          <p>
            Connect your domain once to publish both your storefront and your
            seller dashboard. Your DASMARKET shop link remains available as a
            backup.
          </p>
        </div>
      </div>

      <form onSubmit={add} className="seller-domain-add">
        <label>
          Domain name
          <input
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
            placeholder="yourbusiness.co.ke"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <small>
            Enter your domain once. DASMARKET will configure both the storefront
            and adm.yourdomain address. You must control its DNS settings.
          </small>
        </label>
        <button
          className="seller-primary-btn"
          disabled={busy === 'add' || !hostname.trim()}
        >
          <Plus size={15} />
          {busy === 'add' ? 'Connecting…' : 'Connect domain'}
        </button>
      </form>

      {loading ? (
        <p className="seller-muted">Loading connected domains…</p>
      ) : domains.length === 0 ? (
        <div className="seller-domain-empty">
          <Globe size={25} />
          <strong>No custom domain connected</strong>
          <span>
            Connect a domain to let customers visit your shop using your own web
            address.
          </span>
        </div>
      ) : (
        <div className="seller-domain-list">
          {domains.map((domain) => (
            <article className="seller-domain-row" key={domain.hostname}>
              <div className="seller-domain-main">
                <Globe size={20} />
                <div>
                  <strong className="sd-mono">{domain.hostname}</strong>
                  <small>
                    {domain.isPrimary ? 'Primary domain' : 'Custom domain'} ·
                    Storefront:{' '}
                    {domain.storefrontVerified ? 'ready' : 'pending'} ·
                    Dashboard: {domain.adminVerified ? 'ready' : 'pending'}
                  </small>
                </div>
                <span
                  className={
                    'seller-domain-status ' +
                    (domain.verified ? 'verified' : 'pending')
                  }
                >
                  {domain.verified ? 'Connected' : 'Pending setup'}
                </span>
              </div>
              <div className="seller-domain-actions">
                {!domain.verified && (
                  <button
                    type="button"
                    className="seller-secondary-btn"
                    disabled={!!busy}
                    onClick={() => verify(domain)}
                  >
                    <RefreshCw size={14} />
                    {busy === domain.hostname ? 'Checking…' : 'Verify domain'}
                  </button>
                )}
                <a
                  href={'https://' + domain.hostname}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={14} /> Storefront
                </a>
                {domain.adminHostname && (
                  <a
                    href={'https://' + domain.adminHostname}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} /> Dashboard
                  </a>
                )}
                <button
                  type="button"
                  className="seller-secondary-btn danger"
                  disabled={!!busy}
                  onClick={() => remove(domain)}
                >
                  <Trash2 size={14} /> Disconnect
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {instructions && (
        <div className="seller-domain-dns">
          <div className="seller-domain-dns-heading">
            <div>
              <span className="seller-domain-eyebrow">
                Domain configuration
              </span>
              <h3>Connect {instructions.hostname}</h3>
              <p>
                Add the DNS records below at your domain provider. These records
                connect your shop and its admin address.
              </p>
            </div>
            <span className="seller-domain-record-count">
              {(instructions.dns?.records || []).length +
                (instructions.challenge || []).length}{' '}
              records
            </span>
          </div>

          <div className="seller-domain-records-title">
            <div>
              <strong>DNS records</strong>
              <small>
                Add every record exactly as shown. Keep existing MX and email
                records unchanged.
              </small>
            </div>
          </div>

          <div className="seller-domain-table-wrap">
            <table className="seller-domain-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Host / Name</th>
                  <th>Value / Points to</th>
                </tr>
              </thead>
              <tbody>
                {(instructions.dns?.records || []).map(
                  (record: any, i: number) => (
                    <tr key={'dns-' + i}>
                      <td>
                        <span className="seller-domain-type">
                          {record.type}
                        </span>
                      </td>
                      <td>
                        <code>{record.name}</code>
                      </td>
                      <td>
                        <div className="seller-domain-value-cell">
                          <code className="seller-domain-value">
                            {record.value}
                          </code>
                          <button
                            type="button"
                            className="seller-domain-copy"
                            onClick={() => copy(record.value)}
                            aria-label={'Copy ' + record.type + ' value'}
                            title="Copy value"
                          >
                            <Copy size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                )}
                {(instructions.challenge || []).map((record: any, i: number) => (
                  <tr key={'challenge-' + i}>
                    <td>
                      <span className="seller-domain-type">
                        {record.type || 'TXT'}
                      </span>
                    </td>
                    <td>
                      <code>{record.domain || record.name || '_vercel'}</code>
                    </td>
                    <td>
                      <div className="seller-domain-value-cell">
                        <code className="seller-domain-value">
                          {record.value ||
                            record.key ||
                            'See verification instructions'}
                        </code>
                        {(record.value || record.key) && (
                          <button
                            type="button"
                            className="seller-domain-copy"
                            onClick={() => copy(record.value || record.key)}
                            aria-label={
                              'Copy ' + (record.type || 'TXT') + ' value'
                            }
                            title="Copy value"
                          >
                            <Copy size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="seller-domain-dns-footnote">
            <Globe size={15} />
            <p>
              DNS changes may take some time to update. HTTPS is enabled
              automatically after both addresses are connected.
            </p>
          </div>
        </div>
      )}

      {error && (
        <p className="auth-message error seller-alert" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="seller-domain-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
