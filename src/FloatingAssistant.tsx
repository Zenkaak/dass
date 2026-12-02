import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Send, Sparkles, X, ShoppingBag, CircleHelp, RotateCcw, ShoppingCart, Maximize2, Minimize2 } from 'lucide-react';
import jackAvatarImg from './assets/images/jack_assistant_avatar_1796201027299.jpg';
import './floating-assistant.css';

type AssistantProduct = { id: string; name: string; description?: string; price: number; currency: string; stock: number | null; image?: string | null; quantity?: number };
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
  const [assistant, setAssistant] = useState<'jack'|'dasbot'>(assistantForLocation);
  useEffect(() => {
    const refreshAssistant = () => setAssistant(assistantForLocation());
    const onShopResolved = () => setAssistant('jack');
    window.addEventListener('popstate', refreshAssistant);
    window.addEventListener('dasmarket:shop-resolved', onShopResolved);
    window.addEventListener('dasmarket:platform-route-changed', refreshAssistant);
    return () => {
      window.removeEventListener('popstate', refreshAssistant);
      window.removeEventListener('dasmarket:shop-resolved', onShopResolved);
      window.removeEventListener('dasmarket:platform-route-changed', refreshAssistant);
    };
  }, []);
  const isJack = assistant === 'jack';
  const showCartButton = isJack;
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
  const rootRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const [jackAvatarFailed, setJackAvatarFailed] = useState(false);
  const [bottomOffset, setBottomOffset] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [isWideViewport, setIsWideViewport] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 641 : true));
  const initialShopSlug = useMemo(() => {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.dasmarket.co.ke') && !['www','app','mambu'].includes(host.split('.')[0])) return host.split('.')[0];
    const isPlatformHost = PLATFORM_HOSTS.has(host) || host.endsWith('.vercel.app') || host.endsWith('.run.app') || host.endsWith('.googleusercontent.com') || host.endsWith('.aistudio.google.com');
    if (!isPlatformHost) return '';
    const path = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    return path.length && !PLATFORM_PATHS.has(path[0]) ? path[0] : '';
  }, []);
  const [shopSlug,setShopSlug] = useState(initialShopSlug);
  useEffect(()=>{
    const onShopResolved=(event:Event)=>{const resolved=String((event as CustomEvent<{slug?:string}>).detail?.slug||'').trim().toLowerCase();if(resolved)setShopSlug(resolved);};
    window.addEventListener('dasmarket:shop-resolved',onShopResolved);
    return()=>window.removeEventListener('dasmarket:shop-resolved',onShopResolved);
  },[]);

  const persistenceKey = useMemo(() => 'das-ai-save-' + assistant + '-' + (shopSlug || 'platform'), [assistant, shopSlug]);
  const [saveConversation, setSaveConversation] = useState(() => {
    try { return localStorage.getItem('das-ai-save-' + assistant + '-' + (shopSlug || 'platform')) === 'yes'; } catch { return false; }
  });
  const [conversationId, setConversationId] = useState('');
  const [loadingSavedChat, setLoadingSavedChat] = useState(false);
  const [confirmingActionToken, setConfirmingActionToken] = useState('');
  const [addingProductIds, setAddingProductIds] = useState<string[]>([]);
  const [cartProductIds, setCartProductIds] = useState<string[]>([]);
  const [cartItemCount, setCartItemCount] = useState(0);
  const cartUpdateVersionRef = useRef(0);
  const [shopContact, setShopContact] = useState<AssistantContact | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login'|'signup'|'reset'>('login');
  const [authStep, setAuthStep] = useState<'details'|'password'|'verify'>('details');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authCode, setAuthCode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [authError, setAuthError] = useState('');

  // A storefront can briefly answer with its initial empty React state while
  // its persisted cart is still hydrating. Never treat that first empty reply
  // as authoritative: retry, then consult the shared live snapshot.
  function requestLiveCartSnapshot(): Promise<any[]> {
    return new Promise(resolve => {
      let settled = false;
      let attempts = 0;
      let retryTimer: number | undefined;
      let lastNonEmpty: any[] = [];
      const finish = (items: any[]) => {
        if (settled) return;
        settled = true;
        if (retryTimer !== undefined) window.clearTimeout(retryTimer);
        resolve(Array.isArray(items) ? items : []);
      };
      const request = () => {
        if (settled) return;
        attempts += 1;
        window.dispatchEvent(new CustomEvent('dasmarket:assistant-cart-query', {
          detail: { callback: (items: any[]) => {
            if (Array.isArray(items) && items.some(item => item && Number(item.quantity) > 0)) {
              lastNonEmpty = items;
              finish(items);
            }
          } }
        }));
        if (attempts >= 8) {
          retryTimer = window.setTimeout(() => {
            const fallback = (window as any).__dasmarketLiveCart;
            const fallbackItems = fallback && Array.isArray(fallback.items)
              ? fallback.items.filter((item: any) => item && Number(item.quantity) > 0)
              : [];
            if (fallbackItems.length) finish(fallbackItems);
            else if (lastNonEmpty.length) finish(lastNonEmpty);
            else finish([]);
          }, 180);
        } else {
          retryTimer = window.setTimeout(request, 150);
        }
      };
      request();
    });
  }
  async function authCall(action:string, payload:Record<string,string>={}) {
    const response = await fetch('/api/buyer-auth?action='+encodeURIComponent(action), {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:shopSlug,...payload})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error||'Account request failed.');
    return data;
  }
  async function submitAuth(event:React.FormEvent) {
    event.preventDefault(); if(authBusy)return;
    setAuthBusy(true);setAuthError('');setAuthNotice('');
    try {
      if(authMode==='login' && authStep==='details') {
        setAuthStep('password');
      } else if(authMode==='login' && authStep==='password') {
        const email=authEmail.trim().toLowerCase();
        if(!email || !authPassword) throw new Error('Please enter both your email address and password.');
        const data=await authCall('begin-login',{email,password:authPassword});
        setAuthStep('verify');setAuthPassword('');
        setAuthNotice(data.message||'A sign-in code has been sent to your email.');
      } else if(authMode==='login') {
        const data=await authCall('verify-login',{email:authEmail.trim().toLowerCase(),code:authCode.trim()});
        window.dispatchEvent(new CustomEvent('dasmarket:buyer-authenticated',{detail:{customer:data.customer}}));
        setAuthOpen(false);setAuthPassword('');setAuthCode('');
        setMessages(current=>[...current,{role:'assistant',content:'Your email is verified and you are signed in. I can now help with your orders and account for this shop.'}]);
      } else if(authMode==='signup' && authStep==='details') {
        if(authPassword.length<10 || !/[A-Za-z]/.test(authPassword) || !/[0-9]/.test(authPassword)) throw new Error('Use at least 10 characters, including letters and numbers.');
        const data=await authCall('send-code',{email:authEmail});setAuthStep('verify');setAuthNotice(data.message||'A verification code has been sent to your email.');
      } else if(authMode==='signup') {
        const data=await authCall('signup',{name:authName,email:authEmail,phone:authPhone,password:authPassword,code:authCode});
        window.dispatchEvent(new CustomEvent('dasmarket:buyer-authenticated',{detail:{customer:data.customer}}));
        setAuthOpen(false);setAuthPassword('');setAuthCode('');
        setMessages(current=>[...current,{role:'assistant',content:'Your account is ready and you are signed in. Welcome!'}]);
      } else if(authMode==='reset' && authStep==='details') {
        const data=await authCall('send-reset-code',{email:authEmail});setAuthStep('verify');setAuthNotice(data.message||'If an account exists, a verification email has been sent.');
      } else {
        await authCall('reset-password',{email:authEmail,password:authPassword,code:authCode});
        setAuthMode('login');setAuthStep('details');setAuthPassword('');setAuthCode('');setAuthNotice('Password updated. Sign in with your new password.');
      }
    } catch(error:any){setAuthError(error?.message||'Could not complete that account step.');}
    finally{setAuthBusy(false);}
  }
  function openAuth(mode:'login'|'signup'|'reset'='login') {
    setAuthMode(mode);setAuthStep('details');setAuthOpen(true);setAuthError('');setAuthNotice('');setAuthCode('');setAuthPassword('');
  }

  useEffect(() => {
    const applyCart = (cart: Record<string, number>) => {
      const entries = Object.entries(cart || {}).filter(([, quantity]) => Number(quantity) > 0);
      setCartProductIds(entries.map(([id]) => id));
      setCartItemCount(entries.reduce((sum, [, quantity]) => sum + Math.max(0, Number(quantity) || 0), 0));
    };
    const onCartUpdated = (event: Event) => { cartUpdateVersionRef.current += 1; applyCart((event as CustomEvent<{cart?:Record<string,number>}>).detail?.cart || {}); };
    const onCartResult = (event: Event) => {
      const detail = (event as CustomEvent<{productId?:string;success?:boolean}>).detail || {};
      if (detail.success && detail.productId) setCartProductIds(current => current.includes(detail.productId!) ? current : [...current, detail.productId!]);
      if (detail.productId) setAddingProductIds(current => current.filter(id => id !== detail.productId));
    };
    window.addEventListener('dasmarket:cart-updated', onCartUpdated);
    window.addEventListener('dasmarket:assistant-cart-result', onCartResult);
    return () => {
      window.removeEventListener('dasmarket:cart-updated', onCartUpdated);
      window.removeEventListener('dasmarket:assistant-cart-result', onCartResult);
    };
  }, []);
  useEffect(() => {
    if (!open || !isJack) return;
    let active = true;
    const cartVersionAtRequest = cartUpdateVersionRef.current;
    const applySnapshot = (items:any[]) => {
      if (!active || cartUpdateVersionRef.current !== cartVersionAtRequest) return;
      setCartProductIds(items.map(item => String(item.id)));
      setCartItemCount(items.reduce((sum,item) => sum + Math.max(0,Number(item.quantity)||0),0));
    };
    requestLiveCartSnapshot().then(applySnapshot);
    return () => { active = false; };
  }, [open, isJack]);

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

  useEffect(() => {
    const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 641px)')
      : null;
    const syncViewport = () => setIsWideViewport(mq ? mq.matches : window.innerWidth >= 641);
    syncViewport();
    if (!mq) {
      window.addEventListener('resize', syncViewport, { passive: true });
      return () => window.removeEventListener('resize', syncViewport);
    }
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  // Track the actually visible mobile viewport. Android Chrome can keep the
  // layout viewport at full height when the software keyboard opens; using
  // VisualViewport keeps the chat composer attached to the keyboard instead
  // of leaving an empty strip below it.
  useEffect(() => {
    const viewport = window.visualViewport;
    const syncChatViewport = () => {
      const height = viewport?.height || window.innerHeight;
      const top = viewport?.offsetTop || 0;
      document.documentElement.style.setProperty('--das-ai-vv-height', Math.round(height) + 'px');
      document.documentElement.style.setProperty('--das-ai-vv-top', Math.max(0, Math.round(top)) + 'px');
    };
    const previousHeight = document.documentElement.style.getPropertyValue('--das-ai-vv-height');
    const previousTop = document.documentElement.style.getPropertyValue('--das-ai-vv-top');
    syncChatViewport();
    viewport?.addEventListener('resize', syncChatViewport);
    viewport?.addEventListener('scroll', syncChatViewport);
    window.addEventListener('resize', syncChatViewport, { passive: true });
    return () => {
      viewport?.removeEventListener('resize', syncChatViewport);
      viewport?.removeEventListener('scroll', syncChatViewport);
      window.removeEventListener('resize', syncChatViewport);
      if (previousHeight) document.documentElement.style.setProperty('--das-ai-vv-height', previousHeight);
      else document.documentElement.style.removeProperty('--das-ai-vv-height');
      if (previousTop) document.documentElement.style.setProperty('--das-ai-vv-top', previousTop);
      else document.documentElement.style.removeProperty('--das-ai-vv-top');
    };
  }, []);

  useEffect(() => {
    const splitActive = open && isWideViewport && !fullscreen;
    const lockScroll = open && (!isWideViewport || fullscreen);
    document.documentElement.classList.toggle('das-ai-split-active', splitActive);
    const raf = window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    if (lockScroll) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!open || event.key !== 'Escape') return;
      if (authOpen) setAuthOpen(false);
      else setOpen(false);
    };
    if (open) window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      document.documentElement.classList.remove('das-ai-split-active');
      if (open) window.removeEventListener('keydown', onKeyDown);
      if (lockScroll) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
      }
      window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
  }, [open, fullscreen, isWideViewport, authOpen]);

  useEffect(() => {
    let rafId = 0;
    const measureBottomClearance = () => {
      rafId = 0;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!vw || !vh) return;
      const rightEdge = vw <= 640 ? 12 : 20;
      const measuredWidth = launcherRef.current?.getBoundingClientRect().width || 0;
      const expectedWidth = isJack && vw <= 640 ? 50 : Math.max(measuredWidth, 56);
      const launcherRight = vw - rightEdge;
      const launcherLeft = launcherRight - expectedWidth;
      const obstacles = document.querySelectorAll<HTMLElement>(
        '.sf-mobile-cartbar, .sf-checkout-footer-bar, .sf-collection-floating-bar, .sf-whatsapp-float'
      );
      let requiredBottom = 0;
      for (const el of Array.from(obstacles)) {
        if (el.getAttribute('aria-hidden') === 'true' || el.classList.contains('is-obscured')) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (rect.bottom <= vh - 120 || rect.top >= vh) continue;
        if (rect.right <= launcherLeft - 8 || rect.left >= launcherRight + 8) continue;
        const candidate = Math.ceil(vh - rect.top + 10);
        if (candidate > requiredBottom) requiredBottom = candidate;
      }
      const next = requiredBottom > 0 ? Math.min(requiredBottom, Math.max(88, Math.floor(vh * 0.32))) : null;
      setBottomOffset(prev => (prev === next ? prev : next));
    };
    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(measureBottomClearance);
    };
    schedule();
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(mutations => {
          if (rootRef.current && mutations.every(m => rootRef.current!.contains(m.target))) return;
          schedule();
        })
      : null;
    if (observer && document.body) {
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    }
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('dasmarket:cart-updated', schedule);
    window.addEventListener('dasmarket:shop-resolved', schedule);
    window.addEventListener('dasmarket:platform-route-changed', schedule);
    window.addEventListener('popstate', schedule);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('dasmarket:cart-updated', schedule);
      window.removeEventListener('dasmarket:shop-resolved', schedule);
      window.removeEventListener('dasmarket:platform-route-changed', schedule);
      window.removeEventListener('popstate', schedule);
    };
  }, [isJack, open, cartItemCount]);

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
    if (isJack && content.length < 100 && /\b(sign\s*in|log\s*in|login|sign\s*up|create\s+(?:an?\s+)?account|register|forgot\s+(?:my\s+)?password|reset\s+(?:my\s+)?password)\b/i.test(content)) {
      const mode = /sign\s*up|create|register/i.test(content) ? 'signup' : /forgot|reset/i.test(content) ? 'reset' : 'login';
      openAuth(mode as 'login'|'signup'|'reset');
      setMessages(current=>[...current,{role:'assistant',content:mode==='login'?'Of course. What email address did you register with?':mode==='signup'?'Absolutely. Let’s create your buyer account securely. Please enter your details.':'I can help you reset your password. Enter your registered email address.'}]);
      return;
    }
    setSending(true);
    busyRef.current = true;
    try {
      const cartIntent = isJack && /\b(?:my\s+)?cart\b|\b(?:what|items?)\s+(?:is|are)\s+in\s+(?:my\s+)?cart\b/i.test(content);
      if (cartIntent) {
        const cartItems = await requestLiveCartSnapshot();
        const validItems = cartItems.filter(item => item && typeof item.id === 'string' && Number(item.quantity) > 0);
        if (!validItems.length) {
          setMessages(current => [...current, { role: 'assistant', content: 'I could not read your live storefront cart just now. I don’t want to tell you it is empty when the cart may still contain items. Please open the cart icon to view the current items, or try asking me again.' }]);
        } else {
          const totalQuantity = validItems.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0), 0);
          const totalValue = validItems.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.unitPrice) || 0), 0);
          const lines = validItems.map(item => '• ' + String(item.name || 'Item') + ' × ' + Number(item.quantity) + ' — KES ' + (Math.max(0, Number(item.unitPrice) || 0) * Number(item.quantity)).toLocaleString('en-KE')).join('\n');
          setMessages(current => [...current, { role: 'assistant', content: 'Your live cart has ' + totalQuantity + ' item' + (totalQuantity === 1 ? '' : 's') + ':\n\n' + lines + '\n\nCart total: KES ' + totalValue.toLocaleString('en-KE') + '. You can tap the cart icon above to review your items and proceed to checkout.' }]);
        }
        setSending(false);
        busyRef.current = false;
        inputRef.current?.focus();
        return;
      }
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

  function renderAvatarVisual(iconSize: number) {
    if (!isJack) return <Sparkles size={iconSize}/>;
    if (jackAvatarFailed) return <ShoppingBag size={iconSize}/>;
    return (
      <img
        className="das-ai-avatar-photo"
        src={jackAvatarImg}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setJackAvatarFailed(true)}
      />
    );
  }

  return (
    <div
      ref={rootRef}
      className={'das-ai-root' + (bottomOffset !== null ? ' has-bottom-clearance' : '')}
      data-assistant={assistant}
      style={bottomOffset !== null ? ({ '--das-ai-bottom': `${bottomOffset}px` } as React.CSSProperties) : undefined}
    >
      {open && (
        <>
          {fullscreen && isWideViewport && <div className="das-ai-backdrop" aria-hidden="true" onClick={() => setFullscreen(false)} />}
          <section
            className={'das-ai-panel' + (fullscreen ? ' is-fullscreen' : isWideViewport ? ' is-split' : '')}
            aria-label={name + ' chat'}
            role="dialog"
            aria-modal={fullscreen || !isWideViewport ? 'true' : 'false'}
          >
            <header className="das-ai-header">
              <div className="das-ai-avatar" aria-hidden="true"><span>{renderAvatarVisual(19)}</span></div>
              <div className="das-ai-heading"><strong>{name}</strong><small>{isJack ? 'Shopping assistant' : 'DASMARKET support'} · Usually replies instantly</small></div>
              {showCartButton && <button className="das-ai-cartbtn" type="button" title="Open shopping cart" aria-label={cartItemCount + " items in cart. Open cart"} onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent("dasmarket:assistant-checkout")); }}><ShoppingCart size={18}/><span>{cartItemCount}</span></button>}
              <button className="das-ai-iconbtn das-ai-expand-btn" type="button" title={fullscreen ? 'Split screen' : 'Expand full screen'} aria-label={fullscreen ? 'Switch to split screen' : 'Expand full screen'} onClick={() => setFullscreen(value => !value)}>{fullscreen ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}</button>
              <button className="das-ai-iconbtn" type="button" title="Start a new chat" aria-label="Start a new chat" onClick={resetChat}><RotateCcw size={17}/></button>
              <button className="das-ai-iconbtn" type="button" title="Close chat" aria-label="Close chat" onClick={() => setOpen(false)}><X size={19}/></button>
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
          <div className={'das-ai-messages' + (messages.length === 1 && !sending ? ' is-welcome' : '')} ref={listRef} aria-live="polite">
            {messages.map((message, index) => (
              <div className={'das-ai-message ' + (message.role === 'user' ? 'is-user' : 'is-assistant')} key={index}>
                {message.role === 'assistant' && <span className="das-ai-mini-avatar">{renderAvatarVisual(13)}</span>}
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
                            {product.quantity ? <small>Original order quantity: {product.quantity}</small> : product.stock === 0 ? <small>Out of stock</small> : product.stock == null ? <small>Stock not specified</small> : <small>Available</small>}
                            <button type="button" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent('dasmarket:assistant-open-product', { detail: { productId: product.id } })); }}>View details</button>
                            <button type="button" disabled={product.stock === 0 || addingProductIds.includes(product.id) || cartProductIds.includes(product.id)} onClick={() => { setAddingProductIds(current => current.includes(product.id) ? current : [...current, product.id]); window.dispatchEvent(new CustomEvent('dasmarket:assistant-add-to-cart', { detail: { productId: product.id, quantity: product.quantity || 1 } })); }}>{cartProductIds.includes(product.id) ? 'In cart' : addingProductIds.includes(product.id) ? 'Adding…' : product.quantity && product.quantity > 1 ? `Add ${product.quantity} to cart` : 'Add to cart'}</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {sending && <div className="das-ai-message is-assistant"><span className="das-ai-mini-avatar">{renderAvatarVisual(13)}</span><div className="das-ai-bubble das-ai-typing"><i/><i/><i/></div></div>}
            {messages.length === 1 && !sending && <p className="das-ai-welcome-note">Tell me what you’re looking for, or choose a suggestion below to get started.</p>}
          </div>
          {messages.length === 1 && (
            <div className="das-ai-prompts is-welcome">
              {(isJack ? ['Show me available products','Help me compare products','What are your delivery options?'] : ['How do I create a shop?','Help with payments','I need account support']).map(prompt => <button key={prompt} type="button" onClick={() => sendMessage(prompt)}>{prompt}</button>)}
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
          
          {isJack && authOpen && <div className="das-ai-auth-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setAuthOpen(false);}}>
            <form className="das-ai-auth-modal" onSubmit={submitAuth} aria-label="Buyer account access">
              <div className="das-ai-auth-head"><strong>{authMode==='login'?'Sign in':authMode==='signup'?'Create your account':'Reset password'}</strong><button type="button" onClick={()=>setAuthOpen(false)} aria-label="Close">×</button></div>
              {authMode==='signup'&&authStep==='details'&&<label>Full name<input required value={authName} onChange={e=>setAuthName(e.target.value)} autoComplete="name"/></label>}
              <label>Email address<input required type="email" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} autoComplete="email"/></label>
              {authMode==='signup'&&authStep==='details'&&<label>Mobile number<input required value={authPhone} onChange={e=>setAuthPhone(e.target.value)} placeholder="07… or +254…" autoComplete="tel"/></label>}
              {((authMode==='login'&&authStep==='password')||(authMode==='signup'&&authStep==='details')||(authMode==='reset'&&authStep==='verify'))&&<label>{authMode==='reset'?'New password':'Password'}<input required type="password" minLength={10} maxLength={128} value={authPassword} onChange={e=>setAuthPassword(e.target.value)} autoComplete={authMode==='login'?'current-password':'new-password'}/></label>}
              {authStep==='verify'&&<label>6-digit email code<input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={authCode} onChange={e=>setAuthCode(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>}
              {authError&&<p className="das-ai-auth-error" role="alert">{authError}</p>}{authNotice&&<p className="das-ai-auth-notice" role="status">{authNotice}</p>}
              <button className="das-ai-auth-submit" type="submit" disabled={authBusy}>{authBusy?'Please wait…':authMode==='login'?(authStep==='details'?'Continue':authStep==='password'?'Send sign-in code':'Verify and sign in'):authMode==='signup'?(authStep==='details'?'Send verification code':'Create account'):(authStep==='details'?'Send reset code':'Update password')}</button>
              {authMode==='login'&&(authStep==='details'||authStep==='password')&&<button className="das-ai-auth-link" type="button" onClick={()=>openAuth('reset')}>Forgot password?</button>}{authMode==='login'&&authStep==='password'&&<button className="das-ai-auth-link" type="button" onClick={()=>{setAuthStep('details');setAuthPassword('');setAuthError('');}}>Back to email</button>}{authStep==='verify'&&<button className="das-ai-auth-link" type="button" onClick={()=>{setAuthStep('details');setAuthCode('');setAuthNotice('');setAuthError('');}}>Change details / resend later</button>}
              {authMode!=='login'&&<button className="das-ai-auth-link" type="button" onClick={()=>{setAuthMode('login');setAuthStep('details');setAuthNotice('');setAuthError('');}}>Back to sign in</button>}
            </form></div>}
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
        </>
      )}
      {!open && (
        <button ref={launcherRef} className="das-ai-launcher" type="button" title={'Chat with ' + name} onClick={() => setOpen(true)} aria-label={'Chat with ' + name}>
          <span className="das-ai-launcher-avatar">{renderAvatarVisual(19)}</span>
          <span className="das-ai-launcher-label">{name}</span>
          <span className="das-ai-launcher-chat" aria-hidden="true"><MessageCircle size={isJack ? 12 : 16}/></span>
        </button>
      )}
    </div>
  );
}
