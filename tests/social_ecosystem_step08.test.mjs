import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.PORT = '5015';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.CORS_ALLOWED_ORIGINS = process.env.CLIENT_URL;
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/social-step08-test';
process.env.JWT_SECRET = 'social-step08-test-secret-at-least-32-bytes-long';
process.env.MAX_FILE_SIZE_GUEST = '20480';
process.env.MAX_FILE_SIZE_AUTH = '10485760';
process.env.MAX_IMPORT_ROWS = '10000';
process.env.CACHE_DEFAULT_TTL_MS = '30000';

const mongoose = (await import('../packages/social-core/node_modules/mongoose/index.js')).default;
const { socialServiceForPath } = await import('../services/api-gateway/dist/social-routing.js');
const Block = (await import('../packages/social-core/src/models/Block.model.js')).default;
const Report = (await import('../packages/social-core/src/models/Report.model.js')).default;
const QuizComment = (await import('../packages/social-core/src/models/QuizComment.model.js')).default;
const {
  isBlockedBetween,
  getBlockedUserIds,
  canViewPrivateDetails,
} = await import('../packages/social-core/src/controllers/social.controller.js');
const {
  isPublicQuiz,
  publicQuizFilter,
} = await import('../packages/social-core/src/services/social/activity.service.js');
const { buildCommentTree } = await import('../packages/social-core/src/services/social/commentTree.js');
const {
  appendCommentReply,
  countCommentTree,
  getCommentAncestorIds,
  updateCommentTree,
} = await import('../apps/desktop-web/src/utils/commentTree.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

describe('STEP 08: Social Platform, Profiles, Feeds & Comments — Invariant Verification', () => {

  // --- SUITE 1: Gateway Social Domain Routing ---
  describe('Gateway Routing & Dispatch Invariants', () => {
    test('Gateway routes blocks, reports, and block toggle to feedProfile microservice', () => {
      assert.equal(socialServiceForPath('/blocks'), 'feedProfile');
      assert.equal(socialServiceForPath('/reports'), 'feedProfile');
      assert.equal(socialServiceForPath('/users/alex/block'), 'feedProfile');
      assert.equal(socialServiceForPath('/users/sarah_99/block'), 'feedProfile');
      assert.equal(socialServiceForPath('/users/dev_user/follow'), 'feedProfile');
      assert.equal(socialServiceForPath('/users/dev_user/quizzes'), 'feedProfile');
    });

    test('Gateway routes comment and interaction endpoints to correct microservices', () => {
      assert.equal(socialServiceForPath('/quizzes/507f1f77bcf86cd799439011/comments'), 'comments');
      assert.equal(socialServiceForPath('/comments/507f1f77bcf86cd799439011'), 'comments');
      assert.equal(socialServiceForPath('/comments/507f1f77bcf86cd799439011/like'), 'comments');
      assert.equal(socialServiceForPath('/quizzes/507f1f77bcf86cd799439011/like'), 'interactions');
      assert.equal(socialServiceForPath('/bookmarks'), 'interactions');
    });
  });

  // --- SUITE 2: Block & Report Models Schema Invariants ---
  describe('Block and Report Model Schemas', () => {
    test('Block schema defines blocker, blocked, and compound unique indexes', () => {
      const paths = Block.schema.paths;
      assert.ok(paths.blocker, 'Block schema must have blocker path');
      assert.ok(paths.blocked, 'Block schema must have blocked path');
      assert.ok(paths.createdAt, 'Block schema must have createdAt path');

      const indexes = Block.schema.indexes();
      const hasUniqueCompound = indexes.some(
        ([idx, opt]) => idx.blocker === 1 && idx.blocked === 1 && opt?.unique === true
      );
      assert.ok(hasUniqueCompound, 'Block must have unique compound index on { blocker: 1, blocked: 1 }');

      const hasReverseIndex = indexes.some(
        ([idx]) => idx.blocked === 1 && idx.blocker === 1
      );
      assert.ok(hasReverseIndex, 'Block must have secondary index on { blocked: 1, blocker: 1 }');
    });

    test('Report schema defines required moderation fields and targetType validation', () => {
      const paths = Report.schema.paths;
      assert.ok(paths.reporterId, 'Report schema must have reporterId');
      assert.ok(paths.targetType, 'Report schema must have targetType');
      assert.ok(paths.targetId, 'Report schema must have targetId');
      assert.ok(paths.reason, 'Report schema must have reason');
      assert.ok(paths.status, 'Report schema must have status');

      const targetTypeEnum = paths.targetType.enumValues;
      assert.ok(targetTypeEnum.includes('user'));
      assert.ok(targetTypeEnum.includes('quiz'));
      assert.ok(targetTypeEnum.includes('comment'));
    });
  });

  // --- SUITE 3: Bidirectional Blocking Logic & Helpers ---
  describe('Blocking Logic and Filtering Invariants', () => {
    test('isBlockedBetween returns false for self or missing arguments', async () => {
      assert.equal(await isBlockedBetween('507f1f77bcf86cd799439011', '507f1f77bcf86cd799439011'), false);
      assert.equal(await isBlockedBetween(null, '507f1f77bcf86cd799439011'), false);
      assert.equal(await isBlockedBetween('507f1f77bcf86cd799439011', null), false);
    });

    test('getBlockedUserIds returns empty list for null/undefined user', async () => {
      const res = await getBlockedUserIds(null);
      assert.deepEqual(res, []);
    });
  });

  // --- SUITE 4: Comment Tree & Threaded Discussion Integrity ---
  describe('Comment Tree Architecture & Tombstones', () => {
    test('buildCommentTree structures nested replies under parent nodes up to depth', () => {
      const rootComment = { _id: 'c1', body: 'Root comment', replies: [] };
      const reply1 = { _id: 'c2', parentComment: 'c1', body: 'Reply 1' };
      const reply2 = { _id: 'c3', parentComment: 'c2', body: 'Nested reply 2' };

      const tree = buildCommentTree([rootComment], [reply1, reply2]);
      assert.equal(tree.length, 1);
      assert.equal(tree[0]._id, 'c1');
      assert.equal(tree[0].replies.length, 1);
      assert.equal(tree[0].replies[0]._id, 'c2');
      assert.equal(tree[0].replies[0].replies.length, 1);
      assert.equal(tree[0].replies[0].replies[0]._id, 'c3');
    });

    test('Soft-deleted comments preserve tombstone context for thread continuity', () => {
      const comments = [{
        _id: 'c1',
        body: 'Root discussion',
        status: 'active',
        replies: [
          {
            _id: 'c2',
            parentComment: 'c1',
            body: 'Interesting question',
            status: 'active',
            replies: [
              { _id: 'c3', parentComment: 'c2', body: 'Here is the answer', status: 'active', replies: [] }
            ]
          }
        ]
      }];

      // Simulate soft-deletion of c2
      const updated = updateCommentTree(comments, 'c2', (comment) => ({
        ...comment,
        body: 'Comment is deleted',
        status: 'deleted',
        likes: [],
        likeCount: 0,
      }));

      assert.equal(updated[0].replies[0].status, 'deleted');
      assert.equal(updated[0].replies[0].body, 'Comment is deleted');
      // Subtree replies remain intact and reachable!
      assert.equal(updated[0].replies[0].replies.length, 1);
      assert.equal(updated[0].replies[0].replies[0]._id, 'c3');
      assert.equal(countCommentTree(updated), 3);
    });

    test('getCommentAncestorIds identifies full thread hierarchy for deep linking and auto-expansion', () => {
      const comments = [{
        _id: 'c1',
        replies: [{
          _id: 'c2',
          replies: [{
            _id: 'c3',
            replies: []
          }]
        }]
      }];

      const ancestors = getCommentAncestorIds(comments, 'c3');
      assert.deepEqual(ancestors, ['c1', 'c2']);
    });
  });

  // --- SUITE 5: Privacy, Sealing & Visibility Rules ---
  describe('Content Sealing & Privacy Invariants', () => {
    test('publicQuizFilter strictly rejects non-public or private content', () => {
      assert.deepEqual(publicQuizFilter.visibility, { $ne: 'private' });
      assert.deepEqual(publicQuizFilter.isRestricted, { $ne: true });
      assert.deepEqual(publicQuizFilter.accessType, { $ne: 'invite_only' });
      assert.deepEqual(publicQuizFilter.$or, [{ visibility: 'public' }, { isPublic: true }]);
    });

    test('isPublicQuiz accurately validates visibility flags', () => {
      assert.equal(isPublicQuiz({ visibility: 'public', isPublic: true }), true);
      assert.equal(isPublicQuiz({ visibility: 'private', isPublic: false }), false);
      assert.equal(isPublicQuiz({ visibility: 'public', metadata: { savedAsDraft: true } }), false);
      assert.equal(isPublicQuiz({ visibility: 'public', isRestricted: true }), false);
      assert.equal(isPublicQuiz(null), false);
    });

    test('canViewPrivateDetails enforces viewer relationships', async t => {
      let blocked = false;
      t.mock.method(Block, 'exists', () => ({ session: async () => blocked ? { _id: new mongoose.Types.ObjectId() } : null }));
      const publicUser = { _id: new mongoose.Types.ObjectId(), isPrivate: false, isProfilePublic: true };
      assert.equal(await canViewPrivateDetails(publicUser, null), true);

      const privateUser = { _id: new mongoose.Types.ObjectId(), isPrivate: true, isProfilePublic: false };
      // Anonymous viewer cannot see private profile details
      assert.equal(await canViewPrivateDetails(privateUser, null), false);

      // Owner can always see their own private profile
      assert.equal(await canViewPrivateDetails(privateUser, { _id: privateUser._id }), true);

      // Admin can view private details
      const admin = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
      assert.equal(await canViewPrivateDetails(privateUser, admin), true);
      blocked = true;
      assert.equal(await canViewPrivateDetails(privateUser, admin), false);
    });

    test('Social feed controller projection NEVER includes quiz secrets', () => {
      const socialControllerCode = fs.readFileSync(
        path.join(root, 'packages/social-core/src/controllers/social.controller.js'),
        'utf8'
      );
      // Verify QUIZ_FEED_SELECT projection excludes answers, explanations, secret keys
      assert.match(socialControllerCode, /const QUIZ_FEED_SELECT =/);
      const match = socialControllerCode.match(/const QUIZ_FEED_SELECT =\s*'([^']+)'/);
      assert.ok(match, 'QUIZ_FEED_SELECT should be defined');
      const projection = match[1];
      assert.ok(!projection.includes('correctAnswer'), 'QUIZ_FEED_SELECT must NOT include correctAnswer');
      assert.ok(!projection.includes('explanation'), 'QUIZ_FEED_SELECT must NOT include explanation');
      assert.ok(!projection.includes('answerKey'), 'QUIZ_FEED_SELECT must NOT include answerKey');
    });

    test('Comment like and unlike mutations use atomic MongoDB update operators', () => {
      const socialControllerCode = fs.readFileSync(
        path.join(root, 'packages/social-core/src/controllers/social.controller.js'),
        'utf8'
      );
      // Like comment must use $addToSet and $inc to prevent race condition duplicates
      assert.match(socialControllerCode, /\$addToSet:\s*\{\s*likes:\s*userId\s*\},\s*\$inc:\s*\{\s*likeCount:\s*1\s*\}/);
      // Unlike comment must use $pull and $inc to prevent negative count underflows
      assert.match(socialControllerCode, /\$pull:\s*\{\s*likes:\s*userId\s*\},\s*\$inc:\s*\{\s*likeCount:\s*-1\s*\}/);
    });

    test('Profile controller supports creator challenge separation and author statistics', () => {
      const profileControllerCode = fs.readFileSync(
        path.join(root, 'packages/social-core/src/controllers/profile.controller.js'),
        'utf8'
      );
      assert.match(profileControllerCode, /filter\.isChallenge\s*=\s*true/);
      assert.match(profileControllerCode, /filter\.isChallenge\s*=\s*\{\s*\$ne:\s*true\s*\}/);
      assert.match(profileControllerCode, /challengesHostedCount/);
      assert.match(profileControllerCode, /challengesParticipatedCount/);
      assert.match(profileControllerCode, /totalLikesReceived/);
    });

    test('Reciprocal block check enforces 403 profile unavailability', () => {
      const profileControllerCode = fs.readFileSync(
        path.join(root, 'packages/social-core/src/controllers/profile.controller.js'),
        'utf8'
      );
      assert.match(profileControllerCode, /isBlockedBy/);
      assert.match(profileControllerCode, /status\(403\)/);
      assert.match(profileControllerCode, /This profile is unavailable/);
    });
  });

  // --- SUITE 6: Frontend API Service & Component Contracts ---
  describe('Frontend Integration Contracts', () => {
    test('SocialService exposes blockUser, unblockUser, getBlockedUsers, reportContent', () => {
      const code = fs.readFileSync(
        path.join(root, 'apps/desktop-web/src/services/social.service.js'),
        'utf8'
      );
      assert.match(code, /blockUser:\s*async\s*\(/);
      assert.match(code, /unblockUser:\s*async\s*\(/);
      assert.match(code, /getBlockedUsers:\s*async\s*\(/);
      assert.match(code, /reportContent:\s*async\s*\(/);
      assert.match(code, /\/social\/users\/\$\{username\}\/block/);
      assert.match(code, /\/social\/blocks/);
      assert.match(code, /\/social\/reports/);
    });

    test('CommentsSection.jsx contains Flag report action and reporting handler', () => {
      const code = fs.readFileSync(
        path.join(root, 'apps/desktop-web/src/components/quiz/CommentsSection.jsx'),
        'utf8'
      );
      assert.match(code, /import\s*\{[^}]*Flag[^}]*\}\s*from\s*'lucide-react'/);
      assert.match(code, /onReport/);
      assert.match(code, /handleReport/);
      assert.match(code, /\/social\/reports/);
    });

    test('PublicProfile.jsx contains the block and unblock actions', () => {
      const code = fs.readFileSync(
        path.join(root, 'apps/desktop-web/src/pages/Profile/PublicProfile.jsx'),
        'utf8'
      );
      assert.match(code, /import\s*\{[^}]*Ban[^}]*\}\s*from\s*'lucide-react'/);
      assert.match(code, /SocialService\.blockUser/);
      assert.match(code, /SocialService\.unblockUser/);
      assert.match(code, /handleToggleBlock/);
    });
  });

});
