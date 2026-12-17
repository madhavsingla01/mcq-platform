import type { IncomingHttpHeaders } from 'node:http';
import type { SellerFields } from '@quizfocus/contracts/v1/seller.js';

/** Implement only in a trusted server adapter using the provider's supported API/SDK. */
export interface SellerVerificationProvider {
  readonly id: 'stripe' | 'razorpay';
  readonly environment: 'test' | 'live';
  readonly allowedHostedOrigins: readonly string[];
  readonly kinds: readonly ('identity' | 'tax' | 'bank')[];
  readonly countries: readonly string[];
  startHostedSession(input: {
    userId: string; applicationId: string; applicationVersion: number; sessionId: string;
    kind: 'identity' | 'tax' | 'bank'; country: string; sellerType: NonNullable<SellerFields['sellerType']>;
    returnUrl: string; refreshUrl: string; idempotencyKey: string;
  }, signal: AbortSignal): Promise<unknown>;
  /** Verify exact raw bytes, provider signature/timestamp and event identity, then retrieve authoritative current evidence.
   * This function alone must never approve a QuizFocus application or grant payouts.
   */
  verifyAndResolveWebhook(input: { rawBody: Buffer; headers: IncomingHttpHeaders }, signal: AbortSignal): Promise<unknown>;
}
