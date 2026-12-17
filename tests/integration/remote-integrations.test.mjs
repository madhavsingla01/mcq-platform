import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { postSignedWebhook, resolvePublicWebhookAddress } from '../../services/ai-integration-service/dist/infrastructure/http/webhook-delivery.js';

const sdk = createRequire(new URL('../../services/ai-integration-service/package.json', import.meta.url));
const { Client } = sdk('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = sdk('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { MCP_PUBLIC_ORIGIN: origin, AI_INTEGRATION_REPLICA_URL: replica, GATEWAY_URL: gateway } = process.env;
const drafts = '/api/v1/ai/drafts';

function request(base, path, { token, body, key } = {}) {
  return fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
}

async function expected(response, status, code) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  if (code) assert.equal(body.error?.code, code);
  return body.data;
}

test('real Gateway and AI replicas with disposable HTTPS integration providers', async t => {
  assert.match(process.env.AI_INTEGRATION_MONGO_URI ?? '', /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  assert.match(origin ?? '', /^https:\/\/127\.0\.0\.1:\d+$/);
  assert.match(replica ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
  const [oauthOwner, author, loadActor, separateActor] = Array.from({ length: 4 }, () => new ApiClient(gateway));
  const [oauthIdentity] = await Promise.all([oauthOwner, author, loadActor, separateActor]
    .map((api, index) => api.registerTestUser('remote_fixture_' + index)));

  await t.test('MCP metadata, audience, tool scopes and revocation reach exposed HTTPS through Gateway', async t => {
    const endpoint = '/api/v1/ai/mcp';
    const rpc = (token, method, params) => fetch(origin + endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const unauthenticated = await rpc(null, 'tools/list');
    assert.equal(unauthenticated.status, 401);
    const metadata = origin + '/.well-known/oauth-protected-resource' + endpoint;
    assert.ok(unauthenticated.headers.get('www-authenticate').includes(`resource_metadata="${metadata}"`));
    await unauthenticated.json();
    const discovery = await fetch(metadata);
    assert.equal(discovery.status, 200);
    assert.deepEqual(await discovery.json(), {
      resource: origin + endpoint, authorization_servers: [origin],
      scopes_supported: ['quizfocus:read', 'quizfocus:write'], bearer_methods_supported: ['header'],
    });
    const readToken = 'read.' + oauthIdentity.userId;
    const createArguments = { title: 'TLS OAuth draft', idempotencyKey: randomUUID() };
    const forbidden = await rpc(readToken, 'tools/call', { name: 'create_quiz_draft', arguments: createArguments });
    assert.equal(forbidden.status, 403);
    assert.match(forbidden.headers.get('www-authenticate'), /insufficient_scope.*quizfocus:write/);
    await forbidden.json();
    const badAudience = await rpc('other-audience.' + oauthIdentity.userId, 'tools/list');
    assert.equal(badAudience.status, 401);
    assert.match(badAudience.headers.get('www-authenticate'), /error="invalid_token"/);
    await badAudience.json();
    const writeToken = 'full.' + oauthIdentity.userId;
    const client = new Client({ name: 'quizfocus-remote-verification', version: '1.0.0' });
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL(origin + endpoint), {
      requestInit: { headers: { Authorization: 'Bearer ' + writeToken } },
    }));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.find(tool => tool.name === 'create_quiz_draft')._meta.securitySchemes[0].scopes, ['quizfocus:write']);
    const result = (await client.callTool({ name: 'create_quiz_draft', arguments: createArguments })).structuredContent.result;
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.data.visibility, 'private');
    assert.equal((await expected(await request(origin, drafts + '/' + result.data.id, { token: oauthOwner.token }), 200)).id, result.data.id);
    const revoked = await fetch(origin + '/__fixture/revoke', {
      method: 'POST', body: writeToken,
      headers: { Authorization: 'Basic ' + Buffer.from('quizfocus-fixture:' + process.env.MCP_OAUTH_INTROSPECTION_CLIENT_SECRET).toString('base64') },
    });
    assert.equal(revoked.status, 200);
    await revoked.json();
    await assert.rejects(client.listTools(), /Invalid or revoked OAuth access token/);
  });

  await t.test('the official MCP client completes registered authorization-code and PKCE discovery over HTTPS', async t => {
    const redirectUrl = origin + '/__fixture/callback';
    const state = randomUUID();
    let verifier;
    let callbackCode;
    let tokenSet;
    const authProvider = {
      redirectUrl,
      clientMetadata: {
        redirect_uris: [redirectUrl], grant_types: ['authorization_code'],
        response_types: ['code'], token_endpoint_auth_method: 'none', scope: 'quizfocus:read',
      },
      state: () => state,
      clientInformation: () => ({ client_id: 'fixture-client.' + oauthIdentity.userId, issuer: origin }),
      tokens: () => tokenSet,
      saveTokens: tokens => { tokenSet = tokens; },
      saveCodeVerifier: value => { verifier = value; },
      codeVerifier: () => verifier,
      async redirectToAuthorization(url) {
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
        const consent = await fetch(url, { redirect: 'manual' });
        assert.equal(consent.status, 302);
        const callback = new URL(consent.headers.get('location'));
        assert.equal(callback.origin + callback.pathname, redirectUrl);
        assert.equal(callback.searchParams.get('state'), state);
        assert.equal(callback.searchParams.get('iss'), origin);
        callbackCode = callback.searchParams.get('code');
      },
    };
    const transport = new StreamableHTTPClientTransport(new URL(origin + '/api/v1/ai/mcp'), { authProvider });
    const discovery = new Client({ name: 'quizfocus-oauth-discovery', version: '1.0.0' });
    await assert.rejects(discovery.connect(transport), /unauthorized/i);
    assert.ok(callbackCode && verifier);
    await transport.finishAuth(callbackCode);
    await discovery.close();
    const client = new Client({ name: 'quizfocus-oauth-connected', version: '1.0.0' });
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL(origin + '/api/v1/ai/mcp'), { authProvider }));
    const listed = await client.callTool({ name: 'list_drafts', arguments: {} });
    assert.equal(listed.structuredContent.result.ok, true);
    assert.ok(listed.structuredContent.result.data.drafts.some(draft => draft.title === 'TLS OAuth draft'));
  });

  await t.test('temporary generation failure releases the key, valid output becomes a private draft and quotas are shared', async () => {
    const path = '/api/v1/ai/generation';
    const key = randomUUID();
    const token = author.token;
    const body = { title: 'Generation recovery fixture', topic: 'Temporary generation outage', count: 1 };
    await expected(await request(origin, path, { token, body, key }), 503, 'GENERATION_UNAVAILABLE');
    const generated = await expected(await request(replica, path, { token, body, key }), 201);
    assert.equal(generated.visibility, 'private');
    assert.deepEqual(await expected(await request(origin, path, { token, body, key }), 201), generated);
    const draft = await expected(await request(origin, drafts + '/' + generated.id, { token }), 200);
    assert.equal(draft.questions[0].correctAnswer, 'A');
    const invalidOutput = { ...body, topic: 'Malformed provider result' };
    await expected(await request(origin, path, { token, body: invalidOutput, key: randomUUID() }), 422, 'INVALID_GENERATION_OUTPUT');
    await expected(await request(replica, path, { token, body, key: randomUUID() }), 429, 'GENERATION_LIMIT');
  });

  await t.test('two service processes enforce a combined 96-request burst and serialize concurrent idempotent writes', async () => {
    const offset = Date.now() % 60_000;
    if (offset > 48_000) await delay(60_000 - offset + 20);
    const token = loadActor.token;
    const statuses = await Promise.all(Array.from({ length: 96 }, async (_, index) => {
      const response = await request(index % 2 ? origin : replica, drafts, { token });
      if (response.status === 429) {
        assert.ok(Number(response.headers.get('retry-after')) > 0);
        return expected(response, 429, 'RATE_LIMITED').then(() => 429);
      }
      await expected(response, 200);
      return 200;
    }));
    assert.equal(statuses.filter(status => status === 200).length, 20);
    assert.equal(statuses.filter(status => status === 429).length, 76);
    await expected(await request(origin, drafts, { token: separateActor.token }), 200);

    const key = randomUUID();
    const body = { kind: 'quiz', title: 'Replica write contention fixture' };
    const results = await Promise.all(Array.from({ length: 10 }, async (_, index) => {
      const response = await request(index % 2 ? origin : replica, drafts, { token, body, key });
      if (response.status === 409) {
        await expected(response, 409, 'IDEMPOTENCY_PENDING');
        return null;
      }
      return expected(response, 201);
    }));
    const completed = results.filter(Boolean);
    assert.ok(completed.length > 0);
    assert.equal(new Set(completed.map(draft => draft.id)).size, 1);
    assert.deepEqual(await expected(await request(origin, drafts, { token, body, key }), 201), completed[0]);
  });

  await t.test('a TLS receiver verifies signed bodies and the same delivery ID on retry', async () => {
    const receiver = new URL(origin + '/__fixture/webhook');
    const id = randomUUID();
    const payload = JSON.stringify({ type: 'draft.created', version: 1 });
    const secret = process.env.VERIFICATION_WEBHOOK_SECRET;
    await assert.rejects(resolvePublicWebhookAddress('receiver.example.test', async () => ['127.0.0.1']), /Destination unavailable/);
    await assert.rejects(resolvePublicWebhookAddress('receiver.example.test', async () => ['8.8.8.8', '127.0.0.1']), /Destination unavailable/);
    // Exercise the HTTPS sender with a controlled, loopback-only receiver.
    // The production resolver above rejects loopback destinations.
    assert.equal(await postSignedWebhook(receiver, '127.0.0.1', payload, id, secret), 503);
    assert.equal(await postSignedWebhook(receiver, '127.0.0.1', payload, id, secret), 204);
    assert.equal(await postSignedWebhook(receiver, '127.0.0.1', payload, id, 'wrong-key'), 401);
  });
});
