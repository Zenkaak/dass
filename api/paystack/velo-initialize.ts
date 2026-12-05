import { timingSafeEqual } from 'node:crypto';
import { getCentralPaystackCredentials } from '../../server/paystack.js';

const PLANS = {
  plus: { 7: 29000, 30: 58000, 180: 189600 },
  gold: { 7: 48450, 30: 96880, 180: 299760 },
  platinum: { 7: 83900, 30: 167900, 180: 479900 },
} as const;

function normalizeKenyanPhone(value: unknown) {
  const digits = String(value ?? '').replace(/[^0-9]/g, '');
  if (/^254[17][0-9]{8}$/.test(digits)) return '+' + digits;
  if (/^0[17][0-9]{8}$/.test(digits)) return '+254' + digits.slice(1);
  if (/^[17][0-9]{8}$/.test(digits)) return '+254' + digits;
  return null;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = String(process.env.VELO_PAYSTACK_ROUTER_SECRET || '');
  const supplied = String(req.headers['x-velo-router-secret'] || '');
  if (!/^[a-f0-9]{64}$/i.test(secret) || !/^[a-f0-9]{64}$/i.test(supplied)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!timingSafeEqual(Buffer.from(secret), Buffer.from(supplied))) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    const reference = String(req.query?.reference || '');
    if (!/^VELO_[a-f0-9]{32}$/i.test(reference)) {
      return res.status(400).json({ error: 'Invalid VELO payment reference.' });
    }
    try {
      const credentials = await getCentralPaystackCredentials();
      const response = await fetch('https://api.paystack.co/transaction/verify/' + encodeURIComponent(reference), {
        headers: { Authorization: 'Bearer ' + credentials.secretKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.status || String(payload?.data?.reference || '') !== reference) {
        return res.status(502).json({ error: 'Could not verify payment status.' });
      }
      const tx = payload.data;
      return res.status(200).json({
        reference,
        status: String(tx.status || 'pending'),
        amount: Number(tx.amount || 0),
        currency: String(tx.currency || ''),
        transactionId: String(tx.id || ''),
        channel: String(tx.channel || ''),
      });
    } catch (error: any) {
      console.error('[VELO Paystack status]', String(error?.message || error).slice(0, 180));
      return res.status(503).json({ error: 'Payment status is temporarily unavailable.' });
    }
  }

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
  const paymentMethod = String(body.paymentMethod || 'card').toLowerCase();
  const phone = normalizeKenyanPhone(body.phoneNumber);
  if (
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$/i.test(email) ||
    !/^VELO_[a-f0-9]{32}$/i.test(reference) ||
    !Object.prototype.hasOwnProperty.call(PLANS, tier) ||
    ![7, 30, 180].includes(durationDays) ||
    PLANS[tier]?.[durationDays as 7 | 30 | 180] !== amount ||
    !['card', 'airtel', 'pesalink'].includes(paymentMethod)
  ) {
    return res.status(400).json({ error: 'Invalid VELO checkout request.' });
  }
  if ((paymentMethod === 'airtel' || paymentMethod === 'pesalink') && !phone && paymentMethod === 'airtel') {
    return res.status(400).json({ error: 'Enter a valid Kenyan Airtel Money number.' });
  }

  try {
    const credentials = await getCentralPaystackCredentials();
    if (paymentMethod === 'card') {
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
          channels: ['card'],
          callback_url: 'https://velorr.vercel.app/payments/return',
          metadata: { app: 'VELO', tier, duration_days: durationDays, payment_method: 'card' },
        }),
        signal: AbortSignal.timeout(15000),
      });
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.status || !payload?.data?.authorization_url) {
        console.error('[VELO Paystack card initialize]', payload?.message || response.status);
        return res.status(502).json({ error: 'Paystack could not initialize card checkout.' });
      }
      return res.status(200).json({
        paymentMethod,
        authorizationUrl: payload.data.authorization_url,
        reference,
      });
    }

    const chargeBody: Record<string, unknown> = {
      email,
      amount,
      currency: 'KES',
      reference,
      metadata: { app: 'VELO', tier, duration_days: durationDays, payment_method: paymentMethod },
    };
    if (paymentMethod === 'airtel') {
      chargeBody.mobile_money = { phone, provider: 'atl' };
    } else {
      chargeBody.bank_transfer = {
        account_expires_at: new Date(Date.now() + 25 * 60 * 1000).toISOString(),
      };
    }

    const response = await fetch('https://api.paystack.co/charge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + credentials.secretKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(chargeBody),
      signal: AbortSignal.timeout(15000),
    });
    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.status || !payload?.data?.reference) {
      console.error('[VELO Paystack charge initialize]', payload?.message || response.status);
      return res.status(502).json({
        error: paymentMethod === 'airtel'
          ? 'Paystack could not send the Airtel Money prompt.'
          : 'Paystack could not create a PesaLink payment account.',
      });
    }

    const data = payload.data;
    if (paymentMethod === 'airtel') {
      return res.status(200).json({
        paymentMethod,
        reference,
        status: data.status || 'pay_offline',
        displayText: data.display_text || 'Approve the payment prompt on your Airtel Money phone.',
      });
    }

    const transfer = data.bank_transfer || {};
    return res.status(200).json({
      paymentMethod,
      reference,
      status: data.status || 'pending',
      bankName: transfer.bank_name || data.bank || 'PesaLink',
      accountName: transfer.account_name || data.account_name || '',
      accountNumber: transfer.account_number || data.account_number || '',
      accountExpiresAt: transfer.account_expires_at || data.account_expires_at || null,
      instructions: data.display_text || 'Send the exact amount to the temporary account number and use the transaction reference as the payment narration.',
    });
  } catch (error: any) {
    console.error('[VELO Paystack initialize]', String(error?.message || error).slice(0, 180));
    return res.status(503).json({ error: 'Payment service temporarily unavailable.' });
  }
}
