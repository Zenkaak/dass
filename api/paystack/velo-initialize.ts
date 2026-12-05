import { timingSafeEqual } from 'node:crypto';
import { getCentralPaystackCredentials } from '../../server/paystack.js';

const PLANS = {
  plus: { 7: 29000, 30: 58000, 180: 189600 },
  gold: { 7: 48450, 30: 96880, 180: 299760 },
  platinum: { 7: 83900, 30: 167900, 180: 479900 },
} as const;

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const secret = String(process.env.VELO_PAYSTACK_ROUTER_SECRET || '');
  const supplied = String(req.headers['x-velo-router-secret'] || '');
  if (!/^[a-f0-9]{64}$/i.test(secret) || !/^[a-f0-9]{64}$/i.test(supplied)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!timingSafeEqual(Buffer.from(secret), Buffer.from(supplied))) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const body = req.body || {};
  const tier = body.tier as keyof typeof PLANS;
  const durationDays = Number(body.durationDays) as 7 | 30 | 180;
  const reference = String(body.reference || '');
  const email = String(body.email || '').trim().toLowerCase();
  const amount = Number(body.amountMinor);
  if (
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) ||
    !/^VELO_[a-f0-9]{32}$/i.test(reference) ||
    !Object.prototype.hasOwnProperty.call(PLANS, tier) ||
    ![7, 30, 180].includes(durationDays) ||
    PLANS[tier]?.[durationDays as 7 | 30 | 180] !== amount
  ) {
    return res.status(400).json({ error: 'Invalid VELO checkout request.' });
  }

  try {
    const credentials = await getCentralPaystackCredentials();
    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + credentials.secretKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        email,
        amount,
        currency: 'KES',
        reference,
        callback_url: 'https://velorr.vercel.app/payments/return',
        metadata: { app: 'VELO', tier, duration_days: durationDays },
      }),
      signal: AbortSignal.timeout(15000),
    });
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.status || !payload?.data?.authorization_url) {
      console.error('[VELO Paystack initialize]', payload?.message || response.status);
      return res.status(502).json({ error: 'Paystack could not initialize checkout.' });
    }
    return res.status(200).json({
      authorizationUrl: payload.data.authorization_url,
      reference,
    });
  } catch (error: any) {
    console.error('[VELO Paystack initialize]', String(error?.message || error).slice(0, 180));
    return res.status(503).json({ error: 'Payment service temporarily unavailable.' });
  }
}
