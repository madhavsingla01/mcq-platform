import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { approvedSellerFixture } from '../fixtures/approved-marketplace-seller.mjs';
import { AdminSessionResponse } from '../../contracts/dist/v1/admin.js';
import { MarketplaceReviewQueueResponse, MarketplaceReviewDetailsResponse, MarketplaceReviewDecisionResponse,
  MarketplaceVerificationQueueResponse, MarketplaceCaseResponse, MarketplaceCasesResponse, MarketplaceAuditResponse } from '../../contracts/dist/v1/marketplace.js';
const require = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
const { MongoClient, ObjectId } = require('mongoose').mongo;

test('Marketplace delegates scoped moderation to current Admin memberships and current Auth sessions', { timeout: 60000 }, async t => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const client = await new MongoClient(uri).connect();
  t.after(() => client.close());
  const db = client.db();
  const creator = new ApiClient(), moderator = new ApiClient(), outsider = new ApiClient();
  const [author, reviewer] = await Promise.all([creator.registerTestUser('scoped_creator'), moderator.registerTestUser('scoped_moderator'), outsider.registerTestUser('scoped_outsider')]);
  await approvedSellerFixture(db, new ObjectId(author.userId), new ObjectId(reviewer.userId));
  await outsider.get('/api/v1/admin/session', { expectedStatus: 403 });
  await moderator.get('/api/v1/marketplace/review/queue', { expectedStatus: 403 });
  const customRole = 'marketplace_scope_' + randomUUID().replaceAll('-', '');
  await db.collection('adminroles').insertOne({ slug: customRole, name: 'Scoped marketplace test reviewer', permissions: ['manage_content', '*'] });
  await db.collection('adminmemberships').insertOne({ userId: new ObjectId(reviewer.userId), roleSlugs: [customRole] });
  const session = await moderator.get('/api/v1/admin/session', { expectedStatus: 200 });
  const identity = AdminSessionResponse.parse(session.data).data;
  assert.equal(identity.actorId, reviewer.userId);
  assert.deepEqual(identity.permissions, ['manage_content']);
  assert.deepEqual(Object.keys(session.data.data).sort(), ['actorId', 'permissions']);
  assert.equal(session.headers.get('cache-control'), 'private, no-store');
  MarketplaceReviewQueueResponse.parse((await moderator.get('/api/v1/marketplace/review/queue', { expectedStatus: 200 })).data);
  await moderator.get('/api/v1/marketplace/review/sellers', { expectedStatus: 403 });
  const quiz = await creator.post('/api/v1/quiz/manual', { title: 'Scoped moderator practice', questions: [{
    questionType: 'multiple_choice', questionText: 'Two plus two?', correctAnswer: 'A',
    options: [{ label: 'A', text: 'Four', isCorrect: true }, { label: 'B', text: 'Five' }],
  }] }, { expectedStatus: 201 });
  for (const price of [null, true, false, [], ['0'], {}]) {
    await creator.post('/api/v1/marketplace/listings', { title: 'Malformed price must not create a listing',
      price, currency: 'USD', contents: [{ contentType: 'quiz', contentId: quiz.data.data.quizId }] }, { expectedStatus: 400 });
  }
  const draft = await creator.post('/api/v1/marketplace/listings', { title: 'Scoped reviewer quiz', description: 'Review authorization integration',
    price: 0, currency: 'USD', contents: [{ contentType: 'quiz', contentId: quiz.data.data.quizId }] }, { expectedStatus: 201 });
  const id = draft.data.data.listing.listingId;
  const pending = await creator.post(`/api/v1/marketplace/listings/${id}/transition`, { status: 'pending_review' }, { expectedStatus: 200 });
  await moderator.post(`/api/v1/marketplace/review/${id}`, { decision: 'request_verification', notes: '   ', expectedVersion: pending.data.data.listing.version }, { expectedStatus: 400 });
  const requested = await moderator.post(`/api/v1/marketplace/review/${id}`, {
    decision: 'request_verification', notes: 'Provide a private license statement.', expectedVersion: pending.data.data.listing.version,
  }, { expectedStatus: 200 });
  assert.equal(requested.data.data.listing.status, 'draft');
  assert.equal(requested.data.data.listing.moderationFeedback.decision, 'verification_required');
  const ownerListing = await creator.get(`/api/v1/marketplace/creator/listings/${id}`, { expectedStatus: 200 });
  assert.equal(ownerListing.data.data.listing.moderationFeedback.notes, 'Provide a private license statement.');
  await outsider.get(`/api/v1/marketplace/creator/listings/${id}`, { expectedStatus: 404 });
  await creator.post(`/api/v1/marketplace/listings/${id}/transition`, { status: 'pending_review' }, { expectedStatus: 400 });
  await creator.patch(`/api/v1/marketplace/listings/${id}`, { verificationResponse: 'I own the original material. Private review evidence.',
    moderationFeedback: { decision: 'approved' }, pendingModerationEvents: [] }, { expectedStatus: 200 });
  const resubmitted = await creator.post(`/api/v1/marketplace/listings/${id}/transition`, { status: 'pending_review' }, { expectedStatus: 200 });
  const review = MarketplaceReviewDetailsResponse.parse((await moderator.get(`/api/v1/marketplace/review/${id}`, { expectedStatus: 200 })).data).data.listing;
  assert.equal(review.verificationResponse, 'I own the original material. Private review evidence.');
  assert.equal(review.moderationFeedback.decision, 'verification_required');
  const approved = await moderator.post(`/api/v1/marketplace/review/${id}`, {
    decision: 'approve', expectedVersion: resubmitted.data.data.listing.version,
  }, { expectedStatus: 200 });
  assert.equal(approved.data.data.listing.status, 'published');
  MarketplaceReviewDecisionResponse.parse(approved.data);
  const publicDetails = await outsider.get(`/api/v1/marketplace/listings/${id}`, { expectedStatus: 200 });
  assert.equal(JSON.stringify(publicDetails.data).includes('Private review evidence'), false);
  assert.equal('moderationFeedback' in publicDetails.data.data.listing, false);
  let notices = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await creator.get('/api/v1/social/notifications', { expectedStatus: 200 });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    notices = response.data.data.notifications.filter(item => item.verb === 'marketplace_moderation' && item.metadata.subjectId === id);
    if (notices.length >= 2) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(notices.length, 2, 'persisted decisions must reach the creator through the real Social service');
  assert.deepEqual(notices.map(item => item.metadata.decision).sort(), ['approved','verification_required']);
  assert.ok(notices.every(item => item.actor === null && !('sourceEventId' in item) && !('sourceDigest' in item)));
  const foreignInbox = await outsider.get('/api/v1/social/notifications', { expectedStatus: 200 });
  assert.equal(foreignInbox.data.data.notifications.some(item => item.metadata?.subjectId === id), false);
  const forged = await fetch(outsider.baseUrl + '/api/v1/marketplace/review/queue', {
    headers: { Authorization: 'Bearer ' + outsider.token, 'X-Admin-Permissions': 'manage_content,*', 'X-Admin-Actor': reviewer.userId },
  });
  assert.equal(forged.status, 403); await forged.body.cancel();
  await moderator.get('/api/v1/marketplace/moderation/listings', { expectedStatus: 403 });
  await db.collection('adminroles').updateOne({ slug: customRole }, { $set: { permissions: ['restrict_content'] } });
  await moderator.get('/api/v1/marketplace/review/queue', { expectedStatus: 403 });
  await moderator.get('/api/v1/marketplace/moderation/listings?state=all', { expectedStatus: 200 });
  const restrictionPath = '/api/v1/marketplace/moderation/listings/' + id;
  await creator.post(restrictionPath, { action: 'suspend', category: 'policy', reason: 'Unauthorized', expectedVersion: approved.data.data.listing.version }, { expectedStatus: 403 });
  const suspended = await moderator.post(restrictionPath, { action: 'suspend', category: 'policy', reason: 'Reviewing complaint', expectedVersion: approved.data.data.listing.version }, { expectedStatus: 200 });
  await moderator.post(restrictionPath, { action: 'reinstate', category: 'policy', reason: 'Resolved', expectedVersion: approved.data.data.listing.version }, { expectedStatus: 409 });
  await moderator.post(restrictionPath, { action: 'reinstate', category: 'policy', reason: 'Resolved', expectedVersion: suspended.data.data.listing.version }, { expectedStatus: 200 });
  await db.collection('adminroles').updateOne({ slug: customRole }, { $set: { permissions: ['manage_users'] } });
  await moderator.get('/api/v1/marketplace/review/queue', { expectedStatus: 403 });
  await moderator.get('/api/v1/marketplace/review/sellers', { expectedStatus: 200 });
  await creator.put('/api/v1/marketplace/seller/profile', { accountType: 'organization', organizationName: 'Review Institute' }, { expectedStatus: 200 });
  const organizations = MarketplaceVerificationQueueResponse.parse((await moderator.get('/api/v1/marketplace/review/sellers', { expectedStatus: 200 })).data).data.profiles;
  const current = organizations.find(profile => profile.userId === author.userId);
  assert.ok(current);
  await creator.put('/api/v1/marketplace/seller/profile', { accountType: 'organization', organizationName: 'Changed Review Institute' }, { expectedStatus: 200 });
  await moderator.post(`/api/v1/marketplace/review/sellers/${current.userId}`, { decision: 'verify', expectedVersion: current.version }, { expectedStatus: 409 });
  const refreshed = MarketplaceVerificationQueueResponse.parse((await moderator.get('/api/v1/marketplace/review/sellers', { expectedStatus: 200 })).data).data.profiles.find(profile => profile.userId === current.userId);
  assert.ok(refreshed);
  await moderator.post(`/api/v1/marketplace/review/sellers/${current.userId}`, { decision: 'verify', expectedVersion: refreshed.version }, { expectedStatus: 200 });
  await db.collection('adminmemberships').updateOne({ userId: new ObjectId(reviewer.userId) }, { $set: { roleSlugs: [] } });
  await moderator.get('/api/v1/admin/session', { expectedStatus: 403 });
  await moderator.get('/api/v1/marketplace/review/sellers', { expectedStatus: 403 });
  await db.collection('adminmemberships').updateOne({ userId: new ObjectId(reviewer.userId) }, { $set: { roleSlugs: [customRole] } });
  await db.collection('users').updateOne({ _id: new ObjectId(reviewer.userId) }, { $inc: { tokenVersion: 1 } });
  await moderator.get('/api/v1/admin/session', { expectedStatus: 401 });
  await moderator.get('/api/v1/marketplace/review/sellers', { expectedStatus: 401 });
});

test('Marketplace complaints, appeals and audit views reuse current Admin permissions and preserve the restriction boundary', { timeout: 60000 }, async t => {
  const uri = process.env.MONGO_URI || ''; assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const client = await new MongoClient(uri).connect(); t.after(() => client.close()); const db = client.db();
  const creator = new ApiClient(), reporter = new ApiClient(), moderator = new ApiClient(), guest = new ApiClient();
  const [owner, complainant, reviewer] = await Promise.all([creator.registerTestUser('case_owner'), reporter.registerTestUser('case_reporter'), moderator.registerTestUser('case_moderator')]);
  await approvedSellerFixture(db, new ObjectId(owner.userId), new ObjectId(reviewer.userId));
  const role = 'cases_' + randomUUID().replaceAll('-', '');
  const permissions = ['manage_content', 'manage_reports', 'restrict_content', 'view_audit_logs'];
  await db.collection('adminroles').insertOne({ slug: role, name: 'Case review integration', permissions });
  await db.collection('adminmemberships').insertOne({ userId: new ObjectId(reviewer.userId), roleSlugs: [role] });
  const quiz = await creator.post('/api/v1/quiz/manual', { title: 'Complaint workflow source', questions: [{ questionType: 'multiple_choice', questionText: 'Two plus two?', correctAnswer: 'A',
    options: [{ label: 'A', text: 'Four', isCorrect: true }, { label: 'B', text: 'Five' }] }] }, { expectedStatus: 201 });
  let listing = (await creator.post('/api/v1/marketplace/listings', { title: 'Copyright complaint resource', description: 'Original practice resource', price: 0, currency: 'USD',
    contents: [{ contentType: 'quiz', contentId: quiz.data.data.quizId }] }, { expectedStatus: 201 })).data.data.listing;
  const listingId = listing.listingId;
  await creator.post(`/api/v1/marketplace/listings/${listingId}/transition`, { status: 'pending_review' }, { expectedStatus: 200 });
  await moderator.post(`/api/v1/marketplace/review/${listingId}`, { decision: 'approve' }, { expectedStatus: 200 });
  const complaint = { listingId, category: 'copyright', reason: 'Please investigate the original work attribution', description: 'Original publication reference supplied for private review.' };
  await guest.post('/api/v1/admin/marketplace/reports', complaint, { expectedStatus: 401 });
  await reporter.post('/api/v1/admin/marketplace/reports', { ...complaint, reason: ' ' }, { expectedStatus: 400 });
  await reporter.post('/api/v1/admin/marketplace/reports', { ...complaint, actorId: owner.userId }, { expectedStatus: 400 });
  const submitted = await reporter.post('/api/v1/admin/marketplace/reports', complaint, { expectedStatus: 201 });
  let report = MarketplaceCaseResponse.parse(submitted.data).data.report; const caseId = report.caseId;
  const replay = await reporter.post('/api/v1/admin/marketplace/reports', complaint, { expectedStatus: 200 });
  assert.equal(replay.data.data.report.caseId, caseId); assert.equal(await db.collection('moderationreports').countDocuments({ targetId: listingId }), 1);
  await reporter.get('/api/v1/admin/marketplace/reports', { expectedStatus: 403 });
  await reporter.get(`/api/v1/admin/marketplace/reports/owned?listingId=${listingId}`, { expectedStatus: 404 });
  MarketplaceCasesResponse.parse((await moderator.get('/api/v1/admin/marketplace/reports', { expectedStatus: 200 })).data);
  const decisionPath = `/api/v1/admin/marketplace/reports/${caseId}/decision`;
  await moderator.post(decisionPath, { decision: 'resolve', expectedVersion: report.version, notes: 'No restriction exists yet' }, { expectedStatus: 409 });
  report = (await moderator.post(decisionPath, { decision: 'investigate', expectedVersion: report.version, notes: 'Investigating original material' }, { expectedStatus: 200 })).data.data.report;
  await moderator.post(decisionPath, { decision: 'dismiss', expectedVersion: 0, notes: 'Stale decision' }, { expectedStatus: 409 });
  await moderator.post(`/api/v1/admin/reports/${caseId}/resolve`, { action: 'restricted' }, { expectedStatus: 409 });
  listing = (await creator.get('/api/v1/marketplace/creator/listings/' + listingId, { expectedStatus: 200 })).data.data.listing;
  const restrictionPath = '/api/v1/marketplace/moderation/listings/' + listingId;
  await moderator.post(restrictionPath, { action: 'takedown', expectedVersion: listing.version, category: 'copyright', reason: 'Hold access during rights investigation' }, { expectedStatus: 200 });
  report = (await moderator.post(decisionPath, { decision: 'resolve', expectedVersion: report.version, notes: 'Rights claim under investigation; source preserved' }, { expectedStatus: 200 })).data.data.report;
  assert.equal(report.status, 'action_taken'); assert.equal(report.notificationPending, false);
  let owned = MarketplaceCasesResponse.parse((await creator.get('/api/v1/admin/marketplace/reports/owned?listingId=' + listingId, { expectedStatus: 200 })).data).data.reports.find(item => item.caseId === caseId);
  assert.ok(owned); assert.equal('reporterId' in owned, false); assert.equal('reporterName' in owned, false); assert.equal('marketplaceHistory' in owned, false);
  await reporter.post(`/api/v1/admin/marketplace/reports/${caseId}/appeal`, { expectedVersion: report.version, statement: 'Forged owner appeal' }, { expectedStatus: 404 });
  await creator.post(`/api/v1/admin/marketplace/reports/${caseId}/appeal`, { expectedVersion: report.version, statement: ' ' }, { expectedStatus: 400 });
  report = (await creator.post(`/api/v1/admin/marketplace/reports/${caseId}/appeal`, { expectedVersion: report.version, statement: 'I own the original material. <script>untrusted evidence</script>' }, { expectedStatus: 200 })).data.data.report;
  assert.equal(report.status, 'appealed');
  await creator.post(`/api/v1/admin/marketplace/reports/${caseId}/appeal`, { expectedVersion: report.version, statement: 'Duplicate pending appeal' }, { expectedStatus: 409 });
  await moderator.post(decisionPath, { decision: 'accept_appeal', expectedVersion: report.version, notes: 'Cannot accept while held' }, { expectedStatus: 409 });
  report = (await moderator.post(decisionPath, { decision: 'reject_appeal', expectedVersion: report.version, notes: 'Provide the missing publication rights evidence' }, { expectedStatus: 200 })).data.data.report;
  assert.equal(report.appeals[0].outcome, 'rejected');
  report = (await creator.post(`/api/v1/admin/marketplace/reports/${caseId}/appeal`, { expectedVersion: report.version, statement: 'Additional publication rights evidence provided.' }, { expectedStatus: 200 })).data.data.report;
  const current = (await moderator.get(`/api/v1/marketplace/moderation/cases/${listingId}/context`, { expectedStatus: 200 })).data.data.listing;
  await moderator.post(restrictionPath, { action: 'reinstate', expectedVersion: current.version, category: 'copyright', reason: 'Original publication rights verified' }, { expectedStatus: 200 });
  report = (await moderator.post(decisionPath, { decision: 'accept_appeal', expectedVersion: report.version, notes: 'Additional evidence accepted; restriction lifted' }, { expectedStatus: 200 })).data.data.report;
  assert.equal(report.status, 'closed'); assert.deepEqual(report.appeals.map(item => item.outcome), ['rejected', 'accepted']);
  const audit = MarketplaceAuditResponse.parse((await moderator.get('/api/v1/admin/audit-logs?source=marketplace_cases&limit=100', { expectedStatus: 200 })).data).data.logs.filter(row => row.metadata.caseId === caseId);
  assert.equal(audit.length, 7); assert.ok(audit.some(row => row.action === 'marketplace_report_accept_appeal'));
  const listingAudit = MarketplaceAuditResponse.parse((await moderator.get('/api/v1/admin/audit-logs?source=marketplace', { expectedStatus: 200 })).data).data.logs;
  assert.ok(listingAudit.some(row => row.metadata.caseId === caseId && row.action === 'appeal_accepted'));
  await reporter.get('/api/v1/admin/audit-logs?source=marketplace_cases', { expectedStatus: 403 });
  await moderator.post(`/api/v1/admin/marketplace/reports/${caseId}/notify`, {}, { expectedStatus: 200 });
  assert.ok(await db.collection('quizzes').findOne({ _id: new ObjectId(quiz.data.data.quizId) }));
  assert.equal(await db.collection('moderationreports').countDocuments({ _id: new ObjectId(caseId) }), 1);
  // A direct administrative restriction, without a community complaint, is appealable too.
  const beforeDirect = (await moderator.get(`/api/v1/marketplace/moderation/cases/${listingId}/context`, { expectedStatus: 200 })).data.data.listing;
  const direct = (await moderator.post(restrictionPath, { action: 'suspend', expectedVersion: beforeDirect.version, category: 'policy', reason: 'Direct administrative restriction' }, { expectedStatus: 200 })).data.data.listing;
  const directInput = { listingId, expectedVersion: direct.version, statement: 'Please review this direct restriction.' };
  await reporter.post('/api/v1/admin/marketplace/reports/restriction-appeal', directInput, { expectedStatus: 404 });
  const directAppeal = (await creator.post('/api/v1/admin/marketplace/reports/restriction-appeal', directInput, { expectedStatus: 201 })).data.data.report;
  assert.equal(directAppeal.status, 'appealed');
  assert.equal((await creator.post('/api/v1/admin/marketplace/reports/restriction-appeal', directInput, { expectedStatus: 200 })).data.data.report.caseId, directAppeal.caseId);
  const acceptedEvent = await db.collection('outbox_events').findOne({ eventType: 'marketplace.moderation.v1', 'data.caseId': caseId, 'data.decision': 'appeal_accepted' });
  assert.ok(acceptedEvent);
  const noticeId = acceptedEvent.eventId, notice = { eventId: noticeId, caseId, decision: 'appeal_accepted', notes: acceptedEvent.data.notes };
  const caseNoticePath = `/api/v1/marketplace/moderation/cases/${listingId}/notice`;
  await moderator.post(caseNoticePath, notice, { expectedStatus: 200 });
  await moderator.post(caseNoticePath, notice, { expectedStatus: 200 });
  await moderator.post(caseNoticePath, { ...notice, notes: 'Conflicting replay' }, { expectedStatus: 409 });
  await moderator.post(caseNoticePath, { ...notice, eventId: randomUUID() }, { expectedStatus: 403 });
  assert.equal(await db.collection('outbox_events').countDocuments({ eventId: noticeId }), 1);
  let ownerNotices = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    ownerNotices = (await creator.get('/api/v1/social/notifications', { expectedStatus: 200 })).data.data.notifications;
    if (ownerNotices.some(item => item.metadata?.decision === 'appeal_accepted')) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(ownerNotices.some(item => item.metadata?.decision === 'appeal_accepted'));
  assert.ok(ownerNotices.filter(item => item.metadata?.decision?.startsWith('appeal_')).every(item => item.actor === null));
  await db.collection('adminroles').updateOne({ slug: role }, { $set: { permissions: ['restrict_content'] } });
  await moderator.get('/api/v1/admin/marketplace/reports', { expectedStatus: 403 });
  await moderator.post(`/api/v1/marketplace/moderation/cases/${listingId}/notice`, { eventId: randomUUID(), caseId, decision: 'report_resolved', notes: 'Forged report scope' }, { expectedStatus: 403 });
});
