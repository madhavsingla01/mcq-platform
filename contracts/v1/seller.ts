import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';

export const SellerApplicationState = z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED', 'WITHDRAWN']);
export const SellerAccountState = z.enum(['ACTIVE', 'RESTRICTED', 'SUSPENDED', 'CLOSED']);
export const SellerType = z.enum(['INDIVIDUAL', 'BUSINESS']);
const text = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\u0000-\u001f\u007f]/u.test(value), 'Control characters are not allowed');
export const SellerStoreSlug = z.string().trim().toLowerCase().min(3).max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).refine(value => !['admin', 'api', 'new', 'seller', 'support', 'settings', 'marketplace'].includes(value), 'This store URL is reserved');

/** Partial drafts are valid; submission completeness is evaluated against server policy. */
export const SellerApplicationFields = z.object({
  sellerType: SellerType.optional(), country: z.string().regex(/^[A-Z]{2}$/).optional(),
  legalName: text(120).optional(), businessName: text(160).optional(),
  storeName: text(80).optional(), storeSlug: SellerStoreSlug.optional(),
  contactEmail: z.email().max(254).optional(), supportEmail: z.email().max(254).optional(),
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/).optional(),
  businessRegistrationReference: text(160).optional(),
  // Provider references only: no raw tax identifier, bank details or identity documents.
  taxVerificationReference: text(160).optional(),
}).strict();
export const SellerApplicationField = SellerApplicationFields.keyof();
export type SellerFields = z.infer<typeof SellerApplicationFields>;
export type SellerField = z.infer<typeof SellerApplicationField>;
export type ApplicationState = z.infer<typeof SellerApplicationState>;
export type AccountState = z.infer<typeof SellerAccountState>;

export const SellerDraftRequest = z.object({ expectedVersion: z.int().nonnegative(), fields: SellerApplicationFields }).strict();
export const SellerSubmissionRequest = z.object({ expectedVersion: z.int().nonnegative(), policyVersion: text(80), agreementVersion: text(80),
  agreementAccepted: z.literal(true) }).strict();
export type SellerSubmissionInput = z.infer<typeof SellerSubmissionRequest>;
export const SellerWithdrawRequest = z.object({ expectedVersion: z.int().nonnegative() }).strict();
export const SellerActionRequest = z.object({ expectedVersion: z.int().nonnegative(), reason: text(1000) }).strict();
export const SellerAccountDecisionRequest = z.object({ expectedVersion: z.int().nonnegative(), state: SellerAccountState,
  reason: text(1000) }).strict();
export type SellerAccountDecisionInput = z.infer<typeof SellerAccountDecisionRequest>;
export const SellerDecisionRequest = z.object({ expectedVersion: z.int().nonnegative(),
  decision: z.enum(['UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED']), reason: text(1000),
  missingFields: z.array(SellerApplicationField).max(12).default([]) }).strict().superRefine((input, context) => {
  if (input.decision === 'ACTION_REQUIRED' && input.missingFields.length === 0) {
    context.addIssue({ code: 'custom', path: ['missingFields'], message: 'Identify the information required from the applicant' });
  }
});
export type SellerDecisionInput = z.infer<typeof SellerDecisionRequest>;

export const SellerCountryPolicy = z.object({ country: z.string().regex(/^[A-Z]{2}$/), version: text(80),
  sellerTypes: z.array(SellerType).min(1).max(2), requiredFields: z.array(SellerApplicationField).max(12),
  businessRequiredFields: z.array(SellerApplicationField).max(12),
  identityVerificationRequired: z.boolean(), taxVerificationRequired: z.boolean(),
  paidSalesEnabled: z.boolean(), currencies: z.array(z.string().regex(/^[A-Z]{3}$/)).max(20),
}).strict();
export type CountryPolicy = z.infer<typeof SellerCountryPolicy>;
export const SellerRegistrationPolicy = z.object({ version: text(80), agreementVersion: text(80),
  agreementUrl: z.url().refine(value => new URL(value).protocol === 'https:', 'Agreement must use HTTPS'),
  countries: z.array(SellerCountryPolicy).max(250),
}).strict();

export const SellerApplicationView = z.object({ applicationId: ObjectId, schemaVersion: z.literal(1),
  version: z.int().nonnegative(), state: SellerApplicationState, fields: SellerApplicationFields,
  missingFields: z.array(SellerApplicationField).max(12), decisionReason: z.string().max(1000),
  policyVersion: z.string().nullable(), agreementVersion: z.string().nullable(),
  submittedAt: z.iso.datetime().nullable(), updatedAt: z.iso.datetime(),
  appeal: z.object({ eventId: z.uuid(), reason: z.string().max(1000), openedAt: z.iso.datetime(),
    resolvedAt: z.iso.datetime().nullable(), decision: SellerApplicationState.nullable() }).strict().nullable(),
}).strict();
export const SellerApplicationResponse = successResponse(z.object({ application: SellerApplicationView.nullable() }));
export const SellerPolicyResponse = successResponse(SellerRegistrationPolicy);
export const SellerRegistrationAvailabilityResponse = successResponse(z.object({ available: z.boolean() }).strict());
export type SellerApplicationData = z.infer<typeof SellerApplicationView>;
export const SellerRequirementsResponse = successResponse(z.object({ applicationVersion: z.int().nonnegative(),
  missingFields: z.array(SellerApplicationField).max(12), blockers: z.array(z.string().max(80)).max(12), eligible: z.boolean(),
  policyVersion: z.string(), agreementVersion: z.string(), agreementUrl: z.url(),
}));
export type SellerRequirementsData = z.infer<typeof SellerRequirementsResponse>['data'];
export const SellerReviewQueueResponse = successResponse(z.object({ items: z.array(z.object({ applicationId: ObjectId,
  applicantId: ObjectId, state: SellerApplicationState, version: z.int().nonnegative(), submittedAt: z.iso.datetime().nullable(), updatedAt: z.iso.datetime(),
})).max(25), hasNext: z.boolean() }));
export const SellerAccountView = z.object({ accountId: ObjectId, applicationId: ObjectId, version: z.int().nonnegative(),
  state: SellerAccountState, reason: z.string().max(1000), approvedAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).strict();
export type SellerAccountData = z.infer<typeof SellerAccountView>;
export const SellerAccountResponse = successResponse(z.object({ account: SellerAccountView.nullable() }));
export const SellerCapabilitiesResponse = successResponse(z.object({ approved: z.boolean(), accountState: SellerAccountState.nullable(),
  canCreateListing: z.boolean(), canSubmitListing: z.boolean(), canStartPayoutOnboarding: z.boolean(),
  reasons: z.array(z.enum(['APPROVAL_REQUIRED', 'ACCOUNT_RESTRICTED', 'ORGANIZATION_VERIFICATION_REQUIRED'])).max(3),
}).strict());
export type SellerCapabilitiesData = z.infer<typeof SellerCapabilitiesResponse>['data'];

// Inbox delivery carries operational state only. Legal details, evidence and reasons stay in the private application.
export const SellerNotificationData = z.discriminatedUnion('subjectType', [
  z.object({ subjectType: z.literal('application'), recipientId: ObjectId, applicationId: ObjectId,
    action: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'APPEALED']),
    revision: z.int().nonnegative() }).strict(),
  z.object({ subjectType: z.literal('account'), recipientId: ObjectId, applicationId: ObjectId, accountId: ObjectId,
    action: SellerAccountState, revision: z.int().nonnegative() }).strict(),
]);
export type SellerNotificationData = z.infer<typeof SellerNotificationData>;
export const SellerNotificationEvent = z.object({ eventId: z.uuid(), eventType: z.literal('marketplace.seller.v1'),
  producer: z.literal('marketplace-service'), version: z.literal('1.0.0'), timestamp: z.iso.datetime(), data: SellerNotificationData }).strict();

export const SellerVerificationProviderId = z.enum(['stripe', 'razorpay']);
export const SellerVerificationKind = z.enum(['identity', 'tax', 'bank']);
export const SellerVerificationSessionRequest = z.object({ expectedVersion: z.int().nonnegative(),
  provider: SellerVerificationProviderId, kind: SellerVerificationKind }).strict();
export const SellerVerificationConnectionsResponse = successResponse(z.object({
  providers: z.array(z.object({ provider: SellerVerificationProviderId, connected: z.boolean(),
    environment: z.enum(['test', 'live']), kinds: z.array(SellerVerificationKind).max(3),
  }).strict()).max(2),
}));
export const SellerVerificationStatusResponse = successResponse(z.object({
  verifications: z.array(z.object({ provider: SellerVerificationProviderId, kind: SellerVerificationKind,
    country: z.string().regex(/^[A-Z]{2}$/), status: z.enum(['PENDING', 'VERIFIED', 'RESTRICTED', 'EXPIRED']),
    observedAt: z.iso.datetime(), validUntil: z.iso.datetime(),
  }).strict()).max(6),
}));
export const SellerVerificationSessionResponse = successResponse(z.object({
  sessionId: z.uuid(), provider: SellerVerificationProviderId, kind: SellerVerificationKind,
  status: z.literal('PENDING'), url: z.url().max(2048).refine(value => {
    const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password;
  }, 'Hosted verification must use HTTPS'), expiresAt: z.iso.datetime(),
}));
export const SellerVerificationWebhookResponse = successResponse(z.object({ accepted: z.literal(true), eventId: z.string().min(1).max(160) }).strict());
