# Enterprise marketplace implementation checklist

This checklist tracks the full [requirements](requirements.md). A planned contract or local provider stub is not a completed feature. Keep unverified external gates explicit.

| Phase | Status | Evidence / next gate |
| --- | --- | --- |
| 1 Audit and architecture | Delivered | Source audit, proposed service ownership, full seller/payment workflows, all named data models, API/event design and security/compliance decisions in architecture.md; twelve target diagrams in diagrams.md. Existing features and remaining implementation are distinguished. |
| 2 Seller registration | In progress | Encrypted resumable drafts, email proof, country rules, immutable submissions, independent review, application appeals, account restriction/reactivation, durable inbox notifications and applicant/admin screens implemented. Provider-hosted evidence ingestion, enforcement appeals, audit views, deployment configuration and complete browser coverage remain. |
| 3 Seller Center | Implemented, visual verification pending | Dedicated workspace, versioned store editor, public storefront, owner-scoped overview and capability-aware actions. Test activity is separated by currency; net/payout/review balances remain unavailable until their backing modules exist. |
| 4 Listing management | In progress | Receipt-bound approved-active gates cover creation, edit, submission, moderation publication, discovery, new claims/orders/checkout and public marketing images. Private duplication, confirmed per-item bulk archive, immutable purchase terms, private Quiz capture and durable Media original-file capture/recovery implemented; existing bundles/history retained. Approved edition attachment, derived media/retention operations, pinned delivery, buyer upgrade/takedown policy, public browsing UI and in-flight checkout enforcement remain. |
| 5 Orders/payments | Pending extension | Existing test checkout retained; provider interface, cart/items, immutable snapshots, versioned commissions, double-entry journal, partial refunds and capture/delivery recovery |
| 6 Payout operations | Pending | Hosted onboarding reuse, separate transfer/bank payout records, duplicate prevention, negative balances and provider reconciliation/exports |
| 7 Ratings/reputation | Pending | Separate verified-purchase product/seller reviews, response/moderation/appeal, anti-farming and sample-aware ranking |
| 8 Buyer protection | Pending extension | Existing content complaints/refunds/disputes retained; support tickets/evidence/deadlines, item entitlement policy and escalations |
| 9 Admin/analytics | Pending extension | Seller queue, finance permission split, account health thresholds/appeals, risk signals and reconciled reports |
| 10 Production readiness | Pending | All nineteen scenarios, security/load/failure/concurrency tests, provider sandbox, migration/monitoring, responsive/accessibility checks and release gates |

## Required diagrams

Architecture, registration/approval, verification/payout onboarding, listing moderation, payment confirmation, multi-seller allocation, settlement reconciliation, ratings, disputes, suspension/appeals, entities, API/event sequence: see diagrams.md. Each is a target design; existing/proposed edges are labelled.

## Critical scenarios to prove

- [x] Ordinary user cannot bypass registration; verified payment account grants no seller capability (isolated HTTP tests).
- [x] Unapproved, restricted, suspended or closed seller cannot initiate new listing/publication/sale operations; old buyer access survives (isolated HTTP tests). Previously open provider sessions still need explicit enforcement/reconciliation policy.
- [ ] Cross-seller reads/writes/payouts/reviews/support are denied independently of UI.
- [ ] Duplicate payment callbacks and simultaneous purchases/refunds remain idempotent.
- [ ] Delayed webhook and paid-but-entitlement-failed recovery create exactly one license effect.
- [ ] Provider downtime and disabled payout account cannot manufacture successful money movement.
- [ ] Refund after transfer, partial bundle/multi-seller refund and negative balance reconciliation preserve balanced books.
- [ ] Duplicate payout requests cannot reserve or pay the same allocation twice.
- [ ] Self-reviews, ineligible/refunded/fraudulent purchases and coordinated rating attempts are controlled.
- [ ] Removed product and seller ban preserve purchase history, required delivery/refund policy and audit.
- [ ] Admin permission misuse/self-approval, stale review and replay are rejected.
- [ ] Large seller/catalog/buyer loads meet measured latency/error/concurrency limits.

## External decisions/evidence still required

### Login and seller-page error follow-up — 2026-11-30

- [x] Website-proxied session bootstrap responds 200 and malformed login reaches Auth validation with 400; earlier login 502 responses were not reproduced. No account credentials were guessed or changed.
- [x] Seller Center/store mounting now waits for current approval capabilities; applicants and failed permission checks do not request approval-only data. Restricted approved sellers retain existing read access, with mutations still blocked server-side.
- [x] Added private authenticated registration availability contract/endpoint. Missing/malformed regional policy reports unavailable without failing draft reads or triggering submission-check requests; strict policy/submission gates remain unchanged.
- [x] Shared contracts and Marketplace compile, desktop strict type checking/lint and production build pass. Five seller-page checks, two registration-page checks and the registration API integration check pass with no skips. Production build retains existing chunk-size/dependency annotation warnings.
- [x] Marketplace development process recovered after shared-contract rebuild; Gateway readiness returned 200. No database migration, seller approval or provider activation performed.
- [x] Four additional API integration checks pass without skips: Seller Center/store ownership and restrictions, provider shells/forged callbacks, mandatory sale gates and concurrent submission evidence.
- [ ] Configure reviewed regional policy/agreement and provider integrations through the existing deployment process; these remain external setup gates rather than invented approval evidence.

The user confirmed India as the platform's operating country. Merchant-of-record/tax responsibilities, provider approval/credentials, reviewed India policy and seller agreement text, real sandbox KYC/checkout/refund/dispute/payout evidence, and finance/legal/operations sign-off remain. Do not activate live payments to work around these gates.

The user subsequently requested provider endpoints now and will connect providers later. Connection/status APIs and guarded hosted-session/raw-callback shells are prepared; they explicitly report unavailable and refuse evidence writes until an authenticated provider adapter and durable session/inbox workflow are connected. No live provider configuration was introduced.

## Phase 2 implementation evidence

- New shared Zod contracts: `contracts/v1/seller.ts` and `email-verification.ts`; strict state, version, agreement and delegation validation.
- Marketplace owns encrypted application/submission/feedback records and independent seller-account/provider-reference models. No normal account or Stripe reference is automatically upgraded.
- Applicant routes: GET/PUT application; GET requirements; POST submit, withdraw, restart and appeal; GET own seller account. Session, ownership, origin and CSRF guards are reused. Saves use a durable 20/minute account window and optimistic concurrency.
- Admin routes: bounded application queue, audited private detail reads, reasoned decisions. Current `manage_users` authority is refreshed through existing Admin infrastructure; self-approval is rejected. Application approval is durable before account activation, and matching retries can recover missing activation without modifying an existing suspended account.
- Rejected application appeals atomically reopen independent review without altering the submitted snapshot. The rejecting administrator cannot decide that appeal; concurrent submissions/decisions produce one winning revision. Appeal explanations and account enforcement reasons remain encrypted.
- Account state controls require current permission, an independent actor, current account revision and a reason. Reactivation rechecks the matching approval receipt, current email/policy/agreement/provider evidence and active owner. CLOSED cannot be reactivated through this workflow. Account changes do not mutate historical orders or entitlements. The subsequent Seller Center increment installs the mandatory new listing/sale gate described below.
- State changes commit an embedded notification receipt in the same document. The existing Marketplace outbox and Social inbox deliver signed, owner-bound operational events with retries, audit and event-ID deduplication. Inbox payloads exclude legal/contact details, reasons, identity evidence and reviewer identities. Storage outages and lost acknowledgments are tested.
- Auth owns verification challenges and evidence in private collections, outside shared user documents. Challenges have ten-minute validity, five attempts, resend cooldown and daily limits; current email version invalidates old proof. Internal proof delegation has an independent key, exact target/path/method/scope and a maximum sixty-second lifetime; the Gateway does not expose the internal endpoint.
- Web routes: `/marketplace/seller/register` and `/admin/seller-applications`. The theme manager, shared sidebar, native form semantics, labelled fields, request cancellation and existing popup are reused. No legal terms are auto-accepted.
- Registration-stage verification: 124 Marketplace tests, 43 shared contract tests, 12 Gateway tests and five Social tests passed; desktop strict type check, Marketplace/Gateway compilation and desktop production build passed. Gateway coverage proves exact callback-byte, authentication, CSRF, request-ID and idempotency-header forwarding. Auth's six tests passed in the preceding stage; Auth was unchanged in this stage. Newer Seller Center results are in seller-center-operations.md. Existing desktop chunk-size warning remains.
- Real local browser check confirmed registration step navigation, disabled email delivery without a relay and the authenticated empty Admin seller queue after restoring Admin's local database connection. It did not send a real email, submit legal terms or approve a real account. Populated appeal/enforcement screens still need browser coverage.
- Deployment and exact implemented API details: [registration operations](registration-operations.md).

## Remaining within registration

- [ ] Configure or connect a real approved email delivery relay without exposing codes or addresses in logs.
- [ ] Connect provider-hosted identity/tax/bank evidence to the reference model with verified callbacks/retrieval and environment/country isolation.
- [x] Application rejection appeals, reasoned suspension/reactivation controls and recoverable in-app seller notifications.
- [ ] Add account-enforcement appeals, policy/audit history views and operational alerting for deferred/failed delivery.
- [ ] Provide reviewed India policy/agreement configuration; preserve unsupported country/provider combinations as unavailable.
- [ ] Verify registration and review through the real service stack and responsive/keyboard browser checks; validate recovery and concurrent reviewer scenarios.
- [x] Run a non-destructive legacy-seller inventory and wire mandatory seller capability checks during Phase 4. No legacy owner was automatically approved.

## Seller Center and listing access rollout

Implemented endpoints, routes, state rules, read-only inventory, regression results and remaining gates are recorded in [Seller Center operations](seller-center-operations.md). The existing local inventory contains 101 listings, 25 published records and two owners with no approved seller accounts. New public discovery is intentionally unavailable for those owners until legitimate approval; all stored listing states and purchase history remain intact.

Private Seller Center/report/form state is discarded on account changes, including pending upload callbacks. Store writes require the current revision; logo/banner references must be ready sanitized images owned by the seller, and featured products must be their published unrestricted listings. Public responses exclude legal, provider and approval-receipt details. Media consults Marketplace for live publication, privacy and seller authority rather than treating a published database record as sufficient permission.

Rendered visual review remains pending: automatic approval review stopped the isolated preview browser action because its usage limit was reached. No alternate browser method was used. Isolated component tests cover form saves, restricted controls, account changes, currency separation and accessible semantics; they do not replace rendered browser/responsive checks.

## Listing action increment

See [listing actions](listing-actions.md) for the new canonical duplicate endpoint, ownership/version validation, durable operation and audit recovery, bounded admission, private edit navigation and confirmed bulk archive through existing lifecycle APIs. These features do not claim to solve source-content immutability; locking resource IDs alone is insufficient when the underlying quiz can still change.

## Purchase-term version increment

[Recorded purchase terms](purchase-versions.md) add immutable checksum/ID-bound price, license and source-reference records for new acquisitions, paid/free grant bindings, private historical reads, a shared terms dialog and version-aware file permissions. Old grants remain unversioned, and partial/corrupt bindings fail closed. Current verification: 128 Marketplace, 85 interface, 48 shared contract and 43 Media tests passed, with strict desktop checking/build and targeted strict lint.

**Still incomplete:** connecting Quiz/Media source releases to approved Marketplace editions and pinned delivery. The purchase manifest explicitly remains `live_source_references`; it is not evidence that buyers receive frozen questions or bytes. Private Quiz capture is described below. Follow the required continuation in purchase-versions.md before marking Phase 4/source versioning complete. Payments/accounting and all other remaining phases retain their full scope.

## Quiz Core source-release increment

[Quiz source releases](quiz-source-releases.md) adds actual immutable ordered question/answer/settings records, owner-only manifest endpoints, canonical runtime/API contracts and a consistent transactional authoring boundary for replacements/deletion/bank copies. It fixes verified replacement-count and suspension-projection defects. Disposable replica/standalone tests verify concurrent replay, rollback, concurrent authoring, ownership, sessions, CSRF, limits, integrity and retention after source deletion. This is source capture infrastructure: Marketplace review/purchase attachment, derived Media releases and buyer/Attempt pinned delivery are still incomplete. The main standalone database is not converted or moved; capture refuses unsupported transactional storage.

Verified on 2026-11-25: ten isolated Quiz release checks, 83 existing Quiz Core tests, 49 shared-contract tests and five gateway checks passed; Quiz strict build, generated API drift checking and targeted TypeScript lint passed. The isolated runner starts and removes its own database processes and checks actual Quiz service health; no normal development services/database configuration were restarted or changed. The local Docker engine was unavailable, so the updated production packaging has not been container-build verified here. Previously deferred rendered UI checks remain deferred.

## Media source-release groundwork

[Resource source releases](resource-source-releases.md) began with a tested private byte-sealing primitive: exact checksums, owner-separated content addresses, exclusive concurrent creation, bounded copying, path/junction protection, original-removal survival and corrupt-release refusal. Eight isolated filesystem tests, Media strict compilation and targeted lint passed at that stage. The following increment connects durable records and owner APIs; buyer activation, derived media and retention operations remain required. This is not completion of Media source versioning or Phase 4.

## Media original-file release increment

The continuation in [resource source releases](resource-source-releases.md) adds immutable Media-owned original-file records, current-owner capture/history/status/storage APIs, canonical Zod/generated REST contracts, a shared upload/release format policy, durable owner admission and preservation allocation, fenced completion and background failure recovery. Prepared file copies never independently authorize access/publication. Retries and concurrent keys share one allocation; recovery can complete an already-sealed original after source deletion. Pending failures remain allocated until safe administrative reconciliation/cleanup is implemented.

Verified on 2026-11-25: all 64 combined Media/storage/release checks passed with no skips; all 51 shared contract tests and five gateway checks passed. Strict Media compilation, targeted TypeScript lint and generated API drift checks passed. The isolated runner supplies temporary loopback databases/ports and starts/checks the real Media service. Existing upload, lifecycle, spreadsheet, entitlement, download and marketing-image regressions passed. Recovery covers both failed writes and lost acknowledgments after an actual commit. Desktop strict type checking passed. No normal local services/database were restarted or migrated, no real files/purchases were changed and no provider was connected.

**Still required:** cancellation/orphan reclamation and reviewed retention operations, production shared-storage verification, derived clips/captions/question assets, exact listing moderation/purchase bindings, licensed Quiz/Attempt/Media delivery, takedown/upgrade rules and remaining enterprise phases. Private original-file capture is not completion of Phase 4 or immutable buyer delivery.
