import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Send, Sparkles, X, ShoppingBag, CircleHelp, RotateCcw } from 'lucide-react';
import './floating-assistant.css';

type AssistantProduct = { id: string; name: string; description?: string; price: number; currency: string; stock: number | null; image?: string | null };
type PendingSellerAction = { token: string; actionType: 'set_stock' | 'set_price'; productName: string; currentValue: number | null; nextValue: number; currency: string; expiresInMinutes: number };
type AssistantContact = { phone?: string; whatsapp?: string; email?: string };
type ChatMessage = { role: 'user' | 'assistant'; content: string; products?: AssistantProduct[]; shareUrl?: string; shareExpiresInDays?: number; pendingAction?: PendingSellerAction };
function containsCredentialInput(value: string) {
  return /^\s*\d{6}\s*$/.test(value)
    || /\b(?:otp|code|verification\s+code|one[- ]time\s+code|reset\s+code|pin)\b.{0,18}\b\d{4,8}\b/i.test(value)
    || /\b(?:password|passcode)\s*(?:is|:|=)\s*\S{4,}/i.test(value)
    || /\bsk-[A-Za-z0-9_-]{12,}\b/.test(value)
    || /\b(?:api\s+key|secret\s+key)\b\s*(?:is|:|=)\s*\S{8,}/i.test(value);
}
const PLATFORM_HOSTS = new Set(['dasmarket.co.ke','www.dasmarket.co.ke','app.dasmarket.co.ke','mambu.dasmarket.co.ke','localhost','127.0.0.1']);
const PLATFORM_PATHS = new Set(['','login','signup','reset-password','dashboard','platform-admin','create-online-store','ecommerce-platform','sell-online-with-mpesa','custom-domain-online-store','online-store-management']);

function assistantForLocation() {
  const host = window.location.hostname.toLowerCase();
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  const first = path.split('/')[0] || '';
  if (host.startsWith('adm.')) return 'dasbot' as const;
  if (host.endsWith('.dasmarket.co.ke')) {
    const sub = host.split('.')[0];
    return ['www','app','mambu'].includes(sub) ? 'dasbot' as const : 'jack' as const;
  }
  if (PLATFORM_HOSTS.has(host) || host.endsWith('.vercel.app') || host.endsWith('.run.app') || host.endsWith('.googleusercontent.com') || host.endsWith('.aistudio.google.com')) {
    return PLATFORM_PATHS.has(first) ? 'dasbot' as const : 'jack' as const;
  }
  return 'jack' as const;
}

export function FloatingAssistant() {
  const assistant = useMemo(assistantForLocation, []);
  const isJack = assistant === 'jack';
  const name = isJack ? 'Jack' : 'DasBot';
  const greeting = isJack
    ? 'Hey! I’m Jack, your shopping assistant. Ask me about products, prices or what suits your needs.'
    : 'Hi! I’m DasBot, your DASMARKET assistant. I can help with shops, accounts, payments and platform support.';
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: 'assistant', content: greeting }]);
  const [language, setLanguage] = useState('auto');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const shopSlug = useMemo(() => {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.dasmarket.co.ke') && !['www','app','mambu'].includes(host.split('.')[0])) return host.split('.')[0];
    const path = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    return path.length ? path[0] : '';
  }, []);

  const checkoutPath = useMemo(() => {
    const host = window.location.hostname.toLowerCase();
    const platformHost = PLATFORM_HOSTS.has(host) || host.endsWith('.vercel.app') || host.endsWith('.run.app') || host.endsWith('.googleusercontent.com') || host.endsWith('.aistudio.google.com');
    return platformHost && shopSlug ? '/' + encodeURIComponent(shopSlug) + '/checkout/delivery' : '/checkout/delivery';
  }, [shopSlug]);
  const buyerLoginPath = useMemo(() => {
    const host = window.location.hostname.toLowerCase();
    const platformHost = PLATFORM_HOSTS.has(host) || host.endsWith('.vercel.app') || host.endsWith('.run.app') || host.endsWith('.googleusercontent.com') || host.endsWith('.aistudio.google.com');
    return platformHost && shopSlug ? '/' + encodeURIComponent(shopSlug) + '/buyer-login' : '/buyer-login';
  }, [shopSlug]);
  const persistenceKey = useMemo(() => 'das-ai-save-' + assistant + '-' + (shopSlug || 'platform'), [assistant, shopSlug]);
  const [saveConversation, setSaveConversation] = useState(() => {
    try { return localStorage.getItem('das-ai-save-' + assistant + '-' + (shopSlug || 'platform')) === 'yes'; } catch { return false; }
  });
  const [conversationId, setConversationId] = useState('');
  const [loadingSavedChat, setLoadingSavedChat] = useState(false);
  const [confirmingActionToken, setConfirmingActionToken] = useState('');
  const [shopContact, setShopContact] = useState<AssistantContact | null>(null);

  useEffect(() => {
    const onShare = (event: Event) => {
      const detail = (event as CustomEvent<{url?:string;expiresInDays?:number}>).detail || {};
      if (!detail.url) return;
      setMessages(current => [...current, { role: 'assistant', content: 'Here is your secure cart link. You can open it on another device or share it with someone. The link expires in ' + String(detail.expiresInDays || 7) + ' days.', shareUrl: detail.url, shareExpiresInDays: detail.expiresInDays || 7 }]);
      setError('');
    };
    const onError = (event: Event) => {
      const detail = (event as CustomEvent<{message?:string}>).detail || {};
      setError(detail.message || 'The cart link could not be created.');
    };
    const onRestored = (event: Event) => {
      const detail = (event as CustomEvent<{shop?:string;itemCount?:number}>).detail || {};
      setMessages(current => [...current, { role: 'assistant', content: 'Welcome! I restored ' + String(detail.itemCount || 'your') + ' item(s) from the shared cart. You can review everything before checkout.' }]);
    };
    window.addEventListener('dasmarket:assistant-share-link', onShare);
    window.addEventListener('dasmarket:assistant-share-link-error', onError);
    window.addEventListener('dasmarket:assistant-share-restored', onRestored);
    return () => {
      window.removeEventListener('dasmarket:assistant-share-link', onShare);
      window.removeEventListener('dasmarket:assistant-share-link-error', onError);
      window.removeEventListener('dasmarket:assistant-share-restored', onRestored);
    };
  }, []);
  useEffect(() => {
    try { localStorage.setItem(persistenceKey, saveConversation ? 'yes' : 'no'); } catch {}
    if (!saveConversation) return;
    let cancelled = false;
    setLoadingSavedChat(true);
    fetch('/api/ai', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'conversation-load', assistant, shopSlug: isJack ? shopSlug : undefined }),
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Sign in to load saved chats.');
      if (cancelled) return;
      const saved = Array.isArray(data.messages) ? data.messages.filter((item: any) => (item?.role === 'user' || item?.role === 'assistant') && typeof item?.content === 'string').slice(-40) : [];
      setConversationId(String(data.conversationId || ''));
      setMessages(saved.length ? [{ role: 'assistant', content: greeting }, ...saved] : [{ role: 'assistant', content: greeting }]);
      setError('');
    }).catch(error => { if (!cancelled) setError(error?.message || 'Saved chat could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoadingSavedChat(false); });
    return () => { cancelled = true; };
  }, [saveConversation, persistenceKey, assistant, isJack, shopSlug, greeting]);
  async function clearSavedConversation() {
    try {
      const response = await fetch('/api/ai', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'conversation-clear', assistant, shopSlug: isJack ? shopSlug : undefined }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Saved chat could not be cleared.');
      setConversationId('');
      resetChat();
      setError('Saved conversation cleared from your account.');
    } catch (error: any) { setError(error?.message || 'Saved chat could not be cleared.'); }
  }

  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
    inputRef.current?.focus();
  }, [open, messages, sending]);

  async function sendMessage(value?: string) {
    const content = String(value ?? draft).trim();
    if (!content || busyRef.current) return;
    if (containsCredentialInput(content)) {
      setError('For your security, never send passwords, OTPs, PINs or API keys in chat. Use the secure sign-in or verification form instead.');
      setDraft('');
      return;
    }
    const next: ChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(next);
    setDraft('');
    setError('');
    setSending(true);
    busyRef.current = true;
    try {
      const response = await fetch('/api/ai', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistant, shopSlug: isJack ? shopSlug : undefined, language, messages: next.slice(-12), persistConversation: saveConversation, conversationId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.reply) throw new Error(data.error || 'I couldn’t respond just now. Please try again.');
      let products: AssistantProduct[] = Array.isArray(data.products) ? data.products.filter((item: any) => item && typeof item.id === 'string' && typeof item.name === 'string').slice(0, 8) : [];
      if (isJack && products.length) {
        try {
          const host = window.location.hostname.toLowerCase();
          const pathScoped = PLATFORM_HOSTS.has(host) || host.endsWith('.vercel.app') || host.endsWith('.run.app') || host.endsWith('.googleusercontent.com') || host.endsWith('.aistudio.google.com');
          const tenantSubdomain = host.endsWith('.dasmarket.co.ke') && !['www','app','mambu'].includes(host.split('.')[0]);
          const params = new URLSearchParams();
          if ((pathScoped || tenantSubdomain) && shopSlug) params.set('slug', shopSlug);
          params.set('ids', products.map(item => item.id).join(','));
          const detailResponse = await fetch('/api/storefront?' + params.toString(), { credentials: 'same-origin', cache: 'no-store' });
          if (detailResponse.ok) {
            const detailData = await detailResponse.json();
            const details = new Map((Array.isArray(detailData.products) ? detailData.products : []).map((item: any) => [String(item.id), item]));
            products = products.map(item => {
              const detail: any = details.get(item.id);
              return detail ? { ...item, image: detail.imageUrl || detail.images?.[0] || item.image, stock: detail.stockQuantity } : item;
            });
          }
        } catch { /* Product text and price remain available if image lookup is unavailable. */ }
      }
      if (data.conversationId) setConversationId(String(data.conversationId));
      if (data.contact && typeof data.contact === 'object') setShopContact(data.contact);
      if (data.persistenceWarning) setError(String(data.persistenceWarning));
      setMessages(current => [...current, { role: 'assistant', content: String(data.reply), products, pendingAction: data.pendingAction || undefined }]);
    } catch (e: any) {
      setError(e?.message || 'Connection problem. Please try again.');
    } finally {
      setSending(false);
      busyRef.current = false;
      inputRef.current?.focus();
    }
  }

  async function confirmSellerAction(token: string, messageIndex: number) {
    if (confirmingActionToken) return;
    setConfirmingActionToken(token);
    try {
      const response = await fetch('/api/ai', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seller-action-confirm', assistant, token }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || 'The change could not be confirmed.');
      setMessages(current => [...current.map((item, index) => index === messageIndex ? { ...item, pendingAction: undefined } : item), { role: 'assistant', content: data.message + ' ' + data.productName + ': ' + (data.action === 'set_stock' ? 'stock is now ' + data.value : 'price is now KES ' + Number(data.value).toLocaleString('en-KE')) + '.' }]);
      setError('');
    } catch (error: any) {
      setError(error?.message || 'The change could not be confirmed.');
    } finally {
      setConfirmingActionToken('');
    }
  }

  function resetChat() {
    setMessages([{ role: 'assistant', content: greeting }]);
    setConversationId('');
    setError('');
    setDraft('');
  }

  return (
    <div className="das-ai-root" data-assistant={assistant}>
      {open && (
        <section className="das-ai-panel" aria-label={name + ' chat'} role="dialog" aria-modal="false">
          <header className="das-ai-header">
            <div className="das-ai-avatar" aria-hidden="true"><span>{isJack ? <ShoppingBag size={19}/> : <Sparkles size={19}/>}</span></div>
            <div className="das-ai-heading"><strong>{name}</strong><small>{isJack ? 'Shopping assistant' : 'DASMARKET support'} · Usually replies instantly</small></div>
            <button className="das-ai-iconbtn" type="button" aria-label="Start a new chat" onClick={resetChat}><RotateCcw size={17}/></button>
            <button className="das-ai-iconbtn" type="button" aria-label="Close chat" onClick={() => setOpen(false)}><X size={19}/></button>
          </header>
          <div className="das-ai-save-row">
            <label><input type="checkbox" checked={saveConversation} onChange={e => setSaveConversation(e.target.checked)}/> Save chat to my account</label>
            {saveConversation && <button type="button" onClick={clearSavedConversation} disabled={loadingSavedChat}>Clear saved chat</button>}
            {loadingSavedChat && <small>Loading saved chat…</small>}
          </div>
          <div className="das-ai-language">
            <span>Reply language</span>
            <select value={language} onChange={e => setLanguage(e.target.value)} aria-label="Reply language">
              <option value="auto">Auto detect</option><option value="en">English</option><option value="sw">Kiswahili</option><option value="sheng">Sheng</option>
            </select>
          </div>
          <div className="das-ai-messages" ref={listRef} aria-live="polite">
            {messages.map((message, index) => (
              <div className={'das-ai-message ' + (message.role === 'user' ? 'is-user' : 'is-assistant')} key={index}>
                {message.role === 'assistant' && <span className="das-ai-mini-avatar">{isJack ? <ShoppingBag size={13}/> : <Sparkles size={13}/>}</span>}
                <div className="das-ai-message-content">
                  <div className="das-ai-bubble">{message.content}</div>
                  {message.role === 'assistant' && message.pendingAction ? (
                    <div className="das-ai-action-preview">
                      <strong>Review this shop change</strong>
                      <span>{message.pendingAction.actionType === 'set_stock' ? 'Product stock' : 'Product price'} · {message.pendingAction.productName}</span>
                      <div><small>Current</small><b>{message.pendingAction.actionType === 'set_stock' ? (message.pendingAction.currentValue == null ? 'Untracked' : message.pendingAction.currentValue) : 'KES ' + Number(message.pendingAction.currentValue || 0).toLocaleString('en-KE')}</b></div>
                      <div><small>Proposed</small><b>{message.pendingAction.actionType === 'set_stock' ? message.pendingAction.nextValue : 'KES ' + Number(message.pendingAction.nextValue).toLocaleString('en-KE')}</b></div>
                      <small>Nothing changes until you confirm. This preview expires in {message.pendingAction.expiresInMinutes} minutes.</small>
                      <button type="button" disabled={confirmingActionToken === message.pendingAction.token || Boolean(confirmingActionToken)} onClick={() => void confirmSellerAction(message.pendingAction!.token, index)}>{confirmingActionToken === message.pendingAction.token ? 'Confirming…' : 'Confirm change'}</button>
                      <button type="button" className="das-ai-action-cancel" onClick={() => setMessages(current => current.map((item, i) => i === index ? { ...item, pendingAction: undefined } : item))}>Cancel</button>
                    </div>
                  ) : null}
                  {message.role === 'assistant' && message.shareUrl ? (
                    <a className="das-ai-shared-link" href={message.shareUrl} target="_blank" rel="noopener noreferrer">
                      <ShoppingBag size={14}/> Open shared cart
                    </a>
                  ) : null}
                  {message.role === 'assistant' && message.products?.length ? (
                    <div className="das-ai-product-list">
                      {message.products.map(product => (
                        <article className="das-ai-product" key={product.id}>
                          {product.image ? <img src={product.image} alt="" loading="lazy"/> : <span className="das-ai-product-placeholder"><ShoppingBag size={18}/></span>}
                          <div className="das-ai-product-info">
                            <strong>{product.name}</strong>
                            <span>{new Intl.NumberFormat('en-KE', { style: 'currency', currency: product.currency || 'KES', maximumFractionDigits: 0 }).format(Number(product.price || 0))}</span>
                            {product.stock === 0 ? <small>Out of stock</small> : product.stock == null ? <small>Stock not specified</small> : <small>Available</small>}
                            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('dasmarket:assistant-open-product', { detail: { productId: product.id } }))}>View details</button>
                            <button type="button" disabled={product.stock === 0} onClick={() => window.dispatchEvent(new CustomEvent('dasmarket:assistant-add-to-cart', { detail: { productId: product.id } }))}>Add to cart</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {sending && <div className="das-ai-message is-assistant"><span className="das-ai-mini-avatar">{isJack ? <ShoppingBag size={13}/> : <Sparkles size={13}/>}</span><div className="das-ai-bubble das-ai-typing"><i/><i/><i/></div></div>}
          </div>
          {messages.length === 1 && (
            <div className="das-ai-prompts">
              {(isJack ? ['Show me available products','Help me compare products','What would you recommend?'] : ['How do I create a shop?','Help with payments','I need account support']).map(prompt => <button key={prompt} type="button" onClick={() => sendMessage(prompt)}>{prompt}</button>)}
            </div>
          )}
          {!isJack && (
            <div className="das-ai-account-actions">
              <a href="/login">Sign in</a>
              {!window.location.hostname.toLowerCase().startsWith('adm.') && <a href="/signup">Create seller account</a>}
              <a href="/reset-password">Reset password</a>
              <small>Verification codes are sent and checked in the secure account forms, never in this chat.</small>
            </div>
          )}
          {isJack && (
            <div className="das-ai-checkout">
              <button className="das-ai-guided-checkout" type="button" onClick={() => sendMessage('Please guide me through checkout step by step. Help me review my cart and choose delivery and payment, then take me to the secure checkout to confirm and pay.')}>
                <Sparkles size={15}/> Complete checkout with Jack
              </button>
              <button className="das-ai-share-cart" type="button" onClick={() => window.dispatchEvent(new CustomEvent('dasmarket:assistant-share-cart'))}>
                <MessageCircle size={14}/> Share cart link
              </button>
              <a className="das-ai-direct-checkout" href={checkoutPath} onClick={event => {
                event.preventDefault();
                window.dispatchEvent(new CustomEvent('dasmarket:assistant-checkout'));
              }}>
                <ShoppingBag size={15}/> Continue to secure checkout
              </a>
              <small>Jack can guide you, but your personal details and payment are completed securely in the shop checkout.</small>
              <a className="das-ai-account-link" href={buyerLoginPath} onClick={event => {
                event.preventDefault();
                window.dispatchEvent(new CustomEvent('dasmarket:assistant-signin'));
              }}>Sign in to check orders or manage your account</a>
            </div>
          )}
          {shopContact && (shopContact.whatsapp || shopContact.phone || shopContact.email) ? (
            <div className="das-ai-human-handover">
              <span>{isJack ? 'Need a person? Contact the seller:' : 'Need a person? Contact DASMARKET support:'}</span>
              {(shopContact.whatsapp || shopContact.phone) ? (() => {
                const raw = String(shopContact.whatsapp || shopContact.phone || '').replace(/[^0-9]/g, '');
                const wa = raw.startsWith('0') ? '254' + raw.slice(1) : raw.length === 9 ? '254' + raw : raw;
                return wa ? <a href={'https://wa.me/' + wa} target="_blank" rel="noopener noreferrer">WhatsApp</a> : null;
              })() : null}
              {shopContact.email ? <a href={'mailto:' + shopContact.email}>Email</a> : null}
            </div>
          ) : null}
          {error && <div className="das-ai-error" role="alert">{error}</div>}
          <form className="das-ai-compose" onSubmit={e => { e.preventDefault(); void sendMessage(); }}>
            <input ref={inputRef} value={draft} onChange={e => setDraft(e.target.value)} placeholder={isJack ? 'Ask Jack about this shop…' : 'Ask DasBot anything…'} maxLength={1800} aria-label="Your message" />
            <button type="submit" disabled={!draft.trim() || sending} aria-label="Send message"><Send size={17}/></button>
          </form>
          <div className="das-ai-footnote"><CircleHelp size={12}/> AI can make mistakes. Verify important details.</div>
        </section>
      )}
      <button className={'das-ai-launcher' + (open ? ' is-open' : '')} type="button" onClick={() => setOpen(value => !value)} aria-label={open ? 'Close assistant' : 'Open ' + name}>
        {open ? <X size={23}/> : <><span className="das-ai-launcher-avatar">{isJack ? <ShoppingBag size={19}/> : <Sparkles size={20}/>}</span><span className="das-ai-launcher-label">{name}</span><MessageCircle className="das-ai-launcher-chat" size={16}/></>}
      </button>
    </div>
  );
}
