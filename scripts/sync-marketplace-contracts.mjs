import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as contracts from '../contracts/dist/v1/marketplace.js';
import { SpreadsheetPageResponse, SpreadsheetViewQuery } from '../contracts/dist/v1/media.js';
import { AdminSessionResponse } from '../contracts/dist/v1/admin.js';
import { MarketplacePurchaseSnapshot, MarketplacePurchaseVersionResponse } from '../contracts/dist/v1/marketplace-version.js';
const require = createRequire(new URL('../contracts/package.json', import.meta.url));
const { z } = require('zod');
const file = fileURLToPath(new URL('../contracts/marketplace-api.v1.json', import.meta.url));
const original = JSON.parse(await fs.readFile(file, 'utf8'));
const updated = structuredClone(original);
const schema = value => { const result = z.toJSONSchema(value); delete result.$schema; return result; };
const ref = name => ({ $ref: '#/$defs/' + name });
for (const [name, value] of Object.entries({
  CatalogItem: contracts.MarketplaceCatalogItem, CatalogSearchResponse: contracts.MarketplaceCatalogResponse,
  ListingDetailsResponse: contracts.MarketplaceDetailsResponse, OrderCreateRequest: contracts.MarketplaceOrderRequest,
  OrderCreateResponse: contracts.MarketplaceOrderResponse, CheckoutRequest: contracts.MarketplaceCheckoutRequest,
  CheckoutResponse: contracts.MarketplaceCheckoutResponse, PublicOrder: contracts.MarketplaceOrder,
  EntitlementItem: contracts.MarketplaceEntitlement, UserEntitlementsResponse: contracts.MarketplaceEntitlementsResponse,
  MarketplacePagination: contracts.MarketplacePagination, SpreadsheetPageResponse, SpreadsheetViewQuery,
  PurchaseSnapshot: MarketplacePurchaseSnapshot, PurchaseVersionResponse: MarketplacePurchaseVersionResponse,
  DuplicateListingRequest: contracts.MarketplaceDuplicateRequest, DuplicateListingResponse: contracts.MarketplaceDuplicateResponse,
  ReviewItem: contracts.MarketplaceReviewItem, ReviewQueueResponse: contracts.MarketplaceReviewQueueResponse,
  ReviewDetailsResponse: contracts.MarketplaceReviewDetailsResponse, ReviewDecisionRequest: contracts.MarketplaceReviewDecisionRequest,
  ReviewDecisionResponse: contracts.MarketplaceReviewDecisionResponse,
  VerificationDecisionRequest: contracts.MarketplaceVerificationDecisionRequest,
  VerificationQueueResponse: contracts.MarketplaceVerificationQueueResponse,
  VerificationDecisionResponse: contracts.MarketplaceVerificationDecisionResponse, AdminSessionResponse,
  MarketplaceModerationEvent: contracts.MarketplaceModerationEvent,
  MarketplaceCommerceEvent: contracts.MarketplaceCommerceEvent,
  MarketplaceNotificationEvent: contracts.MarketplaceNotificationEvent,
  MarketplaceRestriction: contracts.MarketplaceRestriction, RestrictionRequest: contracts.MarketplaceRestrictionRequest,
  RestrictionResponse: contracts.MarketplaceRestrictionResponse, RestrictionsResponse: contracts.MarketplaceRestrictionsResponse,
  ComplaintInput: contracts.MarketplaceComplaintInput, AppealInput: contracts.MarketplaceAppealInput,
  RestrictionAppealInput: contracts.MarketplaceRestrictionAppealInput, CaseDecisionInput: contracts.MarketplaceCaseDecisionInput,
  CaseResponse: contracts.MarketplaceCaseResponse, CasesResponse: contracts.MarketplaceCasesResponse,
  CaseNoticeInput: contracts.MarketplaceCaseNoticeInput, CaseNoticeResponse: contracts.MarketplaceCaseNoticeResponse,
  CaseNoticeProofResponse: contracts.MarketplaceCaseNoticeProofResponse,
  CaseContextResponse: contracts.MarketplaceCaseContextResponse, MarketplaceAuditResponse: contracts.MarketplaceAuditResponse,
})) updated.$defs[name] = schema(value);
updated.$defs.CatalogSearchResponse.properties.data.properties.items.items = ref('CatalogItem');
updated.$defs.CatalogSearchResponse.properties.data.properties.pagination = ref('MarketplacePagination');
updated.$defs.OrderCreateResponse.properties.data.properties.order = ref('PublicOrder');
updated.$defs.CheckoutResponse.properties.data.properties.order = ref('PublicOrder');
updated.$defs.EntitlementItem.properties.listing = { anyOf: [ref('CatalogItem'), { type: 'null' }] };
updated.$defs.UserEntitlementsResponse.properties.data.properties.entitlements.items = ref('EntitlementItem');
updated.$defs.UserEntitlementsResponse.properties.data.properties.pagination = ref('MarketplacePagination');
updated.$defs.ReviewQueueResponse.properties.data.properties.items.items = ref('ReviewItem');
updated.$defs.ReviewDecisionResponse.properties.data.properties.listing = ref('ReviewItem');
updated.$defs.CreatorListingsResponse.properties.data.properties.items.items.properties.moderationFeedback = schema(contracts.MarketplaceReviewItem.shape.moderationFeedback);
updated.$defs.CreatorListingsResponse.properties.data.properties.items.items.properties.verificationResponse = { type: 'string', maxLength: 2000 };
updated.$defs.CreatorListingsResponse.properties.data.properties.items.items.properties.restriction = schema(contracts.MarketplaceReviewItem.shape.restriction);
updated.endpoints.restrictionsQueue = { path: '/api/v1/marketplace/moderation/listings', method: 'GET',
  summary: 'Current restrict_content authority required. Search by title or listing ID, filter restricted/all/suspended/taken_down, with bounded pages of 50. Reasons remain private to administrators and the creator.',
  response: ref('RestrictionsResponse') };
updated.endpoints.restrictionDecision = { path: '/api/v1/marketplace/moderation/listings/:id', method: 'POST',
  summary: 'Versioned suspend/takedown/reinstate. Requires current restrict_content, CSRF/origin checks, explicit category and reason. Suspension stops sales, takedown also blocks buyer access. Preserves lifecycle, orders, licenses and sources; reinstatement never revives refunded/revoked/expired licenses.',
  requestBody: ref('RestrictionRequest'), response: ref('RestrictionResponse') };
updated.endpoints.complaintSubmission = { path: '/api/v1/admin/marketplace/reports', method: 'POST',
  summary: 'Authenticated report for an accessible listing. Uses existing Admin ModerationReport records; current account/session, origin and cookie CSRF checks apply. Duplicate open reports reuse the same case. Ten new report/appeal reservations per account per UTC hour.', requestBody: ref('ComplaintInput'), response: ref('CaseResponse') };
updated.endpoints.creatorCases = { path: '/api/v1/admin/marketplace/reports/owned', method: 'GET',
  summary: 'Owner-only actioned, appealed and closed cases for listingId; bounded pages of 20. Reporter identity, reviewer identity and internal history are excluded.', response: ref('CasesResponse') };
updated.endpoints.creatorAppeal = { path: '/api/v1/admin/marketplace/reports/:id/appeal', method: 'POST',
  summary: 'Owner-only, versioned private appeal. One pending appeal per case, at most ten retained appeals; never changes listing restrictions.', requestBody: ref('AppealInput'), response: ref('CaseResponse') };
updated.endpoints.directRestrictionAppeal = { path: '/api/v1/admin/marketplace/reports/restriction-appeal', method: 'POST',
  summary: 'Appeal a direct administrative restriction without a community complaint. Current owned-listing version required. Duplicate requests for the same restriction reuse a case.', requestBody: ref('RestrictionAppealInput'), response: ref('CaseResponse') };
updated.endpoints.marketplaceCaseQueue = { path: '/api/v1/admin/marketplace/reports', method: 'GET', summary: 'Current manage_reports permission; status filter and bounded pages of 20.', response: ref('CasesResponse') };
updated.endpoints.marketplaceCaseDecision = { path: '/api/v1/admin/marketplace/reports/:id/decision', method: 'POST',
  summary: 'Current manage_reports permission and case version required. Resolve verifies a real Marketplace restriction; accept_appeal requires prior reinstatement. State and case audit history commit atomically. Failed notification handoff remains visibly pending and retryable.', requestBody: ref('CaseDecisionInput'), response: ref('CaseResponse') };
updated.endpoints.retryCaseNotification = { path: '/api/v1/admin/marketplace/reports/:id/notify', method: 'POST',
  summary: 'Current manage_reports permission; retry the existing durable notice ID without creating another decision or persisting session credentials.', response: ref('CaseResponse') };
updated.endpoints.caseContext = { path: '/api/v1/marketplace/moderation/cases/:id/context', method: 'GET', summary: 'Current manage_reports permission; :id is the listing ID. Returns restriction metadata, never source content.', response: ref('CaseContextResponse') };
updated.endpoints.caseNotice = { path: '/api/v1/marketplace/moderation/cases/:id/notice', method: 'POST', summary: 'Current manage_reports permission; :id is the listing ID. Durable handoff to the existing Marketplace notification outbox. Event IDs deduplicate delivery; conflicting payloads return 409.', requestBody: ref('CaseNoticeInput'), response: ref('CaseNoticeResponse') };
updated.endpoints.caseNotice.summary += ' New IDs must match the pending event persisted by Admin; permission alone cannot invent a case notice.';
updated.endpoints.caseNoticeProof = { path: '/api/v1/admin/marketplace/reports/:id/notice-proof', method: 'GET', summary: 'Current manage_reports permission. Private persisted pending case notice for delegated handoff validation; no session credentials are returned.', response: ref('CaseNoticeProofResponse') };
updated.endpoints.marketplaceAudit = { path: '/api/v1/marketplace/moderation/audit', method: 'GET', summary: 'Current view_audit_logs permission; private pages of 25, with an action filter. Read-only normalized Marketplace audit records.', response: ref('MarketplaceAuditResponse') };
updated.endpoints.adminMarketplaceAudit = { path: '/api/v1/admin/audit-logs', method: 'GET', summary: 'Current view_audit_logs permission. source=marketplace proxies normalized listing/organization logs; source=marketplace_cases reads atomic case history; default platform retains the existing Admin audit collection. No duplicate audit database.', response: ref('MarketplaceAuditResponse') };
updated.endpoints.listingUpdate.requestBody.properties.verificationResponse = { type: 'string', maxLength: 2000,
  description: 'Private creator response to a verification request. Never included in public listing responses.' };
updated.endpoints.ownedListing = { path: '/api/v1/marketplace/creator/listings/:id', method: 'GET',
  summary: 'Read an owned undeleted listing with its review feedback, private response and current terms lock. Non-owners receive 404.', response: ref('ReviewDecisionResponse') };
updated.endpoints.marketplaceNotificationEvent = { path: '/internal/marketplace-events', method: 'POST',
  summary: 'Private Social Feed endpoint. Requires a short-lived Marketplace service JWT binding the request hash, issuer, audience and scope. Event IDs deduplicate delivery; conflicting replays return 409. Not a user API.',
  requestBody: ref('MarketplaceNotificationEvent'), response: { type: 'object', required: ['success'], properties: { success: { const: true } } } };
updated.$defs.ReviewDecisionRequest.allOf = [{ if: { properties: { decision: { const: 'request_verification' } }, required: ['decision'] },
  then: { properties: { notes: { type: 'string', minLength: 1, pattern: '\\S' } }, required: ['notes'] } }];
updated.endpoints.sellerVerificationQueue.response = ref('VerificationQueueResponse');
updated.endpoints.sellerVerificationQueue.summary = 'Oldest 100 pending organization requests. Requires current manage_users permission or global admin authority.';
updated.endpoints.sellerVerificationDecision.requestBody = ref('VerificationDecisionRequest');
updated.endpoints.sellerVerificationDecision.response = ref('VerificationDecisionResponse');
updated.endpoints.sellerVerificationDecision.summary = 'Verify or reject a pending organization with current manage_users authority and CSRF/origin checks. expectedVersion rejects identity changes since review.';
updated.endpoints.adminSession = { path: '/api/v1/admin/session', method: 'GET',
  summary: 'Current account/session and membership-scoped administrative permissions. Private, no-store; delegated roles cannot inherit wildcard authority.', response: ref('AdminSessionResponse') };
updated.endpoints.reviewQueue = { path: '/api/v1/marketplace/review/queue', method: 'GET',
  summary: 'Oldest 50 pending submissions. Requires current manage_content permission or global admin authority.', response: ref('ReviewQueueResponse') };
updated.endpoints.reviewDetails = { path: '/api/v1/marketplace/review/:id', method: 'GET',
  summary: 'Current pending revision and bounded public previews. Requires current manage_content permission.', response: ref('ReviewDetailsResponse') };
updated.endpoints.reviewDecision = { path: '/api/v1/marketplace/review/:id', method: 'POST',
  summary: 'Approve, reject or request verification on a pending listing using existing domain checks. Current manage_content permission and CSRF/origin checks required; expectedVersion rejects stale reviews. Verification requests require notes and return a private draft.',
  requestBody: ref('ReviewDecisionRequest'), response: ref('ReviewDecisionResponse') };
updated.$defs.CatalogSearchQuery.properties.limit = { type: 'integer', minimum: 1, maximum: 48, default: 12 };
updated.$defs.CatalogSearchQuery.properties.sortBy = { enum: ['latest', 'relevance', 'popularity', 'price_asc', 'price_desc'], default: 'latest' };
updated.$defs.UserEntitlementsQuery = { type: 'object', properties: {
  page: { type: 'integer', minimum: 1, maximum: 10000 }, limit: { type: 'integer', minimum: 1, maximum: 48 },
  status: { enum: ['active', 'expired', 'revoked'], description: 'Uses effective validity dates, not only the stored status.' },
} };
updated.endpoints.licenseCheckout.summary = 'Create or reuse hosted Stripe test checkout. No access is granted until server verification confirms payment.';
delete updated.endpoints.licenseCheckout.headers;
updated.endpoints.buyerPaymentVerification = { path: '/api/v1/marketplace/orders/:id/reconcile', method: 'POST',
  summary: 'Verify an owned order against the provider. Owner-only, CSRF-protected and throttled. Client payment flags never grant access.',
  requestBody: { type: 'object', required: ['listingId'], properties: { listingId: { type: 'string', pattern: '^[a-f0-9]{24}$' } }, additionalProperties: false },
  response: ref('OrderCreateResponse') };
updated.endpoints.licensedSpreadsheet = { path: '/api/v1/media/assets/:id/spreadsheet', method: 'GET',
  summary: 'Licensed spreadsheet cells with live ownership/entitlement checks before and after parsing. Read-only pages; original download permissions are separate.',
  query: ref('SpreadsheetViewQuery'), response: ref('SpreadsheetPageResponse') };

updated.endpoints.duplicateListing = { path: '/api/v1/marketplace/listings/:id/duplicate', method: 'POST',
  summary: 'Approved active owner only. Requires current expectedVersion and UUID Idempotency-Key. Creates one private draft with revalidated owned resource references; copies no approval, review feedback, grants, sales or ratings. Replays return its pointer without recreating deleted drafts. New creation attempts are limited to 20 per owner per minute across service replicas.',
  requestHeaders: { 'Idempotency-Key': { type: 'string', format: 'uuid', required: true } },
  requestBody: ref('DuplicateListingRequest'), response: ref('DuplicateListingResponse') };
updated.endpoints.purchaseVersion = { path: '/api/v1/marketplace/listings/:id/purchase-versions/:versionId', method: 'GET',
  summary: 'Private owner or matching buyer order/license history only, including revoked/expired history. Returns immutable recorded terms and source IDs, never questions or payment credentials. Integrity is checked before reading. live_source_references explicitly means that Quiz/Media source release freezing has not yet been attached; historical unversioned grants are not backfilled.',
  response: ref('PurchaseVersionResponse') };

if (process.argv.includes('--check')) {
  if (JSON.stringify(updated) !== JSON.stringify(original)) {
    console.error('Marketplace documentation is stale. Build contracts and run node scripts/sync-marketplace-contracts.mjs.');
    process.exitCode = 1;
  } else console.log('Marketplace API documentation matches the runtime contracts.');
} else {
  await fs.writeFile(file, JSON.stringify(updated, null, 2) + '\n');
  console.log('Marketplace contracts synchronized.');
}
