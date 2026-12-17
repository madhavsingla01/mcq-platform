import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SellerApplicationFields, SellerDecisionRequest, SellerDraftRequest, SellerRegistrationPolicy,
  SellerStoreSlug, SellerSubmissionRequest, SellerActionRequest, SellerAccountDecisionRequest, SellerNotificationEvent,
  SellerVerificationSessionRequest, SellerVerificationSessionResponse, SellerCapabilitiesResponse } from '../v1/seller.js';

test('seller draft contracts accept partial data but forbid privilege and sensitive-document injection', () => {
  assert.equal(SellerDraftRequest.safeParse({ expectedVersion: 0, fields: { storeName: 'Learning' } }).success, true);
  for (const key of ['state', 'approved', 'role', 'identityVerified', 'bankAccount', 'taxId', 'documentBytes']) {
    assert.equal(SellerApplicationFields.safeParse({ [key]: 'injected' }).success, false, key);
  }
  assert.equal(SellerDraftRequest.safeParse({ expectedVersion: -1, fields: {} }).success, false);
  assert.equal(SellerDraftRequest.safeParse({ expectedVersion: 1, fields: {}, userId: 'other' }).success, false);
});
test('store URLs are normalized, bounded and exclude route-reserved names', () => {
  assert.equal(SellerStoreSlug.parse('  My-Store  '), 'my-store');
  for (const value of ['admin', 'api', '../store', 'two--hyphens', '-leading', 'abc/', 'a'.repeat(61)]) {
    assert.equal(SellerStoreSlug.safeParse(value).success, false);
  }
});
test('submission requires explicit current agreement and review requires actionable reasons', () => {
  assert.equal(SellerSubmissionRequest.safeParse({ expectedVersion: 1, policyVersion: 'v1', agreementVersion: 'v1', agreementAccepted: false }).success, false);
  assert.equal(SellerDecisionRequest.safeParse({ expectedVersion: 1, decision: 'APPROVED', reason: '' }).success, false);
  assert.equal(SellerDecisionRequest.safeParse({ expectedVersion: 1, decision: 'ACTION_REQUIRED', reason: 'Contact required', missingFields: [] }).success, false);
  assert.equal(SellerDecisionRequest.safeParse({ expectedVersion: 1, decision: 'ACTION_REQUIRED', reason: 'Contact required', missingFields: ['contactEmail'] }).success, true);
});
test('country configuration rejects invented fields and insecure legal links', () => {
  const policy = { version: 'v1', agreementVersion: 'v1', agreementUrl: 'https://example.com/terms', countries: [
    { country: 'IN', version: 'v1', sellerTypes: ['INDIVIDUAL'], requiredFields: [], businessRequiredFields: [],
      identityVerificationRequired: true, taxVerificationRequired: false, paidSalesEnabled: false, currencies: [] },
  ] };
  assert.equal(SellerRegistrationPolicy.safeParse(policy).success, true);
  assert.equal(SellerRegistrationPolicy.safeParse({ ...policy, agreementUrl: 'javascript:alert(1)' }).success, false);
  assert.equal(SellerRegistrationPolicy.safeParse({ ...policy, countries: [{ ...policy.countries[0], requiredFields: ['rawPassport'] }] }).success, false);
});
test('appeals and account controls require a bounded reason and exact current version without privilege injection', () => {
  const action = { expectedVersion: 2, reason: 'Please reconsider the supplied evidence' };
  assert.equal(SellerActionRequest.safeParse(action).success, true);
  for (const value of [{ ...action, reason: ' ' }, { ...action, reason: 'x'.repeat(1001) }, { ...action, expectedVersion: 1.5 },
    { ...action, state: 'APPROVED' }, { ...action, actorId: 'other' }]) assert.equal(SellerActionRequest.safeParse(value).success, false);
  assert.equal(SellerAccountDecisionRequest.safeParse({ ...action, state: 'SUSPENDED' }).success, true);
  assert.equal(SellerAccountDecisionRequest.safeParse({ ...action, state: 'ACTIVE', payoutEnabled: true }).success, false);
  assert.equal(SellerAccountDecisionRequest.safeParse({ ...action, state: 'VERIFIED' }).success, false);
});
test('seller notification envelopes exclude private application fields and administrative actors', () => {
  const event = { eventId: '0df6f49f-211d-464b-8d33-9fcdcfb27adb', eventType: 'marketplace.seller.v1', producer: 'marketplace-service',
    version: '1.0.0', timestamp: new Date().toISOString(), data: { recipientId: '111111111111111111111111',
      applicationId: '222222222222222222222222', subjectType: 'application', action: 'APPROVED', revision: 3 } };
  assert.equal(SellerNotificationEvent.safeParse(event).success, true);
  for (const key of ['legalName', 'email', 'reason', 'bankAccount', 'actorId', 'evidence']) {
    assert.equal(SellerNotificationEvent.safeParse({ ...event, data: { ...event.data, [key]: 'private' } }).success, false);
  }
  assert.equal(SellerNotificationEvent.safeParse({ ...event, data: { ...event.data, subjectType: 'account' } }).success, false);
});
test('provider connection contracts reject supplied proofs and unsafe hosted URLs', () => {
  const input = { expectedVersion: 0, provider: 'razorpay', kind: 'identity' };
  assert.equal(SellerVerificationSessionRequest.safeParse(input).success, true);
  for (const key of ['userId', 'verified', 'callbackUrl', 'returnUrl', 'bankAccount', 'apiKey']) {
    assert.equal(SellerVerificationSessionRequest.safeParse({ ...input, [key]: 'injected' }).success, false);
  }
  const data = { sessionId: '0df6f49f-211d-464b-8d33-9fcdcfb27adb', provider: 'razorpay', kind: 'identity',
    status: 'PENDING', url: 'https://example.com/onboarding', expiresAt: new Date().toISOString() };
  assert.equal(SellerVerificationSessionResponse.safeParse({ success: true, data }).success, true);
  for (const url of ['http://example.com/onboarding', 'https://secret@example.com/onboarding', 'javascript:alert(1)']) {
    assert.equal(SellerVerificationSessionResponse.safeParse({ success: true, data: { ...data, url } }).success, false);
  }
});
test('seller capability responses contain explicit permissions without provider or private identity details', () => {
  const data = { approved: false, accountState: null, canCreateListing: false, canSubmitListing: false, canStartPayoutOnboarding: false, reasons: ['APPROVAL_REQUIRED'] };
  assert.equal(SellerCapabilitiesResponse.safeParse({ success: true, data }).success, true);
  assert.equal(SellerCapabilitiesResponse.safeParse({ success: true, data: { ...data, apiKey: 'private' } }).success, false);
});
