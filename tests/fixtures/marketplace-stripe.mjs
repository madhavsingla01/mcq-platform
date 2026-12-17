// Local Stripe HTTP protocol fixture. This never contacts Stripe or proves real settlement.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';

export async function startMarketplaceStripeFixture() {
  const secret = 'sk_test_' + randomBytes(24).toString('hex');
  const sessions = new Map(), refunds = new Map(), idempotency = new Map();
  const server = createServer(async (req, res) => {
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers.authorization !== 'Bearer ' + secret) return send(401, { error: 'fixture authentication required' });
    try {
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 16384) return send(413, {}); chunks.push(chunk); }
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/__fixture/settle') {
        const session = sessions.get(form.get('sessionId'));
        if (!session) return send(404, {});
        session.payment_status = 'paid'; return send(200, { success: true });
      }
      if (req.method === 'GET' && url.pathname === '/v1/accounts/acct_fixturecreator') {
        return send(200, { id: 'acct_fixturecreator', charges_enabled: true, payouts_enabled: true });
      }
      if (req.method === 'POST' && url.pathname === '/v1/checkout/sessions') {
        const key = req.headers['idempotency-key'];
        if (idempotency.has(key)) return send(200, idempotency.get(key));
        const id = 'cs_test_' + randomUUID().replaceAll('-', '');
        const amount = Number(form.get('line_items[0][price_data][unit_amount]'));
        sessions.set(id, { id, livemode: false, currency: form.get('line_items[0][price_data][currency]'),
          amount_subtotal: amount, amount_total: amount, total_details: { amount_tax: 0 },
          client_reference_id: form.get('client_reference_id'), metadata: { orderId: form.get('client_reference_id') },
          payment_status: 'unpaid', payment_intent: 'pi_' + randomUUID().replaceAll('-', '') });
        const response = { id, url: 'https://checkout.stripe.com/test/fixture' };
        idempotency.set(key, response); return send(200, response);
      }
      if (req.method === 'GET' && url.pathname.startsWith('/v1/checkout/sessions/')) {
        const session = sessions.get(url.pathname.split('/').at(-1));
        return send(session ? 200 : 404, session || {});
      }
      if (req.method === 'POST' && url.pathname === '/v1/refunds') {
        const key = req.headers['idempotency-key'];
        if (idempotency.has(key)) return send(200, idempotency.get(key));
        const session = [...sessions.values()].find(row => row.payment_intent === form.get('payment_intent'));
        if (!session || session.payment_status !== 'paid') return send(400, {});
        const refund = { id: 're_' + randomUUID().replaceAll('-', ''), status: 'succeeded',
          payment_intent: session.payment_intent, amount: session.amount_total, currency: session.currency,
          metadata: { orderId: form.get('metadata[orderId]'), attempt: form.get('metadata[attempt]') } };
        refunds.set(refund.id, refund); idempotency.set(key, refund); return send(200, refund);
      }
      if (req.method === 'GET' && url.pathname === '/v1/refunds') return send(200, {
        data: [...refunds.values()].filter(row => row.payment_intent === url.searchParams.get('payment_intent')),
      });
      if (req.method === 'GET' && url.pathname.startsWith('/v1/refunds/')) {
        const refund = refunds.get(url.pathname.split('/').at(-1)); return send(refund ? 200 : 404, refund || {});
      }
      return send(404, { error: 'unexpected fixture operation' });
    } catch { return send(500, { error: 'fixture request failed' }); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { environment: {
    STRIPE_SECRET_KEY: secret, STRIPE_WEBHOOK_SECRET: 'whsec_' + randomBytes(24).toString('hex'),
    STRIPE_TEST_API_BASE: `http://127.0.0.1:${server.address().port}`, STRIPE_CONNECT_COUNTRY: 'US',
  }, close: () => new Promise(resolve => { server.close(resolve); server.closeIdleConnections(); }) };
}
