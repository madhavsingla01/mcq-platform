# Sharing and Marketplace fixes — 23 November 2026

Scope: desktop sharing and Marketplace functionality. Mobile work is excluded at the user's request. Existing routes, pricing, ownership, licensing and moderation rules are preserved.

| Confirmed problem | Correction and regression coverage |
| --- | --- |
| Account or resource changes could retain an earlier share draft or allow an old send to close the newer dialog. | Sharing state is keyed by account/resource; contact/send/forward work is cancelled and stale results are ignored. Delayed native close events cannot dismiss a reopened dialog. |
| Malformed contact responses crashed rendering; a failed clipboard fallback could claim success. | Recipient IDs/fields are validated and deduplicated. Invalid responses offer retry. Copy failure selects the actual link within the dialog and reports the failure truthfully. |
| Partial sends could duplicate messages on retry. | Only failed recipients remain selected, with their original client message IDs. Existing quiz, comment, profile, listing and forwarded-message paths are retained. |
| Optional preview outages hid a valid license. | Temporary preview failure preserves verified access and offers retry; authentication, permission or missing-resource failures still clear access. Preview/recommendation loading no longer blocks available content. |
| Listing service outages were mislabeled as missing listings. | Only HTTP 404 is presented as not found. Other failures retain an explicit error and retry control. |
| An account switch could retain old protected documents, licenses, purchase history, receipts or a creator draft. | Details, Library and creator management remount at the account boundary. Reads/document/receipt work is cancelled; stale responses and follow-up review submissions are ignored. A later receipt selection supersedes earlier requests. |
| A stale won-dispute callback could reactivate a refunded or chargeback license. | Dispute side effects require a successful order transition. Refund revocation also fences disputed licenses. Restoration preserves independent revocation, expiration and later purchases. |
| Interrupted license storage after verified payment could leave a completed order without access until another callback. | Verified completion atomically marks pending fulfillment on the existing order. Indexed, bounded reconciliation retries those records through the existing provider verification and grant logic. The marker clears after grant/state cleanup succeeds; unmarked historical orders are never inferred as grants. Sale count and payment audit occur on the winning completion before license storage. |

Current checks:

- 64 sharing/Marketplace UI tests passed, including ten dedicated sharing regressions and account-switch/receipt tests.
- 110 Marketplace backend tests passed, including six real-Mongo payment race and interrupted-fulfillment regressions. The race regressions first reproduced incorrect active access before the fix.
- Desktop TypeScript checking and production build passed. Existing bundle-size warnings remain.
- Fresh-profile desktop browser checks passed for listing sharing, native dialog focus/dismissal, Dashboard/Shop navigation and fixed private inbox links. Browser APIs use fixtures; service authorization is tested separately.
- The real-service social/Marketplace integration rerun passed with zero skips: Gateway, current Auth sessions, Messages, creator Shop, signed purchase/sale notifications, takedown/reinstatement, refund and license revocation. Evidence: `.runtime/sharing-marketplace-integration.log`.
- Final combined acceptance passed all four real-service journeys, including scanner-backed creation/buyer access, scoped moderation, complaints/appeals and social integration, with zero skips. Evidence: `.runtime/marketplace-final-acceptance.log`.
- Final shared-contract tests (36) and architecture/client/Gateway/launcher regressions (30) passed with zero skips; generated API documentation matches the runtime contracts. Evidence: `.runtime/marketplace-final-contract-tests.log` and `.runtime/marketplace-final-regressions.log`.

Reproduce with `npm run test:marketplace:ui`, `npm --prefix services/marketplace-service test`, `npm --prefix apps/desktop-web run typecheck`, `npm run desktop:build`, and `npm run test:integration:marketplace:social` with MONGOD_BINARY configured. The integration harness uses disposable databases and a local Stripe protocol fixture; it performs no real charges and does not prove live settlement. Production payment credentials and container execution remain deployment verification items.

Fulfillment recovery is intentionally restricted to explicitly marked verified completions. Legacy completed orders with missing licenses require existing buyer/admin reconciliation. Financial counters/audits remain separate writes under the existing architecture; this change does not claim transactions across those documents.
