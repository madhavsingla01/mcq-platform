import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketplaceCatalogResponse, MarketplaceCheckoutResponse, MarketplaceOrderRequest, MarketplaceEntitlementsResponse } from '../v1/marketplace.js';
import { SpreadsheetPageResponse, SpreadsheetViewJob } from '../v1/media.js';
import { MarketplaceReviewDecisionRequest, MarketplaceVerificationDecisionRequest } from '../v1/marketplace.js';
import { AdminSessionResponse } from '../v1/admin.js';
import { MarketplaceModerationEvent, MarketplaceCommerceEvent, MarketplaceNotificationEvent, MarketplaceRestrictionRequest } from '../v1/marketplace.js';
import { MarketplaceComplaintInput, MarketplaceAppealInput, MarketplaceCaseDecisionInput, MarketplaceCaseNoticeInput } from '../v1/marketplace.js';

const listingId = '0123456789abcdef01234567';
const item = { listingId, title: 'Resource', price: 0, currency: 'USD' };
const pagination = { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false };

test('commerce notification contracts preserve operational scope and exclude credentials and other identities', () => {
  const event = { eventId: '01234567-89ab-4def-8123-456789abcdef', eventType: 'marketplace.commerce.v1',
    producer: 'marketplace-service', version: '1.0.0', timestamp: new Date().toISOString(), data: {
      recipientId: listingId, role: 'buyer', orderId: listingId, listingId, title: 'Study pack',
      decision: 'payment_verified', amountMinor: 999, currency: 'USD', mode: 'test',
    } };
  assert.equal(MarketplaceCommerceEvent.safeParse(event).success, true);
  assert.equal(MarketplaceNotificationEvent.safeParse(event).success, true);
  for (const change of [{ mode: 'live' }, { role: 'admin' }, { decision: 'client_paid' }, { amountMinor: -1 },
    { amountMinor: 1.1 }, { currency: 'INVALID' }, { orderId: '../private' }, { buyerEmail: 'private@example.com' },
    { accessToken: 'secret' }, { url: 'https://example.invalid' }, { title: 'x'.repeat(201) }]) {
    assert.equal(MarketplaceCommerceEvent.safeParse({ ...event, data: { ...event.data, ...change } }).success, false);
  }
});

test('public marketplace contracts reject internal persistence identifiers', () => {
  assert.equal(MarketplaceCatalogResponse.safeParse({ success: true, data: { items: [item], pagination } }).success, true);
  for (const key of ['quizId', 'sellerId', 'contentRef', 'contents', 'sourcePath', 'status', 'moderationFeedback', 'verificationResponse', 'restriction']) {
    assert.equal(MarketplaceCatalogResponse.safeParse({ success: true, data: { items: [{ ...item, [key]: 'private' }], pagination } }).success, false);
  }
});

test('restriction decisions require current versions and an explicit bounded reason', () => {
  const decision = { action: 'takedown', expectedVersion: 4, category: 'copyright', reason: 'Rights investigation' };
  assert.equal(MarketplaceRestrictionRequest.safeParse(decision).success, true);
  for (const change of [{ expectedVersion: undefined }, { expectedVersion: '4' }, { action: 'publish' }, { reason: '  ' },
    { reason: 'x'.repeat(501) }, { category: 'arbitrary' }, { actorId: listingId }]) {
    assert.equal(MarketplaceRestrictionRequest.safeParse({ ...decision, ...change }).success, false);
  }
});

test('complaints and appeals accept only bounded claims and versioned decisions', () => {
  const complaint = { listingId, category: 'copyright', reason: 'Please investigate attribution' };
  assert.equal(MarketplaceComplaintInput.safeParse(complaint).success, true);
  for (const change of [{ listingId: '../source' }, { reason: ' ' }, { reason: 'x'.repeat(501) }, { description: 'x'.repeat(2001) }, { actorId: listingId }])
    assert.equal(MarketplaceComplaintInput.safeParse({ ...complaint, ...change }).success, false);
  assert.equal(MarketplaceAppealInput.safeParse({ expectedVersion: 2, statement: 'Original evidence' }).success, true);
  assert.equal(MarketplaceAppealInput.safeParse({ statement: 'Original evidence' }).success, false);
  assert.equal(MarketplaceCaseDecisionInput.safeParse({ decision: 'accept_appeal', expectedVersion: 2, notes: 'Evidence accepted' }).success, true);
  assert.equal(MarketplaceCaseDecisionInput.safeParse({ decision: 'takedown', expectedVersion: 2, notes: 'Bypass restriction permission' }).success, false);
  assert.equal(MarketplaceCaseNoticeInput.safeParse({ eventId: '01234567-89ab-4def-8123-456789abcdef', caseId: listingId, decision: 'appeal_rejected', notes: 'Additional evidence required' }).success, true);
});

test('purchase inputs cannot supply authoritative price or payment state', () => {
  assert.deepEqual(MarketplaceOrderRequest.parse({ listingId, price: 0, currency: 'USD', status: 'completed' }), { listingId });
  assert.equal(MarketplaceCheckoutResponse.safeParse({ success: true, data: { checkout: {
    status: 'succeeded', entitlementId: listingId,
  } } }).success, false, 'checkout creation never represents verified instant access');
});

test('library contracts retain explicit expiration/revocation and nullable unavailable resources', () => {
  const response = MarketplaceEntitlementsResponse.parse({ success: true, data: { pagination,
    entitlements: [{ entitlementId: listingId, listingId, status: 'revoked', validUntil: null, listing: null }],
  } });
  assert.equal(response.data.entitlements[0]?.status, 'revoked');
});

test('spreadsheet boundaries reject unbounded cells and traversal identifiers', () => {
  assert.equal(SpreadsheetViewJob.safeParse({ assetId: '../source', filename: 'test.csv', fileHash: 'a'.repeat(64) }).success, false);
  const data = { assetId: '01234567-89ab-4def-8123-456789abcdef', name: 'test.csv', sheet: 0, page: 0, columnPage: 0,
    sheets: [], totalRows: 1, totalColumns: 1, headers: ['Column'], rows: [['x'.repeat(513)]],
    rowLimit: 50, columnLimit: 20, rowCap: 10000, cellLimit: 512, limited: true };
  assert.equal(SpreadsheetPageResponse.safeParse({ success: true, data }).success, false);
  assert.equal(SpreadsheetPageResponse.safeParse({ success: true, data: { ...data, rows: [['one', 'extra']] } }).success, false);
});

test('moderation contracts bound decisions, notes, identity and optimistic versions', () => {
  assert.deepEqual(MarketplaceReviewDecisionRequest.parse({ decision: 'approve' }), { decision: 'approve', notes: '' });
  for (const payload of [{decision:'publish'}, {decision:'approve',expectedVersion:-1},
    {decision:'approve',expectedVersion:'4'}, {decision:'approve',notes:'x'.repeat(501)}, {decision:'approve',permissions:['*']}]) {
    assert.equal(MarketplaceReviewDecisionRequest.safeParse(payload).success, false);
  }
  assert.equal(MarketplaceVerificationDecisionRequest.safeParse({decision:'verify',expectedVersion:4}).success, true);
  assert.equal(MarketplaceVerificationDecisionRequest.safeParse({decision:'approve'}).success, false);
  assert.equal(AdminSessionResponse.safeParse({success:true,data:{actorId:listingId,permissions:['manage_content']}}).success, true);
  assert.equal(AdminSessionResponse.safeParse({success:true,data:{actorId:'someone',permissions:['manage_content']}}).success, false);
  assert.equal(MarketplaceReviewDecisionRequest.safeParse({decision:'request_verification',notes:'   '}).success,false);
  assert.equal(MarketplaceReviewDecisionRequest.safeParse({decision:'request_verification',notes:'Provide a rights statement.'}).success,true);
});

test('moderation delivery contracts reject cross-scope events and unbounded private feedback',()=>{
  const message={eventId:'01234567-89ab-4def-8123-456789abcdef',eventType:'marketplace.moderation.v1',producer:'marketplace-service',version:'1.0.0',timestamp:new Date().toISOString(),
    data:{recipientId:listingId,actorId:listingId,subjectId:listingId,subjectType:'listing',title:'Resource',decision:'verification_required',notes:'Provide a rights statement.'}};
  assert.equal(MarketplaceModerationEvent.safeParse(message).success,true);
  for(const change of [{producer:'social-service'},{eventType:'quiz.social_engagement.v1'},{data:{...message.data,recipientId:'someone'}},
    {data:{...message.data,notes:'x'.repeat(501)}},{data:{...message.data,url:'https://example.com'}}]){
    assert.equal(MarketplaceModerationEvent.safeParse({...message,...change}).success,false);
  }
});
