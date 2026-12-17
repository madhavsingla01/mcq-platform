import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { StripeTestAdapter, verifyStripeWebhook } from '../src/services/stripe.adapter.js';
import { AccountProjection } from '../src/validators/account-projection.js';

function provider(value: unknown, status = 200) {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify(value), { status });
  return new StripeTestAdapter('sk_test_boundary_fixture', fetcher);
}

const session = {
  id: 'cs_test_fixture', livemode: false, currency: 'usd', amount_subtotal: 999,
  amount_total: 999, total_details: { amount_tax: 0 }, payment_status: 'paid',
  payment_intent: 'pi_fixture', client_reference_id: '0123456789abcdef01234567',
  metadata: { orderId: '0123456789abcdef01234567' },
};
const refund = { id: 're_fixture', status: 'succeeded', payment_intent: 'pi_fixture',
  amount: 999, currency: 'usd', metadata: { orderId: '0123456789abcdef01234567', attempt: '1' } };
const checkout = { orderId: '0123456789abcdef01234567', title: 'Fixture', amountMinor: 999,
  currency: 'USD', sellerAccountId: 'acct_fixture', commissionMinor: 150,
  successUrl: 'https://quizfocus.example/success', cancelUrl: 'https://quizfocus.example/cancel' };

function signed(value: unknown, timestamp = Math.floor(Date.now() / 1000)) {
  const raw = Buffer.from(JSON.stringify(value));
  const digest = createHmac('sha256', 'whsec_boundary_fixture').update(`${timestamp}.`).update(raw).digest('hex');
  return { raw, header: `t=${timestamp},v1=${digest}` };
}

test('validated checkout and refund reads retain their consumed provider fields', async () => {
  assert.deepEqual(await provider(session).retrieveCheckout(session.id), session);
  assert.deepEqual(await provider(refund).retrieveRefund(refund.id), refund);
  assert.deepEqual(await provider({ data: [refund], has_more: false }).listRefunds('pi_fixture'), { data: [refund], has_more: false });
});

test('checkout creation rejects unsafe redirect URLs and missing IDs', async () => {
  for (const value of [{ url: 'https://checkout.stripe.com/test' }, { id: 'cs_test_fixture', url: 'https://checkout.stripe.com.attacker.example/test' },
    { id: 'cs_test_fixture', url: 'https://attacker.example' }]) {
    await assert.rejects(provider(value).createCheckout(checkout));
  }
});

test('checkout retrieval rejects malformed money and non-string payment or order references', async () => {
  for (const value of [{ ...session, amount_total: '999' }, { ...session, amount_subtotal: 9.99 },
    { ...session, total_details: { amount_tax: -1 } }, { ...session, metadata: { orderId: { $ne: null } } },
    { ...session, payment_intent: { id: 'pi_fixture' } }]) {
    await assert.rejects(provider(value).retrieveCheckout(session.id));
  }
});

test('refund and list boundaries reject malformed records rather than counting untrusted amounts', async () => {
  await assert.rejects(provider({ ...refund, amount: '999' }).retrieveRefund(refund.id));
  await assert.rejects(provider({ data: [{ ...refund, status: true }] }).listRefunds('pi_fixture'));
  await assert.rejects(provider({ data: {} }).listRefunds('pi_fixture'));
});

test('account eligibility requires actual booleans and account links stay on the provider host', async () => {
  await assert.rejects(provider({ id: 'acct_fixture', charges_enabled: 'false', payouts_enabled: true }).retrieveAccount('acct_fixture'));
  await assert.rejects(provider({ url: 'https://attacker.example' }).createAccountLink('acct_fixture', 'https://quizfocus.example', 'https://quizfocus.example'));
  assert.equal((await provider({ id: 'acct_fixture', charges_enabled: false, payouts_enabled: false }).retrieveAccount('acct_fixture')).charges_enabled, false);
});

test('payout response requires bounded integer amounts and usable timestamps', async () => {
  for (const payout of [{ id: 'po_fixture', amount: '1', currency: 'usd', status: 'paid', arrival_date: 1 },
    { id: 'po_fixture', amount: 1, currency: 'usd', status: 'paid', arrival_date: Number.MAX_SAFE_INTEGER }]) {
    await assert.rejects(provider({ data: [payout] }).listPayouts('acct_fixture'));
  }
});

test('signature verification also validates the signed event envelope and consumed event fields', () => {
  for (const value of [null, [], { id: 'evt_fixture', type: 'account.updated', livemode: false, data: { object: { id: { $ne: null } } } },
    { id: 'evt_fixture', type: 'account.updated', livemode: false, data: { object: { id: 'acct_fixture', charges_enabled: 'true', payouts_enabled: true } } },
    { id: 'evt_fixture', type: 'charge.refunded', livemode: false, data: { object: { payment_intent: { $ne: null }, amount_refunded: 999 } } },
    { id: 'evt_fixture', type: 'charge.dispute.closed', livemode: false, data: { object: { charge: 'ch_fixture', status: 'needs_response' } } }]) {
    const { raw, header } = signed(value);
    assert.throws(() => verifyStripeWebhook(raw, header, 'whsec_boundary_fixture'));
  }
});

test('valid signed events keep test/live identity and unknown event types are harmless forward-compatible envelopes', () => {
  const value = { id: 'evt_fixture', type: 'charge.dispute.closed', livemode: false, data: { object: { charge: 'ch_fixture', status: 'won' } } };
  const { raw, header } = signed(value);
  assert.deepEqual(verifyStripeWebhook(raw, header, 'whsec_boundary_fixture'), value);
  const future = { id: 'evt_future', type: 'future.event', livemode: false, data: { object: { extra: true } } };
  const unknown = signed(future);
  assert.deepEqual(verifyStripeWebhook(unknown.raw, unknown.header, 'whsec_boundary_fixture'), future);
});

test('expired or invalid webhook signatures never reach event parsing', () => {
  const { raw, header } = signed({ id: 'evt_fixture' }, Math.floor(Date.now() / 1000) - 1000);
  assert.throws(() => verifyStripeWebhook(raw, header, 'whsec_boundary_fixture'), /timestamp/);
  assert.throws(() => verifyStripeWebhook(raw, 't=1,v1=invalid', 'whsec_boundary_fixture'));
});

test('provider errors never echo arbitrary upstream error content', async () => {
  await assert.rejects(provider({ error: { code: 'Bearer secret\nprivate-provider-content' } }, 503).retrieveCheckout('cs_test_fixture'),
    error => error instanceof Error && !error.message.includes('secret') && error.message.includes('provider_error'));
});

test('Auth projections retain legacy defaults while rejecting malformed authority and session fields', () => {
  assert.equal(AccountProjection.safeParse({}).success, true);
  assert.equal(AccountProjection.safeParse({ tokenVersion: null, sessions: null, role: null }).success, true);
  assert.equal(AccountProjection.safeParse({ tokenVersion: 0, role: 'admin', sessions: [
    { sessionId: 'fixture', expiresAt: new Date() }, { sessionId: 'older-fixture', expiresAt: new Date().toISOString() },
  ] }).success, true);
  for (const value of [null, { role: { admin: true } }, { tokenVersion: -1 }, { sessions: {} },
    { isSuspended: 'false' }, { sessions: [{ sessionId: 'fixture' }] }]) {
    assert.equal(AccountProjection.safeParse(value).success, false);
  }
});
