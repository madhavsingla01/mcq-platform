# QuizFocus Marketplace system design

Status: Implementation in progress. Phases 1–9 have local code and tests; provider-backed sandbox verification and phases 10–12 remain open. This document describes observed repository behavior, not a production approval.

## Scope and goals

QuizFocus Marketplace lets a creator list an existing quiz or processed educational file, or a bundle of references. Buyers discover published listings, inspect bounded previews, claim free resources, and use Stripe test checkout for paid content. A verified entitlement controls quiz, attempt, and media access. The implementation reuses the existing gateway, auth/session model, quiz and attempt engines, media and parser services, profiles, and desktop application.

Production payments, legally binding licensing terms, a full organization verification process, moderation appeals, and deployment approval are outside the currently verified state. They remain required by the complete implementation specification.

## Service ownership

| Service | Responsibility | Primary data |
| --- | --- | --- |
| API gateway | Routes `/api/v1/marketplace`, enforces request limits, and forwards auth context | No marketplace records |
| Marketplace service | Listing lifecycle, public catalog, entitlements, orders, Stripe adapter, seller state, webhook and financial audit | Listings, revisions, entitlements, orders, seller profiles, audit and transaction records in `mcq-platform` |
| Media service | Private upload sessions, source storage, image variants, short-lived access grants, range streaming | Asset metadata in `mcq_media`; private files in configured storage root |
| Parser service | Malware inspection, file parsing, metadata extraction, bounded safe preview artifacts | Processing jobs and preview artifacts |
| Quiz service | Existing quizzes and question retrieval, with marketplace entitlement gate for listed quizzes | Quizzes and questions in `mcq-platform` |
| Attempt service | Existing attempt engine and answer rules, with entitlement checks on reads and mutations | Attempts and quiz references |
| Desktop web | Catalog, creator management, product detail, protected viewer, library, test checkout states | No authoritative access decisions |

The services share the MongoDB deployment but retain their existing ownership boundaries. Listing records keep content references, never copies of source files or answer keys. The marketplace service uses the media database for verified metadata and safe preview reads. Media, quiz, and attempt services independently verify current entitlements before protected delivery.

## Main flows

### Upload and listing

1. An authenticated creator initiates an educational asset upload. Media validates type, size, and quota, then returns a token-free URL and separate short-lived upload token. Upload requires both a current creator session and that token; Media checks ownership before parsing multipart data, streams bytes into private storage, and computes SHA-256. Duplicate reuse is limited to the same owner and ready asset.
2. Parser scans for malware, validates the format, extracts bounded metadata, and generates safe preview material. Media advances processing states and supports retry and cleanup.
3. The creator creates a listing with quiz or ready asset references. Marketplace verifies ownership and publication eligibility, then moves the listing through draft, review, published, rejected, and archived states. Audit entries record changes.

### Discovery and access

1. Catalog and related-content APIs query only published listings and return public fields. Search uses indexed title, description, category, tags, creator, subject, and content type filters.
2. Public details return descriptions, creator, price, contents summaries, and limited previews. The original asset path, answer keys, and full private content are excluded.
3. A free buyer explicitly claims an entitlement. Paid access requires a verified Stripe test payment. Access endpoints evaluate ownership, entitlement status, expiry, and license flags.
4. Quiz and attempt endpoints recheck a marketplace entitlement for any quiz that has ever been published in a listing. Media issues two-minute, session-bound grants and rechecks entitlement when streaming. Revocation therefore takes effect on a new read or request.

### Paid order

1. A buyer creates an order with a UUID idempotency key. A partial unique index permits one active order per buyer and listing. The order snapshots currency, integer minor-unit amount, commission, seller share, and content references.
2. Checkout rechecks publication and price and confirms Stripe Connect charges and payouts are enabled for the seller. The isolated Stripe adapter creates a hosted test Checkout Session with destination charge and application fee.
3. The success redirect does not change access. The raw-body webhook verifies the Stripe signature and timestamp, retrieves the session, checks its test-mode identity and amount, and grants access only when `payment_status=paid`.
4. Refund and dispute events adjust order and entitlement state. A refund affects only the entitlement linked to its order, and paid event replay cannot undo a deliberate revocation. Duplicate events use unique IDs and conditional transitions. A five-minute recovery task queries older open sessions and pending refunds, including refunds whose creation response was lost; an admin can reconcile an individual order. Buyer receipts and seller financial summaries are authenticated.

## Contracts and state

The public catalog accepts `q`, `category`, `subject`, `difficulty`, `creator`, `tags`, `contentType`, `priceType`, `sortBy`, `page`, and `limit`. The response includes safe listing cards and pagination. Listing details include public content summaries and bounded previews. Protected endpoints return content IDs only after an active account and entitlement check.

Entitlements can be active, expired, or revoked. License flags separately control viewing, downloading, and reuse. A listing's content, price, currency, and license cannot be changed after an entitlement exists. Paid order states include pending, processing, open checkout, completed, failed, cancelled, refund pending, refunded, disputed, and chargeback. Financial values are stored as integer minor units and grouped by currency.

## Security and operational behavior

Authentication uses existing signed sessions. The marketplace, media, quiz, and attempt services check active accounts and ownership at their relevant boundaries. Upload processing fails closed on scanner errors. The parser does not statically serve its upload directories, and its legacy owner upload list omits filesystem paths. Public previews are limited and sanitized; spreadsheet grading columns and MCQ answers are excluded. Catalog, detail, and protected responses use `no-store` so seller privacy changes do not leave shared HTTP caches with stale listings. The gateway limits marketplace requests and records gateway access logs. Financial actions and listing transitions create audit records.

Public discovery joins published listings to currently discoverable seller accounts, so suspension, deletion, profile privacy, and discovery opt-out take effect without rewriting listing records. Existing entitled buyers can still open a hidden listing through authenticated private responses. The `publishedAt` marker is retained after archival and restoration to draft because quiz and media services use it to identify content that requires an entitlement.

The short-lived media grant is tied to the current user and session, but already delivered browser content cannot be recalled. Watermarks support attribution; they are not a technical copying barrier. Rate limits in the gateway are process-local and need shared backing for a scaled deployment. The current reconciliation job checks open sessions, while a production operations design still needs provider event replay monitoring, alerting, and accounting export validation.

## Verification and open gates

Local automated tests cover listing ownership, moderation permissions, previews, upload failures, duplicate files, free claims, entitlement expiry and revocation, direct quiz and media gates, checkout idempotency, signed webhook replay, refunds, disputes, and local reconciliation. The Stripe tests use a local API stub and do not prove real provider connectivity or Connect payouts.

Before moving to Phase 10 under the phase-order requirement, run a real Stripe **test-mode** checkout, signed webhook, refund, dispute, seller onboarding, and payout lifecycle using locally configured test keys. The user has confirmed that Stripe test access is not yet available. Confirm tax and legal requirements, add deployment-wide rate limiting and monitoring, and complete manual browser and screen-reader checks. The system design template DOCX also awaits a working packaged document renderer so it can be rendered and visually verified without changing the retained reference.
