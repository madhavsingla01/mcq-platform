# Seller Center and marketplace access: implementation and rollout

This increment implements the core Seller Center/storefront surfaces and mandatory seller capability checks. It extends the existing Marketplace, Media, Gateway and desktop app. No new service, provider account, payment, approval backfill or replacement listing system was created.

## Routes and purpose

| Desktop route | Purpose |
| --- | --- |
| `/marketplace/seller/register` | Resumable application, verification status, review feedback and application appeals |
| `/marketplace/seller` | Private Seller Center: current listing pipeline, period orders/conversion, test sales/refunds, requirements and store actions |
| `/marketplace/seller/store` | Private versioned editor for public branding, support policies, categories, images and featured products |
| `/marketplace/stores/:slug` | Public approved seller storefront and product discovery, with page-local search and pagination |
| `/marketplace/manage` and status subroutes | Existing owner listing history/status views; edit/submission actions require current capability |
| `/marketplace/manage/new` | Create an approved seller's private listing draft for later moderation |

The reserved store slug comes from the approved application. Editing public branding never changes legal identity, verification, approval or payment eligibility. Store publication is explicit and defaults to false. Private workspace children unmount when the authenticated account changes; pending reads/uploads/saves are cancelled and stale results cannot populate another account's form.

## API contracts

All paths below use `/api/v1/marketplace`. The existing Gateway forwards them. Shared strict Zod schemas are in `contracts/v1/seller-store.ts`, `seller.ts` and `media.ts`; the desktop client validates unknown responses.

| Method/path | Access and behavior |
| --- | --- |
| `GET /seller/capabilities` | Current active user; explicit registration/account/organization permissions without provider or identity details |
| `GET /seller/center?from=YYYY-MM-DD&to=YYYY-MM-DD` | Owner with matching approved receipt, including a restricted owner reading history; existing bounded UTC report-date rules |
| `GET /seller/store` | Receipt-bound owner; reserved name/slug, saved version and current edit permission |
| `PUT /seller/store` | Approved ACTIVE owner, current `expectedVersion`, strict public `fields`; existing session/origin/CSRF guards |
| `GET /seller/store/featured-options?page=1` | Owner; 25 published unrestricted products per page, with `hasNext` |
| `GET /stores/:slug` | Public; published store, discoverable active owner, matching account/store binding |
| `GET /stores/:slug/featured` | Same live public checks; at most 12 owned published unrestricted cards, in selected order |
| `GET /public-images/:assetId` | Live public listing/store authority proof, exact asset/owner binding, no cache |
| `GET /store-images/:assetId` | Store-only public proof retained for the storefront boundary |

Private responses use `private, no-store`; public authority-dependent responses use `no-store`. Store writes use optimistic concurrency and unique owner/slug indexes. Invalid fields return 400, ownership/capability violations 403, hidden public resources 404, stale/competing revisions 409 and missing publication policies 422. Public DTOs omit legal/contact-application fields, encrypted reasons, reviewer identity, provider references and approval receipts. Public support email is deliberately entered as public store content.

Images must reference the seller's existing ready, sanitized, nondeleted marketplace-cover images. Featured IDs must belong to that seller and remain published/unrestricted; each public read rechecks eligibility. Public text renders through ordinary React text escaping, not HTML injection.

## Seller capability enforcement

An approval grant requires an APPROVED application and SellerAccount with identical owner, application ID, immutable approval event, independent reviewer and decision timestamp. Active user status is refreshed. A client role, old verified organization profile or payment-provider account cannot grant this capability.

New listing creation/edit/submission, moderation publication, discovery, free claims, new paid orders/checkout and test payout onboarding require appropriate current seller authority. Existing organization verification is still additionally required for submission/publication. ACTIVE seller approval does not establish provider eligibility or live payout ability. RESTRICTED, SUSPENDED, CLOSED and old suspended marketplace profiles cannot initiate new sales. Public queries check eligibility before pagination/counts; indexed joins compare approval receipts without placing account/application joins inside the per-listing user lookup.

Owner listing/order history, ordinary QuizFocus quiz creation, private resource upload and existing buyer licenses remain under their existing permissions. Restriction does not delete listing records, rewrite stored publication states, erase orders or revoke all prior entitlements. Cleanup/archive/recall and explicit takedown/entitlement rules remain separate. Payment callbacks/recovery for already captured activity retain their existing processing rules; preventing completion of previously opened external checkout sessions requires the later payment-policy/reconciliation work.

Media remains authoritative for asset readiness/storage. For public marketplace-cover bytes it asks Marketplace for the exact asset/owner publication proof using the configured fixed `MARKETPLACE_SERVICE_URL` (default `http://127.0.0.1:5013`). It refuses redirects, enforces a three-second deadline and 2 KiB response limit, validates the response schema and fails closed on outages/mismatch. Authenticated asset owners retain private preview access. No caller supplies the internal service origin.

## Honest financial and review states

The overview reuses existing earnings and conversion business logic. Orders are owner-scoped, report periods are explicit, and sales/full refunds remain grouped by currency. Figures describe sandbox activity. Net earnings and pending payouts are `null` with `ledger_pending`; ratings remain `null` with `verified_reviews_pending`. They are not displayed as zero, available funds, bank balances or earned reviews. An organization's incomplete verification and legacy restrictions also disable the dashboard's listing action.

Provider endpoints requested for later connection remain deliberately unavailable until a trusted adapter and durable verification workflow are implemented. See [registration operations](registration-operations.md). No live provider or India tax/payment policy was selected or fabricated.

## Non-destructive migration and deployment

1. Build/deploy shared contracts and Marketplace with the existing registration encryption/key configuration. Initialize the new SellerStore indexes through the service's normal startup. Keep backups and key retention intact.
2. Run `npm run marketplace:sellers:inventory` before rollout. The script accepts only a loopback development database and `--json`, disables auto-index/auto-create and never grants approvals, alters listings or performs a migration. Production inventory requires an explicitly reviewed operational equivalent.
3. Deploy Marketplace before the updated Media public-image boundary. Configure Media's fixed Marketplace origin through normal infrastructure; outages deny public image access. Retain the existing shared media/content database binding.
4. Deploy the desktop bundle, then verify local health, Gateway routing and owner/public responses. Do not copy test fixtures to production or approve old samples to hide the effect of the access rule.
5. Keep registration provider/email/legal configuration gates explicit. Enable actual provider operations only after the independently planned connection/security evidence exists.

The local inventory before and after reload was unchanged: **101 listing records, 25 published records, two owners, zero approved active seller accounts**. Anonymous Gateway catalog returned zero discoverable listings after enforcement. All records remain stored with their original statuses. Marketplace and Media health responded after the local reload. The isolated synthetic preview process was stopped; it did not use a real account or database.

## Verification and remaining work

Verified on 2026-11-24:

- Marketplace: 126 tests passed, including the thousand-listing pagination workflow, strict capability bypass tests, receipt tampering, cross-owner store/image/featured access, competing saves, privacy/suspension and historical entitlement preservation.
- Shared contracts: 46 tests passed; generated Marketplace API documentation matched runtime contracts.
- Media: 43 tests passed, including exact public image proof, owner mismatch, quarantine, malformed/oversized proof and outage handling.
- Gateway: 12 tests passed, including authenticated context and exact raw verification callback bytes.
- Marketplace interface regression suite: 80 component tests passed, including four new Seller Center tests for versioned saves, restricted editing, account/upload cancellation and currency/authority presentation. Automated accessibility checks passed for the new store form; color contrast/layout were not established by JSDOM.
- Desktop strict TypeScript check and production build passed; the existing large-chunk warning remains.
- Targeted strict lint passed for the new store contracts, model, services, routes, session boundary and pages. An unchecked database assertion was replaced with an explicit unavailable response.

One broad run exposed a slow nested catalog approval lookup under concurrent activity. It was flattened and kept within the existing five-second query bound; the full regression suite then passed. An old admin test was updated to verify the current explicit access-denied screen and dashboard return link instead of expecting an automatic redirect. No permission behavior was weakened for that test.

Rendered browser/responsive checks remain pending because automatic approval review stopped the isolated browser preview action at its usage limit. No alternative browser surface was used to bypass it. Component tests and production builds are additional evidence, not a substitute for visual review or provider sandbox tests.

Subsequent increment: [private duplication and bulk archive](listing-actions.md) add idempotent draft copies, recoverable audit receipts and explicit per-item batch results through existing lifecycle APIs.

Still pending: public catalog/detail UI routing (their APIs and new store page are public; the existing catalog/detail pages still use the protected application layout), immutable listing/content versions and controlled upgrades, in-flight checkout restriction policy, provider adapters and verification ingestion, cart/items, versioned commissions and balanced accounting, transfers/payout reconciliation, verified reviews/reputation, support/account-health/finance administration, production security/load/failure evidence and the remaining checklist in [progress](progress.md).
