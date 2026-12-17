import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { ApiClient } from '../e2e/helpers/api-client.js';

const authRequire = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
const webRequire = createRequire(new URL('../../apps/desktop-web/package.json', import.meta.url));
const jwt = authRequire('jsonwebtoken');
const { MongoClient, ObjectId } = authRequire('mongoose').mongo;
const { io } = webRequire('socket.io-client');
const authPath = '/api/v1/auth';
const status = (response, expected) => assert.equal(response.status, expected, JSON.stringify(response.data));

test('Step 03 identity and privacy controls through the gateway and direct services', async t => {
  assert.match(process.env.MONGO_URI || '', /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(process.env.MONGO_URI).connect();
  t.after(() => mongo.close());
  const db = mongo.db();
  const client = new ApiClient();
  const user = await client.registerTestUser('identity');
  const userId = new ObjectId(user.userId);
  const users = db.collection('users');

  await t.test('profile images are uploaded, read, replaced, and removed through the gateway', async () => {
    const sharp = createRequire(new URL('../../services/media-service/package.json', import.meta.url))('sharp');
    const bytes = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#ff4500' } }).png().toBuffer();
    const publicProfile = new ApiClient();
    async function upload(purpose) {
      const form = new FormData();
      form.append('image', new Blob([bytes], { type: 'image/png' }), 'profile.png');
      form.append('purpose', purpose);
      const response = await fetch(client.baseUrl + '/api/v1/media/images', {
        method: 'POST', body: form,
        headers: { Cookie: client._buildCookieHeader(), 'x-csrf-token': client.getCookie('csrfToken') },
      });
      const body = await response.json();
      assert.equal(response.status, 201, JSON.stringify(body));
      return body.data.asset.url;
    }
    for (const [field, purpose] of [['avatar', 'profile-avatar'], ['banner', 'profile-banner']]) {
      const firstImage = await upload(purpose);
      const replacement = await upload(purpose);
      assert.notEqual(firstImage, replacement);
      for (const imageUrl of [firstImage, replacement]) {
        status(await client.post(`${authPath}/me/${field}`, { imageUrl }), 200);
        const profile = await publicProfile.get(`/api/v1/social/profile/${user.username}`);
        status(profile, 200);
        assert.equal(profile.data.data.profile[field], imageUrl);
      }
    }
    status(await client.patch(`${authPath}/me`, { avatar: '' }), 200);
    status(await client.delete(`${authPath}/me/banner`), 200);
    const cleared = await client.get(`${authPath}/me`);
    status(cleared, 200);
    assert.equal(cleared.data.data.user.avatar, '');
    assert.equal(cleared.data.data.user.banner, '');
  });

  await t.test('follow and block relationships support their lifecycle through the gateway', async () => {
    const viewer = new ApiClient();
    const other = await viewer.registerTestUser('relationships');
    const otherId = new ObjectId(other.userId);
    const relationship = `/api/v1/social/users/${other.username}`;
    const follows = db.collection('follows');
    const edge = { follower: userId, following: otherId };
    status(await viewer.patch(`${authPath}/me`, { isPrivate: true, bio: 'Private relationship details' }), 200);
    const before = await client.get(`/api/v1/users/${other.username}`); status(before, 200);
    assert.equal(before.data.data.profile.bio, '');
    status(await new ApiClient().get(`${relationship}/access`), 401);
    const policy = await client.get(`${relationship}/access`); status(policy, 200);
    assert.equal(policy.data.data.actorId, user.userId); assert.equal(policy.data.data.targetId, other.userId);
    assert.equal(policy.data.data.canViewDetails, false); assert.match(policy.headers.get('cache-control'), /no-store/);
    status(await client.post(`${relationship}/follow`, {}), 200);
    const after = await client.get(`/api/v1/users/${other.username}`); status(after, 200);
    assert.equal(after.data.data.profile.bio, 'Private relationship details');
    const unfollowed = await client.delete(`/api/v1/users/${other.username}/follow`); status(unfollowed, 200);
    assert.equal(unfollowed.data.data.profile.bio, '');
    assert.equal(await follows.countDocuments(edge), 0);
    status(await client.post(`/api/v1/users/${other.username}/follow`, {}), 200);
    status(await client.get(`${relationship}/followers`), 200);
    assert.equal(await follows.countDocuments(edge), 1);
    status(await client.post(`${relationship}/block`, {}), 200);
    assert.equal(await follows.countDocuments(edge), 0);
    status(await viewer.get(`/api/v1/social/profile/${user.username}`), 403);
    status(await viewer.get(`/api/v1/users/${user.username}`), 403);
    for (const path of [`/api/v1/users/${other.username}/follow`, `${relationship}/follow`]) status(await client.post(path, {}), 403);
    status(await viewer.post(`/api/v1/users/${user.username}/follow`, {}), 403);
    const blockedUnfollow = await client.delete(`/api/v1/users/${other.username}/follow`); status(blockedUnfollow, 200);
    assert.equal(blockedUnfollow.data.data.profile.bio, '');
    const direct = await fetch(process.env.AUTH_SERVICE_URL + `/api/v1/users/${other.username}/follow`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + client.token },
    });
    assert.equal(direct.status, 403, JSON.stringify(await direct.json()));
    await follows.insertOne({ ...edge }); // Keep the pair filter free of the inserted fixture's generated _id.
    status(await client.get(`/api/v1/users/${other.username}/quizzes`), 403);
    status(await client.get(`/api/v1/users/${other.username}/followers`), 403);
    status(await client.get(`/api/v1/users/${other.username}/following`), 403);
    const blockedProfile = await client.get(`/api/v1/users/${other.username}`); status(blockedProfile, 200);
    assert.equal(blockedProfile.data.data.profile.isBlocked, true); assert.equal(blockedProfile.data.data.profile.bio, '');
    assert.equal(blockedProfile.data.data.profile.isFollowing, false);
    await follows.deleteOne(edge);
    const blocks = await client.get('/api/v1/social/blocks');
    status(blocks, 200);
    assert.match(blocks.headers.get('cache-control'), /no-store/);
    const blockedEntry = blocks.data.data.users.find(blocked => blocked._id === other.userId);
    assert.equal(blockedEntry?.username, other.username);
    assert.equal(blockedEntry.bio, undefined);
    const otherBlocks = await viewer.get('/api/v1/social/blocks');
    status(otherBlocks, 200);
    assert.equal(otherBlocks.data.data.users.some(blocked => blocked._id === user.userId), false);
    status(await new ApiClient().get('/api/v1/social/blocks'), 401);
    status(await client.delete(`/api/v1/social/users/${other.userId}/block`), 200);
    const unblocked = await client.get('/api/v1/social/blocks');
    assert.equal(unblocked.data.data.users.some(blocked => blocked._id === other.userId), false);
    status(await client.post(`${relationship}/follow`, {}), 200);
    const alias = await client.post(`/api/v1/users/${other.username}/follow`, {}); status(alias, 200);
    assert.equal(alias.data.data.profile.isFollowing, true); assert.equal(alias.data.data.profile.isPrivate, true);
    assert.equal(await follows.countDocuments(edge), 1);
    status(await client.delete(`/api/v1/users/${other.username}/follow`), 200);
    assert.equal(await follows.countDocuments(edge), 0);
  });

  await t.test('unavailable profiles reject new access while old relationships remain removable', async () => {
    const targetClient = new ApiClient();
    const target = await targetClient.registerTestUser('unavailable_relationships');
    const targetId = new ObjectId(target.userId);
    const social = `/api/v1/social/users/${target.userId}`;
    const alias = `/api/v1/users/${target.userId}`;
    const follows = db.collection('follows');
    const blocks = db.collection('blocks');
    const edge = { follower: userId, following: targetId };
    await users.updateOne({ _id: targetId }, { $set: { bio: 'Unavailable private information', isPrivate: true } });
    for (const availability of [{ isActive: false }, { isSuspended: true }, { isDeleted: true }]) {
      await follows.insertOne({ ...edge });
      await blocks.insertOne({ blocker: userId, blocked: targetId });
      await users.updateOne({ _id: targetId }, { $set: availability });
      for (const path of [alias, `${social}/access`]) status(await client.get(path), 404);
      for (const path of [`${alias}/follow`, `${social}/follow`]) status(await client.post(path, {}), 404);
      const removed = await client.delete(`${alias}/follow`); status(removed, 200);
      assert.equal(removed.data.data.profile.bio, '');
      assert.equal(removed.data.data.profile.isFollowing, false);
      assert.equal(await follows.countDocuments(edge), 0);
      status(await client.delete(`${social}/block`), 200);
      assert.equal(await blocks.countDocuments({ blocker: userId, blocked: targetId }), 0);
      await users.updateOne({ _id: targetId }, { $set: { isActive: true, isSuspended: false, isDeleted: false } });
    }
  });

  await t.test('relationship lists apply privacy to every entry through both route families', async () => {
    const account = new ApiClient(), hub = new ApiClient();
    const [entry, owner] = await Promise.all([
      account.registerTestUser('list_private_entry'), hub.registerTestUser('list_public_owner'),
    ]);
    const secretBio = 'Only an authorized follower should see this bio';
    status(await account.patch(`${authPath}/me`, { isPrivate: true, bio: secretBio }), 200);
    status(await account.post(`/api/v1/social/users/${owner.username}/follow`, {}), 200);
    status(await hub.post(`/api/v1/social/users/${entry.username}/follow`, {}), 200);
    const routes = ['/api/v1/users', '/api/v1/social/users'].flatMap(root =>
      ['followers', 'following'].map(direction => `${root}/${owner.username}/${direction}`));
    const member = async (viewer, path) => {
      const response = await viewer.get(path);
      status(response, 200);
      assert.match(response.headers.get('cache-control'), /no-store/);
      return response.data.data.users.find(item => item._id === entry.userId);
    };
    for (const path of routes) {
      assert.equal((await member(new ApiClient(), path))?.bio, '');
      assert.equal((await member(client, path))?.bio, '');
      assert.equal((await member(hub, path))?.bio, secretBio);
    }

    status(await client.post(`/api/v1/social/users/${entry.username}/follow`, {}), 200);
    for (const path of routes) assert.equal((await member(client, path))?.bio, secretBio);
    status(await account.post(`/api/v1/social/users/${user.username}/block`, {}), 200);
    const staleEdge = { follower: userId, following: new ObjectId(entry.userId) };
    await db.collection('follows').insertOne({ ...staleEdge });
    for (const path of routes) assert.equal(await member(client, path), undefined);
    await db.collection('follows').deleteOne(staleEdge);
  });

  await t.test('AI integration boundary authenticates through Auth Service and exposes no connectors', async () => {
    const guest = new ApiClient(process.env.GATEWAY_URL);
    status(await guest.get('/api/v1/ai/status'), 401);

    const aiUser = new ApiClient(process.env.GATEWAY_URL);
    const registered = await aiUser.registerTestUser('aiintegration');
    const response = await aiUser.get('/api/v1/ai/status');
    status(response, 200);
    assert.equal(response.data.data.enabled, false);
    assert.deepEqual(response.data.data.connectors, []);
    assert.equal(response.data.data.requestedBy, registered.userId);
  });

  await t.test('login supports username and cookie boundaries reject unsafe origins', async () => {
    const body = { identifier: user.username, password: user.password };
    for (const url of [process.env.GATEWAY_URL, process.env.AUTH_SERVICE_URL]) {
      const response = await fetch(url + authPath + '/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 403);
    }
    const signedIn = await client.post(authPath + '/login', body);
    status(signedIn, 200);
    assert.match(signedIn.headers.getSetCookie().find(cookie => cookie.startsWith('accessToken=')), /HttpOnly/i);
    assert.equal(signedIn.data.data.user.password, undefined);
    assert.equal(signedIn.data.data.user.refreshToken, undefined);
    const wrong = await client.post(authPath + '/login', { ...body, password: 'wrong password' });
    const absent = await client.post(authPath + '/login', { ...body, identifier: 'no-such-security-test-user' });
    status(wrong, 401);
    status(absent, 401);
    assert.equal(wrong.data.message, absent.data.message);
    status(await client.post(authPath + '/register', {
      name: 'Long UTF password', username: 'long_utf_password',
      email: 'long-utf-password@example.test', password: '🔑'.repeat(19),
      termsAccepted: true, privacyAccepted: true,
    }), 400);
  });

  await t.test('legacy refresh migrates once and concurrent replay loses without clearing cookies', async () => {
    const previous = client.getCookie('refreshToken');
    await users.updateOne({ _id: userId }, { $set: { refreshToken: previous } });
    const csrf = client.getCookie('csrfToken');
    const headers = { Cookie: `refreshToken=${previous}; csrfToken=${csrf}`, 'x-csrf-token': csrf };
    const refresh = () => fetch(process.env.GATEWAY_URL + authPath + '/refresh', { method: 'POST', headers });
    const responses = await Promise.all([refresh(), refresh()]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 401]);
    const winner = responses.find(response => response.ok);
    assert.equal(responses.find(response => !response.ok).headers.getSetCookie().length, 0);
    client._parseSetCookie(winner.headers);
    assert.notEqual(client.getCookie('refreshToken'), previous);
    const stored = await users.findOne({ _id: userId }, { projection: { refreshToken: 1 } });
    assert.match(stored.refreshToken, /^sha256:[a-f0-9]{64}$/);
    const logout = await fetch(process.env.GATEWAY_URL + authPath + '/logout', { method: 'POST', headers });
    assert.equal(logout.status, 200);
    status(await client.get(authPath + '/me'), 200);
    status(await client.post(authPath + '/refresh', {}), 200);
  });

  await t.test('signed malformed, scoped, expired and non-HS256 tokens are rejected', async () => {
    const claims = { id: user.userId, tokenVersion: 0 };
    const sign = (payload, options) => jwt.sign(payload, process.env.JWT_SECRET, options);
    const signed = sign(claims, { expiresIn: '5m' });
    const [header, payload, signature] = signed.split('.');
    const invalid = [
      [header, payload, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.'),
      sign(claims, { expiresIn: '5m', algorithm: 'HS384' }),
      sign({ ...claims, scope: 'clip' }, { expiresIn: '5m' }),
      sign({ ...claims, tokenVersion: '0' }, { expiresIn: '5m' }),
      sign({ ...claims, id: 'not-an-id' }, { expiresIn: '5m' }),
      sign(claims, { expiresIn: -1 }),
      sign(claims),
    ];
    for (const token of invalid) {
      const response = await fetch(process.env.GATEWAY_URL + authPath + '/me', { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(response.status, 401);
    }
  });

  await t.test('delegated permissions stay scoped and global role changes revoke prior sessions', async () => {
    const root = new ApiClient();
    const delegate = new ApiClient();
    const operator = new ApiClient();
    const [rootUser, delegateUser, operatorUser] = await Promise.all([
      root.registerTestUser('platformroot'),
      delegate.registerTestUser('delegated'),
      operator.registerTestUser('roleoperator'),
    ]);
    await users.updateOne({ _id: new ObjectId(rootUser.userId) }, { $set: { role: 'admin' } });
    await db.collection('adminroles').updateOne(
      { slug: 'super_admin' }, { $set: { name: 'Legacy global membership', permissions: ['manage_users', 'manage_roles'] } },
      { upsert: true },
    );
    await db.collection('adminroles').insertOne({
      slug: 'verification_delegate', name: 'Verification delegate', permissions: ['manage_users', 'manage_roles', 'suspend_users', '*'],
    });
    await db.collection('adminmemberships').insertMany([
      { userId: new ObjectId(delegateUser.userId), roleSlugs: ['verification_delegate'] },
      { userId: new ObjectId(operatorUser.userId), roleSlugs: ['super_admin'], notes: 'Promoted via make-admin script' },
    ]);

    const admin = '/api/v1/admin';
    const operatorPath = `${admin}/users/${operatorUser.userId}`;
    const rolePath = operatorPath + '/role';
    status(await delegate.get(`${admin}/users`), 200);
    status(await delegate.get(`${admin}/audit-logs`), 403);
    status(await delegate.post(rolePath, { role: 'admin' }), 403);
    status(await operator.get(`${admin}/overview`), 403);
    status(await root.post(rolePath, { role: 'admin' }), 200);
    status(await operator.get(authPath + '/me'), 401);
    status(await operator.post(authPath + '/refresh', {}), 401);
    status(await operator.post(authPath + '/login', { email: operatorUser.email, password: operatorUser.password }), 200);
    status(await operator.get(`${admin}/overview`), 200);
    status(await root.post(operatorPath + '/suspend', { reason: 'Verification restriction' }), 200);
    status(await delegate.post(operatorPath + '/restore', {}), 403);
    status(await root.post(operatorPath + '/restore', {}), 200);
    status(await operator.get(authPath + '/me'), 401);
    status(await operator.post(authPath + '/login', { email: operatorUser.email, password: operatorUser.password }), 200);

    status(await root.post(rolePath, { role: 'user' }), 200);
    status(await operator.get(`${admin}/overview`), 401);
    status(await operator.post(authPath + '/login', { email: operatorUser.email, password: operatorUser.password }), 200);
    status(await operator.get(authPath + '/me'), 200);
    status(await operator.get(`${admin}/overview`), 403);
    assert.equal(await db.collection('adminmemberships').countDocuments({ userId: new ObjectId(operatorUser.userId) }), 1);

    const rootDetails = await root.get(operatorPath);
    status(rootDetails, 200);
    assert.ok(rootDetails.data.data.auditLogs.some(event => event.action === 'user_role_change'));
    const delegateDetails = await delegate.get(operatorPath);
    status(delegateDetails, 200);
    assert.deepEqual(delegateDetails.data.data.auditLogs, []);
    const delegateOverview = await delegate.get(`${admin}/overview`);
    status(delegateOverview, 200);
    assert.deepEqual(delegateOverview.data.data.recentAuditLogs, []);
  });

  await t.test('cookie writes require a CSRF pair across Auth, Admin, Challenge and Media', async () => {
    const quizId = new ObjectId();
    const headers = { Cookie: `accessToken=${client.token}`, 'Content-Type': 'application/json' };
    for (const [url, path, method] of [
      [process.env.AUTH_SERVICE_URL, authPath + '/me', 'PATCH'],
      [process.env.ADMIN_SERVICE_URL, `/api/v1/admin/content/${quizId}/restrict`, 'POST'],
      [process.env.CHALLENGE_SERVICE_URL, '/api/v1/challenges', 'POST'],
      [process.env.MEDIA_SERVICE_URL, '/api/v1/media/validate-url', 'POST'],
    ]) {
      const response = await fetch(url + path, { method, headers, body: '{}' });
      assert.equal(response.status, 403, path);
      assert.match((await response.json()).message, /csrf/i, path);
    }
  });

  await t.test('Attempt, Challenge and Messaging reject suspended accounts with an otherwise current session', async () => {
    const suspended = new ApiClient();
    const registered = await suspended.registerTestUser('suspendedchat');
    const suspendedId = new ObjectId(registered.userId);
    const directAttempt = new ApiClient(process.env.ATTEMPT_SERVICE_URL);
    directAttempt.setToken(suspended.token);
    const directChallenge = new ApiClient(process.env.CHALLENGE_SERVICE_URL);
    directChallenge.setToken(suspended.token);
    const draft = { title: 'Suspension fixture challenge', isDraft: true };
    const challengesPath = '/api/v1/challenges';
    const attemptsPath = '/api/v1/attempts/in-progress';
    status(await suspended.get('/api/v1/messages/unread-count'), 200);
    status(await suspended.get(attemptsPath), 200);
    status(await directAttempt.get(attemptsPath), 200);
    status(await suspended.post(challengesPath, draft), 201);
    status(await directChallenge.post(challengesPath, draft), 201);

    // Hold the token version steady to exercise the moderation flag itself.
    await users.updateOne({ _id: suspendedId }, { $set: { isSuspended: true, suspensionReason: 'Test moderation' } });
    status(await suspended.get('/api/v1/messages/unread-count'), 403);
    status(await suspended.get(attemptsPath), 403);
    status(await directAttempt.get(attemptsPath), 403);
    status(await suspended.post(challengesPath, draft), 403);
    status(await directChallenge.post(challengesPath, draft), 403);
    const socket = io(process.env.GATEWAY_URL, {
      auth: { token: suspended.token }, transports: ['websocket'], reconnection: false, autoConnect: false,
    });
    try {
      const rejected = once(socket, 'connect_error', { signal: AbortSignal.timeout(5000) });
      socket.connect();
      const [error] = await rejected;
      assert.match(error.message, /Authentication required/);
    } finally {
      socket.disconnect();
    }
  });

  await t.test('revocation rejects old and legacy access tokens and disconnects an idle socket', async () => {
    const oldAccess = client.token;
    const legacyAccess = jwt.sign({ id: user.userId }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const socket = io(process.env.GATEWAY_URL, {
      auth: { token: oldAccess }, transports: ['websocket'], reconnection: false, autoConnect: false,
    });
    try {
      const connected = once(socket, 'connect', { signal: AbortSignal.timeout(5000) });
      socket.connect();
      await connected;
      const disconnected = once(socket, 'disconnect', { signal: AbortSignal.timeout(10000) });
      status(await client.post(authPath + '/me/sessions/revoke', { currentPassword: user.password }), 200);
      await disconnected;
      for (const token of [oldAccess, legacyAccess]) {
        for (const path of [authPath + '/me', '/api/v1/quiz/my', '/api/v1/admin/overview', '/api/v1/media/assets', '/api/v1/messages/unread-count']) {
          const response = await fetch(process.env.GATEWAY_URL + path, { headers: { Authorization: `Bearer ${token}` } });
          assert.equal(response.status, 401, path);
        }
      }
      status(await client.get(authPath + '/me'), 200);
    } finally {
      socket.disconnect();
    }
  });

  await t.test('notification listing and mark-read redact content after restriction', async () => {
    const owner = new ApiClient();
    const author = await owner.registerTestUser('notificationauthor');
    const title = 'Private notification fixture';
    const draft = await owner.post('/api/v1/quiz/manual', { title, isDraft: true, questions: [{
      questionText: 'Which is one?', options: [{ label: 'A', text: 'One' }, { label: 'B', text: 'Two' }], correctAnswer: 'A',
    }] });
    status(draft, 201);
    const quizId = draft.data.data.quizId;
    status(await owner.post(`/api/v1/quiz/drafts/${quizId}/publish`, { visibility: 'public' }), 200);
    const comment = await client.post(`/api/v1/social/quizzes/${quizId}/comments`, { body: 'Historical comment content' });
    status(comment, 201);
    const commentId = comment.data.data.comment._id;
    status(await owner.post(`/api/v1/social/quizzes/${quizId}/comments`, {
      body: 'Historical reply content', parentComment: commentId,
    }), 201);
    const path = '/api/v1/social/notifications';
    const before = await client.get(path);
    status(before, 200);
    const notification = before.data.data.notifications.find(item => item.quiz?.title === title);
    assert.ok(notification);
    assert.equal(notification.comment.body, 'Historical reply content');
    await db.collection('quizzes').updateOne({ _id: new ObjectId(quizId), uploader: new ObjectId(author.userId) },
      { $set: { visibility: 'private', isPublic: false, isRestricted: true } });
    const after = await client.get(path);
    status(after, 200);
    const redacted = after.data.data.notifications.find(item => item._id === notification._id);
    assert.deepEqual([redacted.quiz, redacted.comment, redacted.metadata], [null, null, {}]);
    status(await client.post(`/api/v1/social/comments/${commentId}/like`, {}), 404);
    status(await owner.patch(`${path}/${notification._id}/read`, {}), 404);
    const marked = await client.patch(`${path}/${notification._id}/read`, {});
    status(marked, 200);
    assert.deepEqual(Object.keys(marked.data.data.notification).sort(), ['_id', 'readAt']);
  });

  await t.test('nested comment deletion preserves the thread and renders a tombstone', async () => {
    const author = new ApiClient();
    await author.registerTestUser('nestedcommentauthor');
    const quiz = await author.post('/api/v1/quiz/manual', {
      title: 'Nested comment deletion fixture',
      isDraft: true,
      questions: [{
        questionText: 'Which is one?',
        options: [{ label: 'A', text: 'One' }, { label: 'B', text: 'Two' }],
        correctAnswer: 'A',
      }],
    });
    status(quiz, 201);
    const quizId = quiz.data.data.quizId;
    status(await author.post(`/api/v1/quiz/drafts/${quizId}/publish`, { visibility: 'public' }), 200);

    const root = await client.post(`/api/v1/social/quizzes/${quizId}/comments`, { body: 'Root comment' });
    status(root, 201);
    const rootId = root.data.data.comment._id;
    const reply = await author.post(`/api/v1/social/quizzes/${quizId}/comments`, {
      body: 'First-level reply',
      parentComment: rootId,
    });
    status(reply, 201);
    const replyId = reply.data.data.comment._id;
    const nestedReply = await client.post(`/api/v1/social/quizzes/${quizId}/comments`, {
      body: 'Nested reply',
      parentComment: replyId,
    });
    status(nestedReply, 201);

    status(await author.delete(`/api/v1/social/comments/${replyId}`), 200);
    let listing = await client.get(`/api/v1/social/quizzes/${quizId}/comments`);
    status(listing, 200);
    let thread = listing.data.data.comments.find((comment) => comment._id === rootId);
    assert.equal(thread.replies.length, 1);
    assert.equal(thread.replies[0].status, 'deleted');
    assert.equal(thread.replies[0].body, 'Comment is deleted');
    assert.equal(thread.replies[0].replies[0].body, 'Nested reply');
    assert.equal(listing.data.data.totalComments, 3);

    status(await client.delete(`/api/v1/social/comments/${rootId}`), 200);
    listing = await client.get(`/api/v1/social/quizzes/${quizId}/comments`);
    status(listing, 200);
    thread = listing.data.data.comments.find((comment) => comment._id === rootId);
    assert.equal(thread.status, 'deleted');
    assert.equal(thread.body, 'Comment is deleted');
    assert.equal(thread.replies[0].status, 'deleted');
    assert.equal(thread.replies[0].replies[0].body, 'Nested reply');
    assert.equal(listing.data.data.totalComments, 3);

    const storedCount = await db.collection('quizzes').findOne(
      { _id: new ObjectId(quizId) },
      { projection: { commentCount: 1 } },
    );
    assert.equal(storedCount.commentCount, 3);
  });

  await t.test('account deletion replaces the password hash and revokes browser credentials', async () => {
    const oldAccess = client.token;
    const before = await users.findOne({ _id: userId }, { projection: { password: 1 } });
    status(await client.delete(authPath + '/me'), 200);
    const after = await users.findOne({ _id: userId }, { projection: { isDeleted: 1, password: 1, refreshToken: 1 } });
    assert.equal(after.isDeleted, true);
    assert.equal(after.refreshToken, null);
    assert.match(after.password, /^\$2[aby]\$12\$/);
    assert.notEqual(after.password, before.password);
    const response = await fetch(process.env.GATEWAY_URL + authPath + '/me', { headers: { Authorization: `Bearer ${oldAccess}` } });
    assert.equal(response.status, 401);
  });
});
