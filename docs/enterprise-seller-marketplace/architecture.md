# Enterprise seller marketplace: audit and implementation design

Evidence date: 2026-11-24. The retained [requirements](requirements.md) are the acceptance scope. Existing Marketplace phase numbers describe an older project plan and do not prove this larger specification complete.

## Current architecture audit

| Area | Observed implementation | Gap against this specification |
| --- | --- | --- |
| Auth | `auth-service/src/models/User.model.js`, session/token-version checks in Marketplace, global user/admin roles | No verified-email field or verification workflow; no seller capability, recent-auth proof or risk challenge |
| Gateway | `api-gateway/src/server.ts` forwards `/api/v1/marketplace` to port 5013 with request limits | Limits are process-local; seller operation-specific durable throttles and deployment-wide limits needed |
| Seller | `SellerProfile.model.ts` has creator/organization, pending/verified/suspended state and Stripe reference | Individual users can create listings with no profile; organization verification is not complete seller registration; no application, agreement, store, appeals or independent seller account |
| Listings | Ownership, private resource references, bundles, review revisions, archive/restore, optimistic version tokens, protected terms reservation | Mandatory seller approval absent; duplicate/bulk actions, immutable purchased version references and complete version policies needed |
| Media/Parser | Private storage, checksums, ClamAV, ready-state ownership checks, redacted previews, signed delivery, licensed spreadsheet parsing | New seller policy must reuse this pipeline; audio/video product policy needs explicit support verification |
| Quiz/Attempt | Existing private quiz source and entitlement checks for listed content | Preserve ordinary creation and quiz business rules; add immutable version binding without bypassing these gates |
| Payments | `stripe.adapter.ts` is explicitly test-only; hosted Connect destination charge and fee; server price snapshots; signed verified webhooks; conditional transitions and reconciliation | No real provider-backed sandbox evidence; no regional production decision, general provider contract, multi-seller cart, taxes/coupons or partial refunds |
| Orders | `MarketplaceOrder.model.ts`: one listing/seller, integer minor-unit values, idempotency and active-order unique indexes | No parent cart/order items, complete price/tax/discount/rule snapshots or separate payment/refund records |
| Finance | Earnings/conversion/download reports; event-ID transaction records; provider payouts are read-only | Transaction records are not balanced accounting entries; no double-entry journal, transfer/payout state machines, rule versions, negative balances or settlement exports |
| Delivery | Entitlements, expiry/revocation, protected media/quiz/attempt reads, short-lived grants and audit | Bind each new entitlement to purchased listing version; preserve old purchases during migration and restrictions |
| Ratings | Listing and SellerProfile contain aggregate rating/count fields | Aggregates alone are not eligible-purchase product/seller review systems; no review records, responses, fraud controls or defensible ranking |
| Protection/Admin | Admin permission service, listing restriction cases, complaint handoffs, signed proof checks, review queue, notification outbox | Expand to seller applications, appeals, support tickets, seller health, finance-specific permissions and immutable audit export |
| Analytics | Marketplace visit/conversion/download/earnings reports and Analytics Studio integration | Full seller health/reputation, product/period net earnings and reconciled financial analytics incomplete |
| Frontend | Catalog, details, listing editor/status routes, library, admin moderation, theme manager and workspace sidebar | Dedicated Become a Seller, registration/status, Seller Center, stores, finance, reputation and support interfaces missing |
| Tests | Existing local Marketplace suite passed 112 tests during the sample work, including payment stubs and races | Those results are a baseline, not proof of the new requirements; test real providers and all new invariants explicitly |

The existing 100 sample listings are development fixtures, not verified seller registrations. Preserve their sources and IDs. Never silently approve their owner or infer approval from a global administrator flag or Stripe account.

## Proposed architecture and ownership

Extend Marketplace as a modular deployment. No new microservice is justified at this stage. Its modules are seller onboarding, stores, catalog/listings, moderation, cart/orders, provider adapters, ledger/settlement, licensing, reputation, protection/support and seller reports. Each module exposes application services; REST controllers and scheduled workers call the same services.

Auth remains the identity and verified-email owner. Admin remains the administrator membership/permission owner. Quiz owns quizzes/questions and versionable quiz content. Media/Parser own files, verification and delivery. Analytics receives safe events and serves analytical projections. Message/Social handle notifications and approved support handoffs, not accounting or seller approval. Gateway owns external routing and coarse admission control. Marketplace owns all seller and commerce records and cannot accept role/approval/payment fields from a browser.

MongoDB remains the database infrastructure. New multi-document financial operations require replica-set transactions; production readiness must reject a standalone deployment for those operations. Development currently uses loopback MongoDB and must verify replica-set capability before enabling a journal or multi-seller capture. Existing working single-item checkout remains test-only until a compatible migration is verified.

### Trust and capability decisions

- Application state and seller account state are independent from Auth role and payment-provider capability. Approved application plus ACTIVE seller account is required for creating marketplace listings; approval plus content approval for publication; approval plus provider/region/currency eligibility for paid sales. No admin exception for selling their own products.
- Existing buyers retain entitlements when a seller is restricted, suspended, closed or undiscoverable. Explicit content takedowns follow the existing licensed-access policy. Stop new checkout and publication without deleting orders or resources.
- All endpoints refresh session/account validity. Mutation requests retain origin/CSRF checks. User-scoped filters are mandatory before a resource lookup; do not fetch arbitrary seller records then trust request ownership fields.
- Application approval requires verified email, complete country-policy requirements, provider-sourced identity verification, explicit agreement version and a human decision. Payout activation is separate. Raw bank/card/identity documents are never registration form fields. Legal/contact data are private, encrypted with a versioned key reference; log only IDs/status/reason codes.
- Migration creates no implicit seller privileges. Preserve old read/history access; run a dry-run seller inventory and notify existing creators to apply. Enforce new write/sale gates only with the accompanying onboarding UI, migration checks and tests. Historical buyer access remains independent.

## Full seller workflow

1. Authenticated user opens Become a Seller. Read current application or explicitly create DRAFT; a read must not create seller privileges.
2. Wizard saves bounded partial fields with expected version. Configure field policy by country and individual/business type. Reserve a normalized unique store slug; do not expose legal/contact fields publicly.
3. Auth sends a short-lived single-use verification challenge to the account email through existing delivery infrastructure; bind proof to the exact email and expire on email change. Rate-limit attempts and sends. Never let Marketplace mark Auth email verified.
4. Provider-hosted identity/KYC and bank onboarding return references. Redirect success is not proof: retrieve/verify provider state or process a signed event. Unsupported provider/country combinations remain unavailable, with a concrete reason.
5. Submission validates server policy, risk/recent-auth checks, agreement version and missing requirements. Store immutable submission snapshot, policy version, evidence references and durable event. DRAFT -> SUBMITTED -> UNDER_REVIEW; incomplete or risk failures -> ACTION_REQUIRED with field/reason codes.
6. Authorized administrator reviews current immutable submission with optimistic concurrency; record reason, actor, permission and evidence revision. Approve -> APPROVED plus ACTIVE capability; request information -> ACTION_REQUIRED; reject -> REJECTED. No self-review. Applicant may withdraw, revise/resubmit or appeal a decision. Decisions and appeals are retained.
7. Approved Seller Center exposes store/listing/orders. Payout eligibility can remain pending/restricted even when free listings are permitted. Provider-created account alone grants nothing.
8. Proportional account enforcement uses ACTIVE/RESTRICTED/SUSPENDED/CLOSED. Document warnings, evidence, appeal deadline and reactivation requirements. A closed application/account is not a delete operation.

## Full commerce workflow

1. Server creates cart/order items from eligible published versions, rechecks seller capability and snapshots currency, price, tax, discount, fee/rule version, license and source versions. Reject mixed currency without an explicit FX product. Each seller allocation is deterministic in integer minor units; remainders use stable order-item ordering.
2. Free acquisition follows the existing claim path and never calls paid checkout. Single-item legacy endpoints remain compatible wrappers. Multi-seller checkout is offered only when the configured provider capability matrix permits the exact country/currency/flow.
3. Durable idempotency binds actor, operation, key and request fingerprint. Reusing a key with another body returns 409. Reserve immutable order terms and create provider intent with the same stable operation key. Provider timeout produces pending reconciliation, never a second uncorrelated payment.
4. Verified signed webhook enters a durable inbox (provider + environment + event ID unique). Fetch authoritative payment and match currency, total, order, platform and seller allocations. Out-of-order events may advance only valid transitions. A redirect cannot create payment or entitlement.
5. In one database transaction, record capture, balanced journal, item states, durable entitlement intent and outbox. Local entitlement creation should be transactional where owned locally; cross-service version/delivery messages use idempotent inbox/outbox. Delivery failure is visible and repairable without recapture.
6. Journal platform clearing, seller payable, commission, tax and relevant fee allocations separately by currency. Provider balances and bank payouts are external facts. Internal balances are accounting claims, not held bank deposits or invented escrow.
7. Settlement policy creates eligible transfer requests; hold/restriction/reserve rules come from approved provider contracts. Unique allocation + operation keys and transactional reservations prevent duplicate transfers. Verify provider completion before posting settled transfers. Bank payout status is a separate provider event/reconciliation record.
8. Refunds reserve remaining refundable item amounts under concurrency and use stable provider keys. Apply the policy's entitlement effect explicitly per item; partial bundle refunds require declared allocation policy. Reverse commissions/taxes/transfers where permitted; retain negative seller payables and unresolved recovery cases. Chargebacks and disputes cannot be overwritten by stale paid callbacks.
9. Daily provider transaction/balance reconciliation identifies unmatched captures, refunds, reversals, transfers and payouts. Export per-currency immutable statements, record discrepancy cases and alert; never manufacture a successful settlement.

## Versioned data model plan

All new collections carry `schemaVersion: 1`, timestamps, owner IDs and optimistic revision. Financial/legal events are append-only; correcting entries reference the original. Public serializers explicitly allow fields. Existing collections are extended additively.

| Entity | Authoritative owner and essential keys/invariants |
| --- | --- |
| SellerApplication | Marketplace: unique userId, explicit state, seller type/country, encrypted private payload, store reservation, policy/agreement versions, submission snapshots, missing requirements, decision/appeal history, version |
| SellerAccount | Marketplace: unique userId/applicationId; ACTIVE/RESTRICTED/SUSPENDED/CLOSED; approval/activation audit, capabilities and enforcement reasons; no payout-state substitution |
| SellerStore | Marketplace: unique sellerId/normalized slug; public name, theme-safe logo/banner asset references, description, category/featured listing IDs, public support policies; never legal payload |
| SellerVerification | Marketplace reference to provider evidence: unique provider/environment/account/reference; status, verifiedAt, requirements due; no identity document bytes |
| SellerPayoutAccountReference | Marketplace: provider/environment/account ID, country/capabilities, restricted reason codes and observedAt; no bank/card numbers |
| Listing / ListingVersion | Extend existing listing and revision: seller account ref, immutable content/license/metadata version and review state, purchased version hash; historical IDs preserved |
| ProductAsset | Reference existing Media ready asset or Quiz version, owner, SHA/version/policy; no copied files/questions in listing |
| Order / OrderItem | Parent buyer/currency totals and child seller/listing/version/quantity/license/amount/discount/tax/fee snapshots; unique order+line; legacy one-item order mapping retained |
| Payment | Unique provider/environment/payment ID and actor-operation idempotency key; observed capture/refund totals and strict state |
| Refund | Unique order-item/request key, reserved amount, provider reference, policy/entitlement effect, reconciliation state; never refundable total over capture |
| Transfer / Payout | Distinct provider operations; allocation reference, exact currency/amount, provider IDs, reservation, status and reconciliation; uniqueness prevents double disbursement |
| LedgerEntry | Append-only journal ID + line number unique; debit/credit account and currency, safe integer amount, source operation ID; balanced per journal/currency in transaction; reversal references |
| Entitlement | Extend existing: buyer/order item/listing version, license snapshot and policy effect; old source references remain readable |
| ProductReview | Unique buyer+orderItem+listing; eligibility proof, bounded score dimensions/text, edit versions, moderation/reply references; seller cannot edit buyer review |
| SellerReview | Separate unique buyer+eligible purchase+seller; service dimensions, controlled edits and policy; exclude self/void/fake purchases |
| SellerMetrics | Rebuildable currency/period/version projection; fraud-adjusted public reputation separated from private risk health; sample-size-aware Bayesian/Wilson ranking documented |
| Dispute | Provider/payment/order item, reason, deadlines, bounded evidence refs, decisions, immutable provider events and reconciliation |
| SupportTicket | Buyer/seller/listing/order refs, explicit participant ACL, assignment, status/deadline, attachment refs through Media, audit and moderation |
| ModerationCase | Reuse Admin case ownership and signed handoffs; expand seller/application/appeal targets, proof IDs and reason policies |
| SellerNotification | Reuse Social notification schema/outbox; dedupe event+recipient; never send private KYC data |
| AuditEvent | Actor + permission/session provenance, subject/version, action/reason, previous/new state and trace; append-only application access and restricted export/retention |

PII encryption must fail closed without configured keys. Do not encrypt public store fields or use one globally searchable plaintext legal name index. Provider secrets stay in deployment secret storage. Retention/deletion policies redact permitted PII while preserving required financial/legal evidence; duration is a policy decision, not a hardcoded universal legal period.

## REST and event contracts

Preserve `/api/v1/marketplace` endpoints and add versioned Zod contracts under `contracts/v1`. Expected version is required on new mutable resources. Pagination is bounded and cursor-based for large streams. Changes return safe structured errors; no raw provider details.

| API family | Intended operations and permission |
| --- | --- |
| `/seller/application` | GET owner, PUT resumable draft, POST `/submit`, `/withdraw`, `/restart`, `/appeal`; applicant scope; no client decision/status fields |
| `/seller/registration-policy` | GET configured countries/fields, policy and agreement versions, supported provider capabilities; no secrets |
| `/seller/verification` | POST hosted session and GET safe status; eligible applicant + current session; callbacks provider-authenticated |
| `/seller/store` / `/stores/:slug` | Owner edits versus strictly public approved store GET; slug collision 409; featured listings must belong to store |
| `/seller/center` | Owner aggregate overview and required actions; financial totals separate by currency/status |
| `/seller/orders`, `/seller/statements`, `/seller/health`, `/seller/support` | Owning seller bounded reads/actions; recovery/history access survives suspension, selling capabilities do not |
| Existing `/listings`, `/review`, `/catalog`, `/entitlements` | Reuse with seller approval gates, immutable version references and backward compatible response additions |
| `/cart`, `/orders`, `/checkout` | Buyer-owned; server snapshots/capabilities; existing single-item clients preserved |
| `/reviews/products`, `/reviews/sellers` | Eligible buyer creates/edits; owning seller replies; public approved review reads; moderation permission separate |
| `/admin/seller-applications`, `/admin/sellers/:id/...` | Delegated seller review/enforcement with no self-review and reason/version requirements |
| `/admin/commissions`, `/admin/settlement`, `/admin/reconciliation` | Explicit finance permissions; content moderator privileges do not authorize finance |

Events carry `version`, `eventId`, aggregate ID/version, owner/recipient ID, occurredAt, traceId and safe payload. Names: `seller.application.submitted.v1`, `seller.application.decided.v1`, `seller.account.changed.v1`, `store.updated.v1`, `listing.version.published.v1`, `order.paid.v1`, `entitlement.grant.requested.v1`, `payment.refunded.v1`, `transfer.changed.v1`, `payout.changed.v1`, `review.moderated.v1`, `support.ticket.changed.v1`. Unique inbox provider+environment+event IDs, transactional embedded outbox and bounded retry/lease/dead-letter monitoring reuse existing Marketplace delivery services. No exactly-once network delivery claim: consumers are idempotent and state transitions are conditional.

## Provider and compliance decisions

Retain working Stripe **test-only** destination-charge behavior while adding a provider interface. The user confirmed India as the platform's operating country and asked for connection endpoints now, with providers connected later. Seller countries, merchant-of-record model, provider approval, currencies, tax invoicing/withholding ownership, terms and settlement policies still require explicit deployment configuration and professional review. No live provider has been selected or activated.

Verified official sources on 2026-11-24:

- [Stripe India](https://stripe.com/in) presents an invitation request. Account creation or currency support is not proof QuizFocus is approved for Connect marketplace payouts.
- [Stripe Connect cross-border payouts](https://docs.stripe.com/connect/connect-cross-border-payouts) documents region and funds-flow restrictions. Do not infer global cross-border eligibility.
- [Razorpay Route FAQs](https://razorpay.com/docs/payments/route/faqs) document INR-only Route currency support and account eligibility/compliance requirements. [Linked Accounts](https://razorpay.com/docs/payments/route/linked-account) describe provider KYC/bank verification. This is a candidate for verified INR flows, not an approved replacement or a multi-currency fallback.
- [GST Council circular 194/06/2023](https://www.gstcouncil.gov.in/en/node/4915) concerns Section 52 obligations with multiple ecommerce operators. Determine the actual operator/supplier model and applicable current GST/TCS/TDS/invoice obligations; do not hardcode a historical FAQ rate or imply universal seller tax IDs.

Production payment activation stays disabled pending provider-backed sandbox evidence, regional eligibility and legal/accounting review. Missing credentials block provider verification, not local onboarding, authorization, UI or accounting implementation. No new bank account, provider agreement or live transaction is authorized by this code work.

## Dependency order and rollout

Use the [phase checklist](progress.md). Phase 1 artifacts precede access-rule code changes. Phase 2 ships onboarding, Auth verification, administrative review, tests and migration inventory together. Phase 3 creates safe store/Seller Center routes. Phase 4 switches mandatory seller gates with compatibility/migration tests. Phases 5–6 require replica-set journal support, approved capability configuration and provider test credentials for external verification. Phases 7–9 layer reviews, support, health and operations on stable purchase/identity records. Phase 10 verifies all invariants, load, accessibility, monitoring and a staged rollout with backward-compatible rollback.

Rollbacks may disable new sales, never erase posted journals, purchased versions, applications or audit. Store schema versions and retain old readers during deployment. No automatic seller approval or conversion of old test transaction records into supposedly reconciled real financial journals.
