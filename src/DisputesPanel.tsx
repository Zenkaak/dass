import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  FileUp,
  MessageCircle,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';

type Report = any;

async function api(
  slug: string,
  method: 'GET' | 'POST',
  payload: any = {}
) {
  const url =
    '/api/disputes?slug=' +
    encodeURIComponent(slug) +
    (method === 'GET' && payload.id
      ? '&id=' + encodeURIComponent(payload.id)
      : '');
  const r = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers:
      method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify({ ...payload, slug }) : undefined,
  });
  const raw = await r.text();
  let d: any = {};
  try {
    d = raw ? JSON.parse(raw) : {};
  } catch {}
  if (!r.ok) throw Error(d.error || 'Dispute request failed.');
  return d;
}

export function DisputesPanel({
  slug,
  viewerRole = 'seller',
  initialReportId,
  embedded = false,
  compactNotifications = false,
  onOpenReport,
  onRouteChange,
  orders = [],
}: {
  slug: string;
  viewerRole?: 'buyer' | 'seller' | 'admin';
  initialReportId?: string;
  embedded?: boolean;
  compactNotifications?: boolean;
  onOpenReport?: (id: string) => void;
  onRouteChange?: (route: string) => void;
  orders?: Array<{ id: string; label: string }>;
}) {
  const [reports, setReports] = useState<Report[]>([]);
  const [active, setActive] = useState<Report | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [attachments, setAttachments] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [draft, setDraft] = useState('');
  const [resolution, setResolution] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [details, setDetails] = useState('');
  const [issueType, setIssueType] = useState('other');
  const [orderId, setOrderId] = useState('');
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [showCreate, setShowCreate] = useState(() =>
    window.location.pathname.endsWith('/new')
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [serverNow, setServerNow] = useState(Date.now());
  const [reportFilter, setReportFilter] = useState('all');

  const load = useCallback(async () => {
    if (!slug) return;
    const d = await api(slug, 'GET');
    setReports(d.reports || []);
    setNotifications(d.notifications || []);
    setServerNow(Date.now());
  }, [slug]);

  const reportsBase = () => {
    const path = window.location.pathname.replace(/\/$/, '');
    if (viewerRole === 'buyer') {
      const at = path.indexOf('/my-reports');
      return at >= 0 ? path.slice(0, at) + '/my-reports' : '/my-reports';
    }
    return viewerRole === 'admin'
      ? '/platform-admin/reports'
      : '/dashboard/reports';
  };

  function openCreateRoute() {
    setError('');
    setNotice('');
    setShowCreate(true);
    onRouteChange?.('new');
    const target = reportsBase() + '/new';
    if (window.location.pathname !== target)
      window.history.pushState({ reportCreate: true }, '', target);
  }

  function closeCreateRoute() {
    setNewFiles([]);
    setError('');
    setShowCreate(false);
    onRouteChange?.('');
    const target = reportsBase();
    if (window.location.pathname !== target)
      window.history.pushState({ reports: true }, '', target);
  }

  const openCase = useCallback(
    async (id: string) => {
      const d = await api(slug, 'GET', { id });
      setActive(d.report);
      setMessages(d.messages || []);
      setAttachments(d.attachments || []);
      setServerNow(Date.now());
      onRouteChange?.(id);
      const target = reportsBase() + '/' + encodeURIComponent(id);
      if (window.location.pathname !== target)
        window.history.pushState({ reportId: id }, '', target);
      setShowCreate(false);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [slug, viewerRole, onRouteChange]
  );

  const closeCase = () => {
    setActive(null);
    setDraft('');
    onRouteChange?.('');
    const target = reportsBase();
    if (window.location.pathname !== target)
      window.history.pushState({ reports: true }, '', target);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  useEffect(() => {
    const sync = () => {
      const base = reportsBase();
      const path = window.location.pathname.replace(/\/$/, '');
      const createRoute = path === base + '/new';
      setShowCreate(createRoute);
      const tail = path.startsWith(base + '/')
        ? decodeURIComponent(path.slice(base.length + 1))
        : '';
      if (tail && tail !== 'new')
        openCase(tail).catch((e) => setError(e.message));
      else {
        setActive(null);
        onRouteChange?.(createRoute ? 'new' : '');
      }
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [openCase, viewerRole, onRouteChange]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
    const poll = window.setInterval(() => {
      if (!document.hidden) load().catch(() => {});
    }, 30000);
    const tick = window.setInterval(() => {
      if (!document.hidden) setServerNow(Date.now());
    }, 1000);
    const onVis = () => {
      if (!document.hidden) {
        setServerNow(Date.now());
        load().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  useEffect(() => {
    if (initialReportId)
      openCase(initialReportId).catch((e) => setError(e.message));
  }, [initialReportId, openCase]);

  useEffect(() => {
    if (!active?.id) return;
    const terminal = ['closed', 'resolved', 'rejected'].includes(
      String(active.dispute_status || active.status || '').toLowerCase()
    );
    if (terminal) return;
    const poll = window.setInterval(() => {
      if (!document.hidden) openCase(active.id).catch(() => {});
    }, 20000);
    const onVis = () => {
      if (!document.hidden) openCase(active.id).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active?.id, active?.dispute_status, active?.status, openCase]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  const deadline = active?.dispute_deadline_at
    ? new Date(active.dispute_deadline_at).getTime()
    : 0;
  const remaining = Math.max(0, deadline - serverNow);
  const timeLabel =
    Math.floor(remaining / 60000) +
    'm ' +
    Math.floor((remaining % 60000) / 1000) +
    's';

  async function openNotification(n: any) {
    if (n.id) {
      await api(slug, 'POST', {
        action: 'mark_notifications_read',
        notificationIds: [n.id],
      });
      setNotifications((v) =>
        v.map((x) =>
          x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x
        )
      );
    }
    if (n.complaint_id) await openCase(n.complaint_id);
    await load();
  }

  async function sendMessage() {
    if (!active || !draft.trim()) return;
    await run(async () => {
      await api(slug, 'POST', {
        action: 'message',
        id: active.id,
        message: draft,
      });
      setDraft('');
      await openCase(active.id);
      await load();
    });
  }

  async function propose() {
    if (!active) return;
    await run(async () => {
      await api(slug, 'POST', {
        action: 'propose_resolution',
        id: active.id,
        note: resolution,
      });
      setResolution('');
      await openCase(active.id);
      await load();
    });
  }

  async function respond(decision: 'accept' | 'reject') {
    if (!active) return;
    await run(async () => {
      await api(slug, 'POST', {
        action: 'respond_resolution',
        id: active.id,
        decision,
      });
      await openCase(active.id);
      await load();
    });
  }

  async function create() {
    if (details.trim().length < 10) {
      setError('Please describe the issue in at least 10 characters.');
      return;
    }
    await run(async () => {
      const files = [...newFiles];
      const d = await api(slug, 'POST', {
        action: 'open',
        issueType,
        details: details.trim(),
        orderId: orderId || undefined,
        ...(viewerRole === 'seller' ? { buyerPhone } : {}),
      });
      const reportId = d.id;
      if (!reportId)
        throw Error(
          'The server did not return a report reference. Please refresh your reports before retrying.'
        );
      setDetails('');
      setBuyerPhone('');
      setOrderId('');
      setNewFiles([]);
      setShowCreate(false);
      setNotice(
        'Report opened successfully. Reference #' +
          String(reportId).slice(0, 8).toUpperCase() +
          '.'
      );
      for (const file of files) {
        const signed = await api(slug, 'POST', {
          action: 'attachment-upload',
          id: reportId,
          fileName: file.name,
          contentType: file.type,
          size: file.size,
        });
        const put = await fetch(signed.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type },
          body: file,
        });
        if (!put.ok)
          throw Error(
            'Your report is open, but evidence upload failed for ' +
              file.name +
              '. Open the report and retry the attachment.'
          );
        await api(slug, 'POST', {
          action: 'attachment-complete',
          id: reportId,
          attachmentId: signed.attachmentId,
        });
      }
      if (files.length)
        setNotice(
          'Report opened successfully with ' +
            files.length +
            ' verified attachment(s).'
        );
      await openCase(reportId);
      void load().catch((e) =>
        setError('Report was opened, but the list could not refresh: ' + e.message)
      );
    });
  }

  async function upload(file: File) {
    if (!active) return;
    await run(async () => {
      const d = await api(slug, 'POST', {
        action: 'attachment-upload',
        id: active.id,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
      });
      const put = await fetch(d.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!put.ok) throw Error('Evidence upload failed.');
      await api(slug, 'POST', {
        action: 'attachment-complete',
        id: active.id,
        attachmentId: d.attachmentId,
      });
      await openCase(active.id);
      setNotice('Evidence uploaded and verified.');
    });
  }

  const statusLabel = (r: Report) =>
    ['resolved', 'rejected'].includes(String(r.status))
      ? 'DASNET ' + String(r.status)
      : String(r.dispute_status || 'open').replaceAll('_', ' ');

  const visibleReports = reports.filter((r) => {
    const status = String(r.dispute_status || r.status || 'open').toLowerCase();
    return (
      reportFilter === 'all' ||
      (reportFilter === 'open' && status === 'open') ||
      (reportFilter === 'in_progress' &&
        ['in_progress', 'resolution_pending', 'under_review'].includes(
          status
        )) ||
      (reportFilter === 'resolved' &&
        ['closed', 'resolved'].includes(status))
    );
  });

  return (
    <section
      className={
        'disputes-workspace' +
        (embedded ? ' disputes-embedded' : '') +
        (showCreate ? ' disputes-create-route' : '') +
        (active ? ' disputes-case-route' : '')
      }
    >
      {!embedded &&
        !showCreate &&
        !active &&
        (viewerRole === 'buyer' ? (
          <div className="buyer-support-hero">
            <div className="buyer-support-hero-copy">
              <h2>My Reports</h2>
              <p>Track and manage your reports</p>
            </div>
            <div className="buyer-support-hero-actions">
              <button
                type="button"
                className="buyer-support-new-button"
                onClick={openCreateRoute}
              >
                <Plus size={15} /> Open New Report
              </button>
              <button
                type="button"
                className="buyer-support-refresh"
                aria-label="Refresh reports"
                onClick={() =>
                  run(async () => {
                    await load();
                    if (active?.id) await openCase(active.id);
                  })
                }
              >
                <RefreshCw size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div className="disputes-heading">
            <div>
              <span className="disputes-eyebrow">Case management</span>
              <h2>Reports &amp; complaints</h2>
              <p>
                Resolve buyer and seller concerns transparently. Each case has a
                one-hour resolution window.
              </p>
            </div>
            <div className="disputes-heading-actions">
              {viewerRole !== 'admin' && (
                <button
                  type="button"
                  className="disputes-new-report-button"
                  onClick={openCreateRoute}
                >
                  <Plus size={15} /> Open new report
                </button>
              )}
              <button
                type="button"
                className="disputes-refresh"
                onClick={() =>
                  run(async () => {
                    await load();
                    if (active?.id) await openCase(active.id);
                  })
                }
              >
                <RefreshCw size={16} /> Refresh
              </button>
            </div>
          </div>
        ))}

      {!showCreate &&
        viewerRole !== 'admin' &&
        viewerRole !== 'buyer' &&
        notifications.length > 0 && (
          <div
            className={
              'dispute-notification-panel' +
              (compactNotifications ? ' compact' : '')
            }
          >
            <div className="dispute-notification-title">
              <strong>Case notifications</strong>
              <span>
                <small>
                  {notifications.filter((n) => !n.read_at).length} unread
                </small>
                <button
                  type="button"
                  className="dispute-notification-refresh"
                  aria-label="Refresh case notifications"
                  onClick={() =>
                    run(async () => {
                      await load();
                      if (active?.id) await openCase(active.id);
                    })
                  }
                >
                  <RefreshCw size={14} />
                </button>
              </span>
            </div>
            {notifications.slice(0, 8).map((n) => (
              <button
                type="button"
                key={n.id}
                className={
                  compactNotifications
                    ? 'seller-notice-row expanded seller-notice-button dispute-notice-compact'
                    : 'dispute-notification-row ' + (!n.read_at ? 'unread' : '')
                }
                onClick={() =>
                  run(async () => {
                    if (compactNotifications) {
                      if (n.id) {
                        await api(slug, 'POST', {
                          action: 'mark_notifications_read',
                          notificationIds: [n.id],
                        });
                        setNotifications((v) =>
                          v.map((x) =>
                            x.id === n.id
                              ? { ...x, read_at: new Date().toISOString() }
                              : x
                          )
                        );
                      }
                      onOpenReport?.(n.complaint_id);
                      return;
                    }
                    await openNotification(n);
                  })
                }
              >
                {compactNotifications && (
                  <span className="order">
                    <Bell size={16} />
                  </span>
                )}
                <span
                  className={
                    compactNotifications
                      ? 'seller-notice-copy'
                      : 'dispute-notice-copy'
                  }
                >
                  <strong>
                    {compactNotifications
                      ? `Case update · #${String(n.complaint_id || '')
                          .slice(0, 8)
                          .toUpperCase()}`
                      : n.title}
                  </strong>
                  <small>
                    {compactNotifications
                      ? String(
                          n.detail || n.title || 'A report has been updated.'
                        )
                          .replace(/\s+/g, ' ')
                          .trim()
                          .slice(0, 150)
                      : n.detail}
                  </small>
                </span>
                <time>{new Date(n.created_at).toLocaleString('en-KE')}</time>
                {compactNotifications && (
                  <ArrowRight size={15} className="seller-notice-arrow" />
                )}
              </button>
            ))}
          </div>
        )}

      {error && (
        <div className="disputes-alert error">
          <AlertTriangle size={16} />
          {error}
        </div>
      )}
      {notice && <div className="disputes-alert success">{notice}</div>}

      {active ? (
        <div className="dispute-case">
          <div className="dispute-case-top">
            <div className="buyer-case-page-heading">
              <small>SUPPORT CENTRE / CASE DETAILS</small>
              <h1>Report details</h1>
              <p>Follow the conversation and updates on your report.</p>
            </div>
            {!embedded && (
              <button
                type="button"
                className="disputes-back"
                onClick={closeCase}
              >
                <ArrowLeft size={16} /> All reports
              </button>
            )}
            <span
              className={
                'dispute-status ' + String(active.dispute_status || 'open')
              }
            >
              {statusLabel(active)}
            </span>
          </div>

          <div className="dispute-case-summary">
            <div>
              <small>REPORT REFERENCE</small>
              <strong>#{active.id.slice(0, 8).toUpperCase()}</strong>
            </div>
            <div>
              <small>{viewerRole === 'buyer' ? 'SHOP / SELLER' : 'BUYER'}</small>
              <strong>
                {viewerRole === 'buyer'
                  ? 'This shop'
                  : (active.buyer_name || 'Buyer') +
                    ' ' +
                    (viewerRole === 'seller' ? '· ' + active.buyer_phone : '')}
              </strong>
            </div>
            <div>
              <small>ISSUE</small>
              <strong>
                {String(active.issue_type || 'other').replaceAll('_', ' ')}
              </strong>
            </div>
            <div>
              <small>RESOLUTION WINDOW</small>
              <strong>
                {['resolved', 'rejected'].includes(active.status)
                  ? 'DASNET ' + active.status
                  : ['open', 'resolution_pending'].includes(
                      active.dispute_status
                    ) && remaining > 0
                  ? timeLabel
                  : active.dispute_status === 'closed'
                  ? 'Closed'
                  : 'Escalated'}
              </strong>
            </div>
          </div>

          <div className="buyer-case-workspace">
            <div className="buyer-case-main">
              {viewerRole === 'buyer' && (
                <section className="buyer-case-description">
                  <div className="buyer-case-description-head">
                    <span>YOUR MESSAGE TO SUPPORT</span>
                    <time>
                      {active.created_at
                        ? new Date(active.created_at).toLocaleString('en-KE')
                        : ''}
                    </time>
                  </div>
                  <p>
                    {active.details ||
                      messages.find((m) => m.sender_role === 'buyer')
                        ?.message ||
                      'No additional description was provided.'}
                  </p>
                  {active.order_number && (
                    <small>
                      Related order <strong>{active.order_number}</strong>
                    </small>
                  )}
                </section>
              )}

              <div className="dispute-chat">
                <div className="dispute-chat-head">
                  <div>
                    <strong>Case conversation</strong>
                    <small>
                      Messages are visible to the buyer, seller and DASNET
                      support.
                    </small>
                  </div>
                  <ShieldCheck size={18} />
                </div>

                <div className="dispute-messages">
                  {messages.map((m) => (
                    <article
                      key={m.id}
                      className={'dispute-message ' + m.sender_role}
                    >
                      <div>
                        <b>{m.sender_name}</b>
                        <span>{m.sender_role}</span>
                      </div>
                      <p>{m.message}</p>
                      <time>
                        {new Date(m.created_at).toLocaleString('en-KE')}
                      </time>
                    </article>
                  ))}
                  {!messages.length && (
                    <p className="disputes-empty">No messages yet.</p>
                  )}
                </div>

                {((['open', 'resolution_pending'].includes(
                  active.dispute_status
                ) &&
                  remaining > 0) ||
                  (viewerRole === 'admin' &&
                    active.dispute_status !== 'closed')) && (
                  <div className="dispute-compose">
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Write a message… Use @buyer or @seller to mention a party."
                      maxLength={4000}
                    />
                    <div className="dispute-compose-actions">
                      <label className="dispute-upload">
                        <Paperclip size={16} /> Attach proof
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) upload(f);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || !draft.trim()}
                        onClick={sendMessage}
                      >
                        <Send size={15} /> Send
                      </button>
                    </div>
                  </div>
                )}

                {attachments.length > 0 && (
                  <div className="dispute-evidence">
                    <strong>Evidence files</strong>
                    {attachments.map((a) => (
                      <div key={a.id}>
                        <FileUp size={15} />
                        <span>{a.file_name}</span>
                        <small>
                          {Math.ceil(Number(a.size_bytes) / 1024)} KB ·{' '}
                          {a.uploader_role}
                        </small>
                        <a
                          href={a.download_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {active.dispute_status === 'resolution_pending' &&
                viewerRole !== 'admin' &&
                active.resolution_proposed_by !== viewerRole && (
                  <div className="dispute-resolution">
                    <strong>Resolution proposed</strong>
                    <p>{active.resolution_note}</p>
                    <div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => respond('accept')}
                      >
                        <Check size={15} /> Accept — close case
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => respond('reject')}
                      >
                        <AlertTriangle size={15} /> Reject — escalate to DASNET
                      </button>
                    </div>
                  </div>
                )}

              {active.dispute_status === 'open' &&
                remaining > 0 &&
                viewerRole !== 'admin' && (
                  <div className="dispute-propose">
                    <label>Mark issue as resolved</label>
                    <textarea
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                      placeholder="Explain what has been done to resolve the issue."
                    />
                    <button
                      type="button"
                      disabled={busy || resolution.trim().length < 5}
                      onClick={propose}
                    >
                      Propose resolution
                    </button>
                  </div>
                )}

              {['resolved', 'rejected'].includes(active.status) && (
                <div className="dispute-verdict">
                  <strong>
                    {active.status === 'resolved'
                      ? 'DASNET verdict: Resolved'
                      : 'DASNET verdict: Rejected'}
                  </strong>
                  <p>
                    {active.admin_notes ||
                      'DASNET support has completed its review.'}
                  </p>
                  <small>
                    Decision recorded{' '}
                    {active.updated_at
                      ? new Date(active.updated_at).toLocaleString('en-KE')
                      : ''}
                  </small>
                </div>
              )}

              {active.dispute_status === 'escalated' && (
                <div className="dispute-escalated">
                  <ShieldCheck size={18} />
                  <div>
                    <strong>Escalated to DASNET support</strong>
                    <p>
                      The parties can no longer close this case directly.
                      Support will review the conversation and evidence.
                    </p>
                  </div>
                </div>
              )}

              {active.dispute_status === 'closed' && (
                <div className="dispute-escalated">
                  <Check size={18} />
                  <div>
                    <strong>Case closed</strong>
                    <p>The other party accepted the proposed resolution.</p>
                  </div>
                </div>
              )}
            </div>

            <aside className="buyer-case-sidebar">
              <section className="buyer-case-order-card">
                <small>ORDER INFORMATION</small>
                <div>
                  <span>Order</span>
                  <strong>{active.order_number || 'Not linked'}</strong>
                </div>
                <div>
                  <span>Shop</span>
                  <strong>
                    {viewerRole === 'buyer'
                      ? 'This shop'
                      : active.shop_name || 'Shop'}
                  </strong>
                </div>
                <div>
                  <span>Issue type</span>
                  <strong>
                    {String(active.issue_type || 'other').replaceAll('_', ' ')}
                  </strong>
                </div>
              </section>

              <section className="buyer-case-actions-card">
                <h3>Case Actions</h3>
                {active.dispute_status === 'open' &&
                remaining > 0 &&
                viewerRole !== 'admin' ? (
                  <>
                    <p>If the issue has been resolved, confirm it below.</p>
                    <button
                      className="buyer-case-resolve-button"
                      type="button"
                      onClick={() => {
                        const el = document.querySelector(
                          '.dispute-propose textarea'
                        ) as HTMLTextAreaElement | null;
                        el?.focus();
                        el?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                      }}
                    >
                      <Check size={15} /> Start resolution
                    </button>
                  </>
                ) : (
                  <p>Available actions depend on the current case status.</p>
                )}
              </section>

              <section className="buyer-case-timeline">
                <h3>Report Timeline</h3>
                <ol>
                  <li className="done">
                    <i />
                    <strong>Report submitted</strong>
                    <small>
                      {active.created_at
                        ? new Date(active.created_at).toLocaleString('en-KE')
                        : ''}
                    </small>
                  </li>
                  <li className={active.dispute_status !== 'open' ? 'done' : ''}>
                    <i />
                    <strong>
                      {active.dispute_status === 'open'
                        ? 'Under review'
                        : statusLabel(active)}
                    </strong>
                    <small>
                      {active.updated_at
                        ? new Date(active.updated_at).toLocaleString('en-KE')
                        : 'Awaiting update'}
                    </small>
                  </li>
                  <li
                    className={
                      ['closed', 'resolved', 'rejected'].includes(
                        String(active.dispute_status || active.status)
                      )
                        ? 'done'
                        : ''
                    }
                  >
                    <i />
                    <strong>Pending action</strong>
                    <small>
                      {['closed', 'resolved', 'rejected'].includes(
                        String(active.dispute_status || active.status)
                      )
                        ? 'Case completed'
                        : 'Awaiting next step'}
                    </small>
                  </li>
                </ol>
              </section>
            </aside>
          </div>
        </div>
      ) : (
        <div className="disputes-list-view">
          {!compactNotifications &&
            !embedded &&
            viewerRole !== 'admin' &&
            viewerRole !== 'buyer' && (
              <div className="disputes-list-toolbar">
                <div>
                  <strong>Your cases</strong>
                  <span>
                    {reports.length} report{reports.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
            )}

          {!compactNotifications &&
            !embedded &&
            viewerRole === 'buyer' &&
            !showCreate &&
            !active && (
              <div className="buyer-support-controls">
                <div className="buyer-support-filters">
                  {[
                    { value: 'all', label: 'All' },
                    { value: 'open', label: 'Open' },
                    { value: 'in_progress', label: 'In Progress' },
                    { value: 'resolved', label: 'Resolved' },
                  ].map((x) => {
                    const count =
                      x.value === 'all'
                        ? reports.length
                        : x.value === 'open'
                        ? reports.filter(
                            (r) =>
                              String(r.dispute_status || r.status || 'open') ===
                              'open'
                          ).length
                        : x.value === 'in_progress'
                        ? reports.filter((r) =>
                            [
                              'in_progress',
                              'resolution_pending',
                              'under_review',
                            ].includes(String(r.dispute_status || ''))
                          ).length
                        : reports.filter(
                            (r) =>
                              ['closed', 'resolved'].includes(
                                String(r.dispute_status || r.status || '')
                              ) || r.status === 'resolved'
                          ).length;
                    return (
                      <button
                        type="button"
                        key={x.value}
                        className={reportFilter === x.value ? 'active' : ''}
                        onClick={() => setReportFilter(x.value)}
                      >
                        {x.label} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {!compactNotifications && showCreate && viewerRole !== 'admin' && (
            <div className="dispute-create-inline">
              <form
                className="dispute-new-form dispute-create-page"
                onSubmit={(e) => {
                  e.preventDefault();
                  create();
                }}
              >
                <div className="dispute-create-heading">
                  <div>
                    <small>New case</small>
                    <strong>
                      {viewerRole === 'buyer'
                        ? 'Open a report with this shop'
                        : 'Open a report with a buyer'}
                    </strong>
                    <p>
                      {viewerRole === 'buyer'
                        ? 'The seller and DASNET support will be notified when you submit.'
                        : 'The buyer and DASNET support will be notified when you submit.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="dispute-create-cancel"
                    onClick={closeCreateRoute}
                  >
                    Cancel
                  </button>
                </div>

                {viewerRole === 'seller' && (
                  <label>
                    Buyer phone
                    <input
                      value={buyerPhone}
                      onChange={(e) => setBuyerPhone(e.target.value)}
                      placeholder="07xx xxx xxx"
                      required
                    />
                  </label>
                )}

                <label>
                  Related order
                  <select
                    value={orderId}
                    onChange={(e) => setOrderId(e.target.value)}
                  >
                    <option value="">
                      No specific order / shop-wide report
                    </option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <small>
                    Select the order involved, or leave blank for a shop-wide
                    concern.
                  </small>
                </label>

                <label>
                  Issue category
                  <select
                    value={issueType}
                    onChange={(e) => setIssueType(e.target.value)}
                  >
                    <option value="delivery">Delivery</option>
                    <option value="payment">Payment</option>
                    <option value="product_quality">Product quality</option>
                    <option value="wrong_item">Wrong item</option>
                    <option value="seller_communication">Communication</option>
                    <option value="refund_return">Refund / return</option>
                    <option value="other">Other</option>
                  </select>
                </label>

                <label>
                  What happened?
                  <textarea
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    minLength={10}
                    maxLength={5000}
                    required
                    rows={6}
                    placeholder="Explain the issue, include relevant dates and tell us what resolution you are seeking…"
                  />
                </label>

                <label className="dispute-file-picker">
                  <span>
                    <Paperclip size={16} /> Attach evidence{' '}
                    <small>Up to 8 files · 10 MB each</small>
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => {
                      const chosen = Array.from(e.target.files || []);
                      const allowed =
                        /\.(pdf|doc|docx|xls|xlsx|txt|jpg|jpeg|png|webp)$/i;
                      if (
                        chosen.length > 8 ||
                        chosen.some(
                          (f) => f.size > 10 * 1024 * 1024 || !allowed.test(f.name)
                        )
                      ) {
                        setError(
                          'Choose up to 8 supported files, each no larger than 10 MB.'
                        );
                        e.currentTarget.value = '';
                        return;
                      }
                      setNewFiles(chosen);
                      setError('');
                    }}
                  />
                  <small>
                    Files are security-scanned before they become available to
                    the case.
                  </small>
                </label>

                {newFiles.length > 0 && (
                  <div className="dispute-new-file-list">
                    {newFiles.map((f, i) => (
                      <div key={f.name + i}>
                        <FileUp size={15} />
                        <span>{f.name}</span>
                        <small>{(f.size / 1024 / 1024).toFixed(2)} MB</small>
                        <button
                          type="button"
                          aria-label={'Remove ' + f.name}
                          onClick={() =>
                            setNewFiles((v) => v.filter((_, n) => n !== i))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="dispute-create-actions">
                  <button
                    type="submit"
                    disabled={busy || details.trim().length < 10}
                  >
                    {busy ? 'Submitting report…' : 'Submit report'}
                  </button>
                  <button
                    type="button"
                    className="dispute-create-cancel"
                    onClick={closeCreateRoute}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {!compactNotifications && !showCreate && (
            <div className="disputes-list">
              {visibleReports.length ? (
                visibleReports.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className={
                      viewerRole === 'buyer'
                        ? 'buyer-support-report-card'
                        : 'dispute-row'
                    }
                    onClick={() =>
                      openCase(r.id).catch((e) => setError(e.message))
                    }
                  >
                    {viewerRole === 'buyer' ? (
                      <>
                        <span
                          className={
                            'buyer-support-report-icon ' +
                            String(r.issue_type || 'other')
                          }
                        >
                          <MessageCircle size={19} />
                        </span>
                        <span className="buyer-support-report-main">
                          <span className="buyer-support-report-topline">
                            <strong>
                              #RPT-{String(r.id).slice(0, 8).toUpperCase()}
                            </strong>
                            <span
                              className={
                                'buyer-support-status ' +
                                String(
                                  r.dispute_status || r.status || 'open'
                                ).toLowerCase()
                              }
                            >
                              {statusLabel(r)}
                            </span>
                          </span>
                          <span className="buyer-support-report-description">
                            {String(r.issue_type || 'other')
                              .replaceAll('_', ' ')
                              .replace(/\b\w/g, (x: string) => x.toUpperCase())}
                          </span>
                          <span className="buyer-support-report-meta">
                            {r.order_number ? 'Order ' + r.order_number + ' · ' : ''}
                            {new Date(r.created_at).toLocaleDateString('en-KE')}
                          </span>
                        </span>
                        <ArrowRight
                          size={18}
                          className="buyer-support-report-arrow"
                        />
                      </>
                    ) : (
                      <>
                        <span className="dispute-row-icon">
                          <MessageCircle size={17} />
                        </span>
                        <span className="dispute-row-copy">
                          <strong>
                            {r.buyer_name || 'Buyer'} ·{' '}
                            {String(r.issue_type || 'other').replaceAll(
                              '_',
                              ' '
                            )}
                          </strong>
                          <small>
                            {r.order_number ? 'Order ' + r.order_number + ' · ' : ''}
                            {new Date(r.created_at).toLocaleDateString('en-KE')}
                          </small>
                          <small>{r.details}</small>
                        </span>
                        <span
                          className={
                            'dispute-status ' +
                            (['resolved', 'rejected'].includes(String(r.status))
                              ? 'closed'
                              : String(r.dispute_status || 'open'))
                          }
                        >
                          {statusLabel(r)}
                        </span>
                      </>
                    )}
                  </button>
                ))
              ) : (
                <div className="disputes-empty">
                  {reports.length
                    ? 'No reports match these filters. Try another search or filter.'
                    : 'You haven’t opened a report yet. If an order or shop issue needs attention, start a case and our support team will help.'}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {embedded && !active && (
        <div className="disputes-empty">Loading case conversation…</div>
      )}
    </section>
  );
}
