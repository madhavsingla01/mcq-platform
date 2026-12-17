# QuizFocus — Enterprise Seller Marketplace System

Design and implement an Amazon-style multi-vendor seller ecosystem integrated with the existing QuizFocus marketplace.

**Objective:** Only registered, verified, and approved sellers may list resources for sale. Support seller onboarding, store management, product moderation, orders, payments, commissions, payouts, ratings, reviews, disputes, refunds, reporting, and administration.

Focus on digital educational products: quizzes, question banks, PDFs, spreadsheets, downloadable resources, and bundles.

## 1. Inspect the existing system

Before implementation:

- Audit existing Auth, Marketplace, Quiz, Media, Payment, Admin, and Analytics modules.
- Identify current microservices, database models, API Gateway routes, frontend pages, and Stripe integration.
- Reuse functioning infrastructure and preserve existing endpoints.
- Determine which features already exist, are incomplete, or require new services.
- Document proposed service boundaries and dependencies.
- Do not duplicate payments, accounts, authorization, uploads, or product management.

Prefer extending the existing Marketplace service. Create additional services only when independent scaling, security boundaries, or operational ownership justify them.

## 2. Seller registration and approval

A normal QuizFocus account must not automatically become a seller.

Implement this workflow:

```text
Normal user
    ↓
Become a Seller
    ↓
Seller registration
    ├── Seller type: Individual / Business
    ├── Legal name and business details
    ├── Store name and unique URL
    ├── Contact information
    ├── Country / region
    ├── Tax information, where required
    ├── Identity verification
    ├── Bank / payout onboarding
    └── Seller agreement acceptance
    ↓
Submitted
    ↓
Automated checks + Admin review
    ├── Approved
    ├── More information required
    └── Rejected
    ↓
Approved seller
    ↓
Seller Center activated
```

Requirements:

- One QuizFocus account may have buyer and seller capabilities.
- Enforce seller permissions server-side.
- Seller applications are resumable drafts.
- Track application status, missing information, decisions, and reasons.
- Support resubmission, appeals, suspension, and reactivation.
- Verify email and apply risk-based authentication checks.
- Support provider-managed KYC, document verification, and bank verification.
- Avoid unnecessary storage of sensitive identity documents.
- Seller approval and payout activation are distinct state transitions.
- Support business and individual sellers subject to country-specific requirements.
- Make country-specific registration fields configurable.

Use explicit application states: DRAFT, SUBMITTED, UNDER_REVIEW, ACTION_REQUIRED, APPROVED, REJECTED, WITHDRAWN.

Seller account states: ACTIVE, RESTRICTED, SUSPENDED, CLOSED.

Do not automatically grant seller privileges merely because a payment-provider account was created.

## 3. Seller Center

Build a dedicated seller workspace containing:

**Overview**
- Total sales, revenue, net earnings, pending payouts.
- Orders, refunds, conversion, customer ratings.
- Listing statuses and account health.
- Notifications and required actions.

**Store management**
- Public store name, unique slug, logo, banner, description.
- Seller profile, verified status, public policies.
- Store categories, featured products, contact/support options.

**Product management**
- Create, edit, duplicate, archive, submit, and manage listings.
- Free and paid products.
- Single items and multi-product bundles.
- Media previews, descriptions, categories, tags, licenses, versions, and pricing.
- Draft, review, published, rejected, restricted, and archived states.
- Bulk operations where appropriate.

**Orders and finance**
- Order history, line items, payment status.
- Refunds, payouts, transactions, invoices, fees.
- Downloadable statements and reconciliation reports.

**Customer experience**
- Ratings, product reviews, seller reviews.
- Buyer support tickets and controlled communications.
- Reports, complaints, refunds, and dispute responses.

**Analytics**
- Sales trends, product views, conversion rates.
- Refund rates, review trends, top-performing resources.
- Earnings by product and period.

## 4. Strict marketplace access control

Implement authorization independently of frontend visibility.

| Operation | Required access |
|---|---|
| Browse marketplace | Public |
| Purchase products | Eligible buyer |
| Apply to become seller | Authenticated user |
| Access seller onboarding | Applicant |
| Create marketplace listing | Approved active seller |
| Publish marketplace listing | Seller approval + content approval |
| Sell paid products | Approved seller + payment eligibility |
| Manage store orders | Owning seller |
| Issue eligible refunds | Authorized seller/admin, policy-controlled |
| Review seller | Verified eligible customer |
| Approve/suspend seller | Authorized administrator |
| Manage global commission | Finance/admin role |

Keep ordinary QuizFocus quiz creation and private resource uploads available according to their existing permissions. Seller approval is required for marketplace publication, not ordinary quiz creation.

Block IDOR, cross-seller resource access, unauthorized payouts, and direct API bypasses.

## 5. Listing lifecycle and moderation

```text
Approved seller
    ↓
Create listing
    ↓
Attach quiz, resources, or bundle
    ↓
Set pricing, license, preview, metadata
    ↓
Validate ownership, files, and policies
    ↓
Submit for review
    ↓
Moderation
    ├── Approve → Publish
    ├── Changes requested → Seller revision
    └── Reject → Reason + Appeal
```

Support intellectual-property complaints, duplicate content detection, malware scanning, prohibited content, version history, and takedowns.

A seller cannot modify an approved product's purchased content silently. Maintain listing versions and immutable purchase/license records.

## 6. Marketplace payment architecture

Implement a provider-adapter architecture supporting qualified payment providers such as Stripe Connect or Razorpay Route.

Reference:
- https://docs.stripe.com/connect
- https://razorpay.com/route/

Choose the provider only after verifying actual regional availability, seller onboarding support, currency coverage, supported split-payment flows, and compliance requirements.

Payment flow:

```text
Buyer checkout
    ↓
Server validates products and prices
    ↓
Create order and payment intent
    ↓
Payment provider processes payment
    ↓
Verified payment webhook
    ↓
Order marked paid
    ↓
Digital entitlement granted
    ↓
Record platform fee + seller payable
    ↓
Apply eligible settlement / refund rules
    ↓
Provider transfer / payout
    ↓
Reconcile settlement and ledger
```

Requirements:

- Free purchases must not trigger paid checkout.
- Never trust frontend price calculations.
- Support single-seller and multi-seller carts where provider capabilities permit.
- Preserve order-level and seller-level line-item breakdowns.
- Use immutable currency, price, tax, discount, fee, and license snapshots.
- Use integer minor currency units or an appropriate exact decimal representation.
- Handle coupons, taxes, commissions, processing fees, and seller adjustments.
- Implement idempotent checkout, payment, refund, transfer, and webhook processing.
- Verify webhook signatures and support retries, out-of-order events, and deduplication.
- Never grant paid access solely based on frontend payment success.
- Never treat internal earnings records as money held in a bank account.
- Implement an auditable double-entry accounting ledger.
- Separate payment capture, seller payable balance, provider transfers, and actual bank payouts.
- Prevent duplicate payouts and reconcile external provider transactions.
- Support partial refunds, failed transfers, chargebacks, and negative seller balances.
- Follow payment-provider requirements for reserves, delayed settlements, and payout restrictions; do not invent an escrow mechanism.
- Keep customer payment credentials outside QuizFocus systems.

## 7. Platform commission system

Support configurable commissions by:

- Default marketplace percentage.
- Seller tier or seller agreement.
- Product category.
- Promotional arrangement.
- Applicable fixed transaction charges.

All commission rules must be versioned and applied consistently to an order snapshot.

Illustrative calculation:

```text
Product selling price:  ₹1,000
Platform commission:    ₹100 (10%)
Seller amount:          ₹900 before other deductions

Actual settlement must additionally account for
applicable taxes, processing charges, adjustments,
refunds, and contractual arrangements.
```

Avoid hardcoded tax treatment or assuming processing fees are always charged to sellers.

## 8. Seller ratings and reputation

Implement two separate review systems:

**Product ratings**
- Product quality.
- Accuracy and usefulness.
- Description consistency.
- Optional written feedback.

**Seller ratings**
- Content reliability.
- Product-description accuracy.
- Support responsiveness.
- Issue resolution and customer experience.

Requirements:

- Ratings from eligible verified purchases only.
- One active rating per buyer per purchased item, with controlled editing.
- A buyer's product review and seller review are separate records.
- Display rating count, distribution, and overall rating.
- Prevent sellers from reviewing themselves or manipulating reviews.
- Detect suspicious activity, fake transactions, review farming, and coordinated ratings.
- Allow seller responses but not modification of customer reviews.
- Support reporting, appeals, moderation, and transparent removal policies.
- Implement a statistically defensible ranking methodology for low-review sellers.
- Never let sellers purchase higher review scores.
- Respect customer privacy and retention policies.

Provide public seller reputation information, but keep internal fraud signals and sensitive account-health details private.

## 9. Seller health and trust

Build a seller Account Health dashboard with:

- Fulfillment/access-delivery failures.
- Refund and chargeback rates.
- Valid customer complaints.
- Intellectual-property violations.
- Moderation violations.
- Support response performance.
- Payout verification status.
- Repeated policy violations.

Use clearly documented thresholds, proportional enforcement, alerts, review opportunities, and appeals.

Possible enforcement:
WARNING → RESTRICTED → SUSPENDED → TERMINATED.

Account restrictions must not automatically delete past purchases or customer entitlements. Handle takedowns, refunds, and access exceptions through explicit policies.

## 10. Refunds, disputes, and buyer protection

Create workflows for:

- Duplicate purchases.
- Incorrect or misrepresented content.
- Corrupted or unavailable resources.
- Unauthorized payments.
- Copyright violations.
- Payment disputes and chargebacks.
- Seller non-response.
- Content removal after purchase.

Support evidence collection, buyer/seller responses, admin escalation, deadlines, decisions, refund authorization, and provider reconciliation.

For every refund, determine whether the purchased digital entitlement remains active, is restricted, or is revoked according to the applicable policy.

Record a complete audit trail.

## 11. Digital delivery and licensing

After verified payment:

- Create a durable purchase entitlement.
- Bind entitlement to purchaser and licensed product/version.
- Control access through backend authorization.
- Generate short-lived signed download URLs.
- Enforce license permissions.
- Support legitimate redownloads and purchase history.
- Provide download/access audit logs.
- Validate uploaded file types and scan for malware.
- Protect internal/private resource storage.
- Support PDF, spreadsheets, JSON question banks, quizzes, audio, video, and bundles according to supported product policies.

Do not treat disabled right-click or screenshot blocking as meaningful security. Prioritize authorization, signed delivery, watermarking where appropriate, and abuse detection.

## 12. Seller communication and support

Add a seller support system:

- Buyer questions before purchase.
- Product-related support after purchase.
- Support ticket creation, assignment, and escalation.
- Seller replies, attachments, notifications, and status tracking.
- Moderation and spam prevention.
- Privacy-safe communications.
- Admin access only when authorized and auditable.

Integrate with existing QuizFocus messaging functionality where feasible.

## 13. Administration

Implement an admin marketplace console with:

- Seller application queue.
- Identity/payment status overview.
- Seller approvals and restrictions.
- Listing moderation.
- Refund/dispute management.
- Commission configuration.
- Seller risk monitoring.
- Platform revenue and reconciliation.
- Content/IP reports.
- Policy enforcement and appeals.
- Seller performance metrics.
- Immutable administrative audit logs.

Use RBAC with explicit permissions for admin, finance, moderator, and support responsibilities.

## 14. Service boundaries and data models

Design around these domain modules:

1. Seller Identity & Onboarding
2. Storefront & Seller Profile
3. Listings & Catalog
4. Product Moderation
5. Cart & Orders
6. Payments & Provider Adapters
7. Financial Ledger & Payouts
8. Entitlements & Digital Delivery
9. Ratings & Reputation
10. Refunds & Disputes
11. Seller Analytics
12. Notifications & Support
13. Marketplace Administration

Decide which belong in existing services and which require independent deployments. Avoid a microservice for every module.

Propose versioned database schemas for:

- SellerApplication
- SellerAccount
- SellerStore
- SellerVerification
- SellerPayoutAccountReference
- Listing
- ListingVersion
- ProductAsset
- Order
- OrderItem
- Payment
- Refund
- Transfer
- Payout
- LedgerEntry
- Entitlement
- ProductReview
- SellerReview
- SellerMetrics
- Dispute
- SupportTicket
- ModerationCase
- SellerNotification
- AuditEvent

Use existing MongoDB infrastructure where appropriate, with ownership boundaries, indexes, unique constraints, transactions, and reliable event delivery. Define a durable financial accounting strategy that preserves correctness under concurrency and failure.

Document REST APIs, event contracts, and state machines. Include an outbox/inbox pattern where inter-service delivery requires reliability.

## 15. Frontend and design system

Use the existing QuizFocus centralized Theme Manager.

Appearance:
- Pure black default background.
- Reddit orange `#FF4500`.
- Sharp corners and minimal borders.
- Wide desktop layout.
- Compact sidebar navigation.
- Consistent inputs, dialogs, tables, cards, menus, and notifications.
- Fully responsive mobile experience.

Create interfaces for:
- Become a Seller
- Seller registration wizard
- Verification status
- Seller Center
- Storefront editor
- Listing manager/editor
- Order manager
- Payments and payouts
- Revenue reports
- Ratings and reputation
- Seller account health
- Support/disputes
- Admin seller approval queue

Use reusable components and consistent empty, loading, error, and disabled states.

## 16. Security and regulatory requirements

- Enforce authorization in services, never just the UI.
- Encrypt sensitive information and minimize PII collection.
- Prefer provider-hosted payment/KYC interfaces.
- Secure API credentials, webhook secrets, and uploaded files.
- Add fraud detection, rate limiting, audit logs, and risk-based manual review.
- Validate regional payment and marketplace regulations.
- Determine merchant-of-record, tax-invoicing, withholding, and marketplace operator responsibilities before activating production payments.
- Account for applicable Indian GST, TCS/TDS, and other country-specific obligations where relevant.
- Never assume all sellers need identical tax identifiers or that all jurisdictions support the same payout model.
- Obtain appropriate legal/accounting review for compliance-sensitive decisions.

## 17. Required system diagrams

Produce separate Mermaid diagrams for:

1. Overall marketplace service architecture.
2. Buyer-to-seller registration and approval flow.
3. Seller verification and payout onboarding.
4. Product creation, review, and publication.
5. Checkout and payment confirmation.
6. Multi-seller order and commission allocation.
7. Seller transfer and payout reconciliation.
8. Ratings and reputation system.
9. Refund and dispute lifecycle.
10. Seller suspension and appeals.
11. Database entity relationships.
12. API calls and asynchronous event sequence.

Clearly annotate system ownership, trust boundaries, and failure-handling paths.

## 18. Implementation phases

Organize implementation into independently verifiable phases:

**Phase 1 — Audit and architecture:** Existing feature inventory, service ownership, schemas, API design, diagrams.

**Phase 2 — Seller registration:** Application, validation, approval, roles, authorization.

**Phase 3 — Seller Center:** Store profiles, account settings, navigation, seller dashboard.

**Phase 4 — Listing management:** Seller-only publishing, digital products, bundles, content moderation.

**Phase 5 — Orders and payments:** Provider integration, payment confirmation, entitlements, ledger, commissions.

**Phase 6 — Payout operations:** Seller onboarding, transfers, reconciliation, finance reporting.

**Phase 7 — Ratings and reputation:** Verified reviews, seller scorecards, anti-abuse controls.

**Phase 8 — Buyer protection:** Refunds, disputes, support, complaints, policy enforcement.

**Phase 9 — Administration and analytics:** Seller oversight, risk monitoring, account health, financial analytics.

**Phase 10 — Production readiness:** Stress tests, security review, concurrency/failure testing, payment sandbox tests, migration, monitoring, documentation, rollout.

For each phase:
- Inspect existing implementation.
- Define dependencies and API contracts.
- Implement backend and frontend together.
- Add database migrations/indexes if required.
- Add tests and security checks.
- Verify existing features are not broken.
- Report completed changes, risks, and remaining tasks.

## 19. Critical test scenarios

Include tests for:

- Normal users bypassing seller registration.
- Rejected/suspended sellers trying to publish.
- Cross-seller data access.
- Duplicate payment callbacks.
- Two simultaneous purchases/refunds.
- Payment succeeds but webhook is delayed.
- Payment captured but entitlement creation fails.
- Payment provider downtime.
- Seller payout account disabled.
- Refund after seller transfer.
- Partial refund of a bundle or multi-seller order.
- Duplicate payout requests.
- Fraudulent ratings and seller self-reviews.
- Removed product with existing buyers.
- Seller ban with outstanding orders and payouts.
- Admin permission misuse.
- Large numbers of sellers, products, and concurrent buyers.

## Final instructions

Do not immediately rewrite the existing marketplace.

**First deliver:**
1. Current architecture audit.
2. Proposed architecture and service ownership.
3. Full seller and payment workflows.
4. Data model and API contracts.
5. Security and compliance decisions.
6. Implementation phases and dependency order.

Then implement phase by phase, retaining existing features and working payment integrations where compatible.

**Final goal:** QuizFocus must operate as a secure, scalable multi-vendor digital education marketplace where seller registration, payments, ratings, reputation, content licensing, buyer protection, and administration form one integrated system.