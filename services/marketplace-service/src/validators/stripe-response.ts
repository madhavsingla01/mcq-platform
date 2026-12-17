import { z } from 'zod';

const minor = z.int().nonnegative();
const currency = z.string().regex(/^[a-z]{3}$/i);
const metadata = z.record(z.string(), z.string()).nullish();
const reference = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9_]+$`));
const hostedUrl = (host: string) => z.url().refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && url.hostname === host && !url.port && !url.username && !url.password;
});

// Validate consumed fields, allowing Stripe to add unrelated fields independently.
export const CheckoutCreated = z.object({ id: reference('cs_test'), url: hostedUrl('checkout.stripe.com') });
export const CheckoutSession = z.object({
  id: reference('cs_test'), livemode: z.boolean(), currency: currency.nullable(),
  amount_subtotal: minor.nullable(), amount_total: minor.nullable(),
  total_details: z.object({ amount_tax: minor }).nullish(),
  client_reference_id: z.string().nullable(), metadata,
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  payment_intent: reference('pi').nullable(), status: z.enum(['open', 'complete', 'expired']).optional(),
});
export type CheckoutSession = z.infer<typeof CheckoutSession>;
export const Refund = z.object({ id: reference('re'), amount: minor, currency,
  payment_intent: reference('pi').nullable(), metadata,
  status: z.enum(['pending', 'requires_action', 'succeeded', 'failed', 'canceled']).nullable(),
});
export const RefundList = z.object({ data: z.array(Refund), has_more: z.boolean().optional() });
export const Charge = z.object({ id: reference('ch'), payment_intent: reference('pi') });
export const AccountCreated = z.object({ id: reference('acct') });
export const Account = AccountCreated.extend({ charges_enabled: z.boolean(), payouts_enabled: z.boolean() });
export const AccountLink = z.object({ url: hostedUrl('connect.stripe.com') });
export const PayoutList = z.object({ data: z.array(z.object({ id: reference('po'), amount: minor, currency,
  status: z.enum(['paid', 'pending', 'in_transit', 'canceled', 'failed']),
  arrival_date: z.int().nonnegative().max(8_640_000_000_000),
})) });

export const CheckoutNotice = z.object({ id: reference('cs_test') });
export const ChargeRefundNotice = z.object({ payment_intent: reference('pi').nullish(), amount_refunded: minor });
export const RefundNotice = z.object({ id: reference('re'), payment_intent: reference('pi').nullish() });
export const DisputeNotice = z.object({ charge: reference('ch') });
export const ClosedDisputeNotice = DisputeNotice.extend({ status: z.enum(['won', 'lost', 'warning_closed']) });
export const StripeEvent = z.object({ id: reference('evt'), type: z.string().min(1).max(200), livemode: z.boolean(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});
export type StripeEvent = z.infer<typeof StripeEvent>;

/** A valid signature does not make nested fields safe MongoDB selectors. */
export function validateStripeEvent(value: unknown): StripeEvent {
  const event = StripeEvent.parse(value);
  switch (event.type) {
    case 'checkout.session.completed': case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.expired': case 'checkout.session.async_payment_failed':
      CheckoutNotice.parse(event.data.object); break;
    case 'charge.refunded': ChargeRefundNotice.parse(event.data.object); break;
    case 'refund.updated': case 'refund.failed': RefundNotice.parse(event.data.object); break;
    case 'charge.dispute.created': DisputeNotice.parse(event.data.object); break;
    case 'charge.dispute.closed': ClosedDisputeNotice.parse(event.data.object); break;
    case 'account.updated': Account.parse(event.data.object); break;
  }
  return event;
}
