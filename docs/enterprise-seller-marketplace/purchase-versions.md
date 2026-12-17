# Recorded purchase terms and the remaining source-version boundary

This increment records immutable purchase **terms and source IDs**. It does not finish immutable quiz/file source releases. The canonical manifest deliberately says `sourceBinding: live_source_references`; callers must not treat that as a frozen question set or byte version. Phase 4 remains in progress.

## Implemented boundary

After the existing published-listing/seller checks and purchase-term reservation, a new free claim or paid order captures a strict schema-version-1 record in `marketplacepurchaseversions`. It contains listing/seller IDs, listing review revision, original title/description, integer minor price/currency, license type, download/reuse permissions and ordered source references. Questions, answers, binary files, legal identity, provider secrets, buyer identity and payment-success assertions are excluded.

The canonical JSON checksum determines the record ID. Equal terms reuse one record even when claims race; different terms cannot overwrite it. Creation validates the schema, root ownership/ID binding, checksum and deterministic ID. Application model save/update/replace/delete paths cannot alter existing versions, and reads independently verify their integrity. A checksum is an integrity check, not a credential or proof that money moved.

Orders bind the record ID/checksum immutably at creation. Verified payment recovery resolves that record and checks listing, seller, price, currency, license and source refs against the original order before granting access. The license projection stores the same record ID/checksum, original permissions and licensed source refs. It still requires the existing verified payment workflow; browser success flags cannot grant access. Repurchase/revocation ordering keeps the original existing rules.

New free claims also bind the record before creating a grant. Failure to store the version cannot create an unrecorded grant. A retry can recover after the existing listing reservation without creating duplicate licenses. A prepared version without an order/grant is not evidence of a sale.

The version's `createdAt` is the first time those terms were recorded and may be shared across acquisitions. The actual order/grant dates remain separate. No historical record is assigned a fabricated original version.

## Reading historical terms

`GET /api/v1/marketplace/listings/:id/purchase-versions/:versionId`

- Requires the existing current authenticated account/session check.
- Available to the listing owner or a buyer whose order/license references exactly that listing and version. Browser admin roles do not bypass ownership.
- Revoked, refunded or expired history can still authorize **metadata history**, not content access. Pending/cancelled order terms remain the buyer's own recorded intent, not evidence of successful payment.
- Cross-listing/unowned/missing resources return 404; corrupt/missing bound records fail closed. Responses are private/no-store and validated by canonical Zod contracts.
- Public order/entitlement responses add optional nullable `purchaseVersionId`, preserving old clients. The desktop Library and Listing Details reuse a shared native dialog to show recorded terms. No version button or artificial record is created for unversioned grants.

The shared dialog validates unknown responses, checks requested listing/version identities, cancels requests on close/unmount/account changes and keeps late responses out of another account. It shows price/license permissions, source count and recorded date, without exposing source questions or interpreting the record as a downloadable frozen edition.

## Permission compatibility

Marketplace access uses a bound record's download/reuse/license terms rather than whatever flags are currently on the listing. Media consumes the owner's trusted license projection with the shared strict `MarketplaceLicenseBinding` schema; versioned permissions are independent of later listing flag edits. Malformed or partial version projections fail closed. Existing takedown, quarantine, revoked/expired license and owner-preview rules remain authoritative.

Old records with **both** binding fields absent/null retain the existing legacy rules. Partial or malformed bindings are not silently treated as legacy. The current Media source selector still follows the existing listing source IDs; those IDs cannot be changed through the current purchased-listing editor. Selecting older source editions after future controlled source replacement remains part of the next source-release work.

## Migration and deployment

1. Deploy the shared contracts. Build the service artifacts; production still runs compiled JavaScript, with no TypeScript runtime requirement.
2. Deploy version-aware Media before Marketplace starts issuing new bound grants. Legacy grants remain supported during the overlap.
3. Deploy Marketplace. Startup initializes the immutable version lookup index and the buyer/listing/version order-history index without rewriting old records.
4. Run `npm run marketplace:sellers:inventory`. Its additional `purchaseBindings` section counts versions, orders/grants with ObjectId bindings and records without that binding. These are structural inventory counts, not proof of correct source freezing, financial settlement or complete integrity.
5. Verify health, authenticated routing and inventory. No approval backfill, old-order mutation, entitlement rewriting or invented retrospective snapshot occurs.

Provider connections remain unconfigured as requested. This increment does not add accounting, tax calculation, live payment capture, transfers or payouts.

## Verification

On 2026-11-24: 128 Marketplace tests, 85 marketplace component tests, 48 shared contract tests and 43 Media tests passed. Targeted paid-commerce/recovery tests additionally proved that a listing flag change before a verified callback cannot alter the quoted grant, and version-storage failure produces no free grant. The migration/inventory and purchase-version tests passed after adding the history index. Desktop strict checking, production build, targeted strict lint and whitespace checks passed. Existing bundle-size and isolated virtual-layout warnings remain; rendered visual/responsive review is still pending after the earlier automatic browser approval usage-limit refusal.

Tests cover concurrent claim deduplication, immutable model operations, checksum tampering, caller and listing isolation, owner/historical buyer reads, revocation without access restoration, legacy grants without invented versions, current-price/permission independence, Media policy enforcement, dialog identity validation and account-change cancellation. They do **not** prove immutable source delivery.

The local services were reloaded in compatibility order and returned healthy HTTP 200 responses. The new private history endpoint returned 401 through Gateway without authentication. Read-only inventory remained 101 listings, 25 published records, zero approved owners, zero orders, zero purchase-version records and one existing unversioned entitlement. No real purchase or historical binding was created. A read-only topology probe also found a standalone local MongoDB (no replica set/router); no topology change was performed. Consistent multi-document source release/financial work must address its transaction prerequisites rather than silently assume them.

## Required continuation before source versioning is complete

1. Quiz Core now has private immutable capture records and a transactional authoring boundary: see [quiz source releases](quiz-source-releases.md). Marketplace must still bind the exact approved edition, and delivery must consume it; capture alone does not finish this requirement. Marketplace must not store copied question payloads.
2. Media now owns private original-file releases, verified byte copies, allocation and recovery receipts: see [resource source releases](resource-source-releases.md). Derived clips/question assets, reviewed retention/reclamation, licensed binding and explicit takedown handling remain. Replacing or deleting a live source must not silently replace a licensed release.
3. Listing moderation must approve the exact source-release manifest. A later seller edition creates a new manifest; no purchased manifest is overwritten and no buyer is silently upgraded.
4. Quiz/Attempt/Media delivery must resolve the purchaser's pinned release, preserve answer concealment/quiz/challenge rules and reject missing/mismatched new releases without a live-source fallback. Attempt snapshots alone are insufficient for a buyer who has not started an attempt.
5. Inventory legacy purchases separately. Their original past source state cannot be inferred from current documents. Any first-seen capture or buyer upgrade needs an explicit policy and truthful provenance rather than fabricated retrospective evidence.

The broader [implementation checklist](progress.md), including source releases, payment/ledger/commission/payout operations, reviews, support and production verification, remains active.
