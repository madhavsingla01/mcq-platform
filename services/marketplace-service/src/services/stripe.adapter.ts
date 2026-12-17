import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Account, AccountCreated, AccountLink, Charge, CheckoutCreated, CheckoutSession,
  Refund, RefundList, PayoutList, CheckoutNotice, validateStripeEvent } from '../validators/stripe-response.js';

type FormValue = string | number | boolean | null | undefined;

export class StripeTestAdapter {
  constructor(private readonly key = process.env.STRIPE_SECRET_KEY || '',
    private readonly fetcher: typeof fetch = fetch) {}

  get configured() { return this.key.startsWith('sk_test_') && Boolean(process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')); }

  private async call<T>(schema: z.ZodType<T>, path: string, values?: Record<string, FormValue>, idempotencyKey?: string,
    accountId?: string) {
    if (!this.key.startsWith('sk_test_')) throw new Error('Stripe test mode is not configured');
    const base = process.env.NODE_ENV === 'test' && process.env.STRIPE_TEST_API_BASE
      ? process.env.STRIPE_TEST_API_BASE : 'https://api.stripe.com';
    const method = values ? 'POST' : 'GET';
    const body = values ? new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined && value !== null)
      .map(([name, value]) => [name, String(value)])) : undefined;
    const response = await this.fetcher(`${base}${path}`, { method,
      headers: { Authorization: `Bearer ${this.key}`, 'Stripe-Version': '2026-10-28.endive',
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        ...(accountId ? { 'Stripe-Account': accountId } : {}) }, ...(body ? { body } : {}),
      signal: AbortSignal.timeout(15000),
    });
    let result: unknown;
    try { result = await response.json(); }
    catch { throw new Error('Invalid Stripe provider response'); }
    if (!response.ok) {
      const parsed = z.object({ error: z.object({ code: z.string().regex(/^[a-z0-9_]{1,80}$/) }) }).safeParse(result);
      throw new Error(`Stripe request failed (${response.status}): ${parsed.success ? parsed.data.error.code : 'provider_error'}`);
    }
    const parsed = schema.safeParse(result);
    if (!parsed.success) throw new Error('Invalid Stripe provider response');
    return parsed.data;
  }

  createCheckout(input: { orderId: string; title: string; amountMinor: number; currency: string;
    sellerAccountId: string; commissionMinor: number; buyerEmail?: string; successUrl: string; cancelUrl: string }) {
    return this.call(CheckoutCreated, '/v1/checkout/sessions', {
      mode: 'payment', 'payment_method_types[0]': 'card',
      'line_items[0][price_data][currency]': input.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': input.amountMinor,
      'line_items[0][price_data][product_data][name]': input.title.slice(0, 200),
      'line_items[0][quantity]': 1, client_reference_id: input.orderId,
      'metadata[orderId]': input.orderId, 'payment_intent_data[metadata][orderId]': input.orderId,
      'payment_intent_data[application_fee_amount]': input.commissionMinor,
      'payment_intent_data[transfer_data][destination]': input.sellerAccountId,
      'invoice_creation[enabled]': true,
      ...(process.env.STRIPE_AUTOMATIC_TAX === 'true' ? { 'automatic_tax[enabled]': true } : {}),
      ...(input.buyerEmail ? { customer_email: input.buyerEmail } : {}),
      success_url: input.successUrl, cancel_url: input.cancelUrl,
    }, `checkout-${input.orderId}`);
  }

  retrieveCheckout(sessionId: string) { return this.call(CheckoutSession, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`); }
  retrieveCharge(chargeId: string) { return this.call(Charge, `/v1/charges/${encodeURIComponent(chargeId)}`); }
  expireCheckout(sessionId: string) { return this.call(CheckoutNotice, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {}); }
  createRefund(paymentIntentId: string, orderId: string, attempt = 1) {
    return this.call(Refund, '/v1/refunds', { payment_intent: paymentIntentId,
      reverse_transfer: true, refund_application_fee: true, reason: 'requested_by_customer',
      'metadata[orderId]': orderId, 'metadata[attempt]': attempt }, `refund-${orderId}-${attempt}`);
  }
  retrieveRefund(refundId: string) { return this.call(Refund, `/v1/refunds/${encodeURIComponent(refundId)}`); }
  listRefunds(paymentIntentId: string) {
    return this.call(RefundList, `/v1/refunds?payment_intent=${encodeURIComponent(paymentIntentId)}&limit=100`);
  }
  createAccount(email: string, country: string, userId: string) {
    return this.call(AccountCreated, '/v1/accounts', { type: 'express', country, email,
      'capabilities[transfers][requested]': true, 'metadata[quizfocusUserId]': userId }, `seller-${userId}`);
  }
  createAccountLink(accountId: string, returnUrl: string, refreshUrl: string) {
    return this.call(AccountLink, '/v1/account_links', { account: accountId, type: 'account_onboarding', return_url: returnUrl,
      refresh_url: refreshUrl });
  }
  retrieveAccount(accountId: string) { return this.call(Account, `/v1/accounts/${encodeURIComponent(accountId)}`); }
  listPayouts(accountId: string) { return this.call(PayoutList, '/v1/payouts?limit=20', undefined, undefined, accountId); }
}

export function verifyStripeWebhook(raw: unknown, header: string | undefined, secret = process.env.STRIPE_WEBHOOK_SECRET || '') {
  if (!secret.startsWith('whsec_') || !header || !Buffer.isBuffer(raw)) throw new Error('Invalid webhook signature');
  const parts = header.split(',').map(part => part.trim().split('='));
  const timestamp = Number(parts.find(([key]) => key === 't')?.[1]);
  const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value);
  if (!Number.isSafeInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300 || !signatures.length) {
    throw new Error('Invalid webhook timestamp');
  }
  const digest = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');
  if (!signatures.some(value => typeof value === 'string' && value.length === digest.length &&
      timingSafeEqual(Buffer.from(value), Buffer.from(digest)))) throw new Error('Invalid webhook signature');
  const value: unknown = JSON.parse(raw.toString('utf8'));
  return validateStripeEvent(value);
}
