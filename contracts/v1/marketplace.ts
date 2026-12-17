import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';
import { SellerNotificationEvent } from './seller.js';

const count = z.int().nonnegative();
export const MarketplaceDuplicateRequest = z.object({ expectedVersion: count }).strict();
export const MarketplaceDuplicateKey = z.uuid();
export const MarketplaceDuplicateResponse = successResponse(z.object({ listingId: ObjectId, created: z.boolean() }).strict());
const date = z.iso.datetime({ offset: true }).nullable().optional();
export const MarketplacePagination = z.object({ page: z.int().positive(), limit: z.int().positive(), total: count,
  totalPages: count, hasNext: z.boolean() });
export const MarketplaceLicense = z.enum(['single_user', 'team', 'institutional', 'subscription']);
export const MarketplaceRestriction = z.object({
  state: z.enum(['none', 'suspended', 'taken_down']), reason: z.string().max(500),
  category: z.enum(['policy', 'copyright', 'security']), changedAt: z.iso.datetime(),
}).strict();
export const MarketplaceCatalogItem = z.object({
  listingId: ObjectId, title: z.string(), price: z.number().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/),
  description: z.string().optional(), summary: z.string().optional(), category: z.string().optional(),
  tags: z.array(z.string()).optional(), subject: z.string().optional(), difficulty: z.string().optional(),
  contentType: z.string().optional(), assetKind: z.string().optional(), isFree: z.boolean().optional(),
  thumbnailUrl: z.string().nullable().optional(), rating: z.number().min(0).max(5).optional(), reviewCount: count.optional(),
  licenseType: MarketplaceLicense.optional(), allowDownload: z.boolean().optional(), allowReuse: z.boolean().optional(),
  salesCount: count.optional(), publishedAt: date, authorName: z.string().optional(),
}).strict();
export type MarketplaceCatalogItem = z.infer<typeof MarketplaceCatalogItem>;
export const MarketplaceCatalogResponse = successResponse(z.object({
  items: z.array(MarketplaceCatalogItem), pagination: MarketplacePagination,
}));
const contentSummary = z.object({ contentType: z.string(), title: z.string(), kind: z.string().optional(),
  fileSize: count.optional(), pageCount: count.optional(), sheetCount: count.optional(), rowCount: count.optional(),
  columnCount: count.optional(), questionCount: count.optional(), availableMedia: count.optional() });
const sampleQuestion = z.object({ prompt: z.string(), options: z.array(z.string()), answerRedacted: z.literal(true) });
const resourcePreview = z.object({
  pdf: z.object({ samplePageCount: count.optional(), pages: z.array(z.object({
    pageNumber: z.int().positive(), textSnippet: z.string(), watermark: z.string(),
  })).max(3) }).optional(),
  spreadsheet: z.object({ sheetName: z.string(), totalRows: count, totalCols: count,
    headers: z.array(z.string()).max(20), sampleRows: z.array(z.record(z.string(), z.string())).max(10) }).optional(),
  mcq: z.object({ totalQuestions: count.optional(), sampleQuestions: z.array(sampleQuestion).max(3) }).optional(),
});
export const MarketplaceDetailsResponse = successResponse(z.object({ listing: MarketplaceCatalogItem.extend({
  shareable: z.boolean().optional(),
  contents: z.array(contentSummary).max(20), previews: z.array(z.object({ contentType: z.string(),
    metadata: z.record(z.string(), count), preview: z.union([z.array(sampleQuestion).max(3), resourcePreview, z.null()]),
  })).max(3),
}).passthrough() }));
export const MarketplaceOrderStatus = z.enum(['pending', 'processing', 'checkout_open', 'completed', 'failed',
  'cancelled', 'refund_pending', 'refunded', 'disputed', 'chargeback']);
export const MarketplaceOrder = z.object({ orderId: ObjectId, listingId: ObjectId, title: z.string(),
  purchaseVersionId: ObjectId.nullable().optional(),
  amountMinor: count, commissionMinor: count, sellerMinor: count, taxMinor: count.optional(), currency: z.string().regex(/^[A-Z]{3}$/),
  licenseType: MarketplaceLicense, status: MarketplaceOrderStatus, receiptUrl: z.string().nullable().optional(),
  createdAt: date, paidAt: date, refundedAt: date });
export const MarketplaceOrderRequest = z.object({ listingId: ObjectId });
export const MarketplaceOrderResponse = successResponse(z.object({ order: MarketplaceOrder }));
export const MarketplaceCheckoutRequest = z.object({ orderId: ObjectId });
export const MarketplaceCheckoutResponse = successResponse(z.object({
  order: MarketplaceOrder, checkoutUrl: z.string().regex(/^https:\/\/checkout\.stripe\.com\//),
}));
export const MarketplaceEntitlement = z.object({ entitlementId: ObjectId, listingId: ObjectId,
  purchaseVersionId: ObjectId.nullable().optional(),
  status: z.enum(['active', 'expired', 'revoked']), licenseType: MarketplaceLicense.optional(),
  source: z.enum(['purchase', 'free', 'promo']).optional(), validUntil: date,
  availability: z.enum(['available', 'taken_down']).optional(), listing: MarketplaceCatalogItem.nullable() });
export const MarketplaceEntitlementsResponse = successResponse(z.object({
  entitlements: z.array(MarketplaceEntitlement), pagination: MarketplacePagination,
}));

export const MarketplaceReviewItem = MarketplaceCatalogItem.extend({
  status: z.enum(['draft', 'pending_review', 'published', 'rejected', 'archived']),
  version: count, currentRevision: count.optional(), publishedBefore: z.boolean().optional(),
  contents: z.array(z.object({ contentType: z.string(), contentId: z.string(), type: z.string().optional() })).max(20),
  verificationResponse: z.string().max(2000).optional(),
  restriction: MarketplaceRestriction.nullable().optional(),
  moderationFeedback: z.object({ decision: z.enum(['approved', 'rejected', 'verification_required']), notes: z.string().max(500),
    decidedAt: z.iso.datetime() }).nullable().optional(),
}).passthrough();
export const MarketplaceReviewQueueResponse = successResponse(z.object({ items: z.array(MarketplaceReviewItem).max(50) }));
export const MarketplaceReviewDetailsResponse = successResponse(z.object({ listing: MarketplaceReviewItem.extend({
  previews: MarketplaceDetailsResponse.shape.data.shape.listing.shape.previews,
}) }));
export const MarketplaceReviewDecisionResponse = successResponse(z.object({ listing: MarketplaceReviewItem }));
export const MarketplaceReviewDecisionRequest = z.object({ decision: z.enum(['approve', 'reject', 'request_verification']),
  notes: z.string().max(500).default(''), expectedVersion: count.optional() }).strict().refine(
    value => value.decision !== 'request_verification' || value.notes.trim().length > 0, 'Explain which verification is required');
export const MarketplaceVerificationDecisionRequest = z.object({ decision: z.enum(['verify', 'reject']),
  notes: z.string().max(500).default(''), expectedVersion: count.optional() }).strict();
export type MarketplaceReviewListing = z.infer<typeof MarketplaceReviewItem>;
export type MarketplaceReview = z.infer<typeof MarketplaceReviewDetailsResponse>['data']['listing'];
export const MarketplaceVerificationQueueResponse = successResponse(z.object({ profiles: z.array(z.object({
  userId: ObjectId, displayName: z.string(), organizationName: z.string(), status: z.literal('pending'), version: count,
})).max(100) }));
export const MarketplaceVerificationDecisionResponse = successResponse(z.object({ profile: z.object({
  userId: ObjectId, accountType: z.literal('organization'), organizationName: z.string(), status: z.enum(['verified', 'rejected']),
}) }));

export const MarketplaceModerationData = z.object({
  recipientId: ObjectId, actorId: ObjectId, subjectId: ObjectId, subjectType: z.enum(['listing', 'organization']),
  title: z.string().min(1).max(200), decision: z.enum(['approved', 'rejected', 'verification_required', 'suspended', 'taken_down', 'reinstated', 'report_resolved', 'appeal_accepted', 'appeal_rejected']),
  notes: z.string().max(500),
  revisionNumber: count.optional(),
  previousRestriction: z.enum(['none', 'suspended', 'taken_down']).optional(),
  category: z.enum(['policy', 'copyright', 'security']).optional(),
  caseId: ObjectId.optional(),
}).strict();
export const MarketplaceModerationEvent = z.object({
  eventId: z.uuid(), eventType: z.literal('marketplace.moderation.v1'), producer: z.literal('marketplace-service'),
  version: z.literal('1.0.0'), timestamp: z.iso.datetime(), data: MarketplaceModerationData,
}).strict();
export type MarketplaceModerationData = z.infer<typeof MarketplaceModerationData>;
export type MarketplaceModerationEvent = z.infer<typeof MarketplaceModerationEvent>;

// Operational inbox events contain no buyer identity, payment credentials or resource grants.
export const MarketplaceCommerceData = z.object({
  recipientId: ObjectId, role: z.enum(['buyer', 'seller']), orderId: ObjectId, listingId: ObjectId,
  title: z.string().min(1).max(200),
  decision: z.enum(['payment_verified', 'refund_verified', 'disputed', 'dispute_won', 'chargeback']),
  amountMinor: z.int().positive(), currency: z.enum(['USD', 'EUR', 'GBP', 'INR']), mode: z.literal('test'),
}).strict();
export const MarketplaceCommerceEvent = z.object({
  eventId: z.uuid(), eventType: z.literal('marketplace.commerce.v1'), producer: z.literal('marketplace-service'),
  version: z.literal('1.0.0'), timestamp: z.iso.datetime(), data: MarketplaceCommerceData,
}).strict();
export const MarketplaceNotificationEvent = z.discriminatedUnion('eventType', [MarketplaceModerationEvent, MarketplaceCommerceEvent, SellerNotificationEvent]);
export type MarketplaceCommerceData = z.infer<typeof MarketplaceCommerceData>;
export type MarketplaceCommerceEvent = z.infer<typeof MarketplaceCommerceEvent>;

export const MarketplaceRestrictionRequest = z.object({
  action: z.enum(['suspend', 'takedown', 'reinstate']), expectedVersion: count,
  reason: z.string().trim().min(1).max(500), category: z.enum(['policy', 'copyright', 'security']),
}).strict();
export const MarketplaceRestrictionItem = z.object({ listingId: ObjectId, title: z.string(),
  status: MarketplaceReviewItem.shape.status, version: count, restriction: MarketplaceRestriction.nullable(),
}).strict();
export const MarketplaceRestrictionsResponse = successResponse(z.object({ items: z.array(MarketplaceRestrictionItem).max(50),
  pagination: MarketplacePagination }));
export const MarketplaceRestrictionResponse = successResponse(z.object({ listing: MarketplaceRestrictionItem }));
export type MarketplaceRestrictionItem = z.infer<typeof MarketplaceRestrictionItem>;

export const MarketplaceComplaintInput = z.object({ listingId: ObjectId,
  category: z.enum(['copyright', 'inappropriate', 'spam', 'other']), reason: z.string().trim().min(1).max(500),
  description: z.string().trim().max(2000).default(''),
}).strict();
export const MarketplaceAppealInput = z.object({ expectedVersion: count, statement: z.string().trim().min(1).max(2000) }).strict();
export const MarketplaceRestrictionAppealInput = MarketplaceAppealInput.extend({ listingId: ObjectId }).strict();
export const MarketplaceCaseDecisionInput = z.object({ expectedVersion: count,
  decision: z.enum(['investigate', 'dismiss', 'resolve', 'accept_appeal', 'reject_appeal']), notes: z.string().trim().min(1).max(500),
}).strict();
export const MarketplaceCaseNoticeInput = z.object({ eventId: z.uuid(), caseId: ObjectId,
  decision: z.enum(['report_resolved', 'appeal_accepted', 'appeal_rejected']), notes: z.string().trim().min(1).max(500),
}).strict();
export type MarketplaceCaseNoticeInput = z.infer<typeof MarketplaceCaseNoticeInput>;
export const MarketplaceCase = z.object({ caseId: ObjectId, listingId: ObjectId, title: z.string(), version: count,
  category: z.string(), reason: z.string().max(500), description: z.string().max(2000),
  status: z.enum(['pending', 'in_review', 'action_taken', 'dismissed', 'appealed', 'closed']),
  resolutionNotes: z.string(), notificationPending: z.boolean(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  appeals: z.array(z.object({ statement: z.string().max(2000), submittedAt: z.iso.datetime(),
    outcome: z.enum(['pending', 'accepted', 'rejected']), notes: z.string().max(500), decidedAt: z.iso.datetime().nullable(),
  }).strict()).max(10),
}).strict();
export const MarketplaceCaseResponse = successResponse(z.object({ report: MarketplaceCase }));
export const MarketplaceCasesResponse = successResponse(z.object({ reports: z.array(MarketplaceCase).max(50), pagination: MarketplacePagination }));
export const MarketplaceCaseNoticeResponse = successResponse(z.object({ queued: z.literal(true) }));
export const MarketplaceCaseNoticeProofResponse = successResponse(z.object({ listingId: ObjectId, notice: MarketplaceCaseNoticeInput }));
export const MarketplaceCaseContextResponse = successResponse(z.object({ listing: MarketplaceRestrictionItem }));
export type MarketplaceCase = z.infer<typeof MarketplaceCase>;
export const MarketplaceAuditLog = z.object({ _id: ObjectId, actorId: ObjectId, actorName: z.string(),
  action: z.string(), targetType: z.enum(['marketplace_listing', 'organization', 'report']), targetId: ObjectId,
  targetTitle: z.string(), reason: z.string(), createdAt: z.iso.datetime(), ipAddress: z.null(),
  metadata: z.object({ fromStatus: z.string().nullable().optional(), toStatus: z.string().nullable().optional(),
    revisionNumber: count.optional(), category: z.string().optional(), caseId: ObjectId.optional(), listingId: ObjectId.optional() }).strict(),
}).strict();
export const MarketplaceAuditResponse = successResponse(z.object({ logs: z.array(MarketplaceAuditLog).max(100),
  pagination: MarketplacePagination }));
