import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClient } from './e2e/helpers/api-client.js';
test('isolated account fixture bounds descriptive prefixes without weakening registration validation', async t => {
  const flag = process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION;
  delete process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION;
  t.after(() => { if (flag === undefined) delete process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION; else process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION = flag; });
  const names = new Set();
  for (const prefix of ['marketplace_creator', 'marketplace_stranger', 'a'.repeat(500), '非拉丁!@#', 'test']) {
    const api = new ApiClient(); let sent;
    api.post = async (route, body) => { assert.equal(route, '/api/v1/auth/register'); sent = body;
      return { ok: true, status: 201, data: { data: { user: { _id: 'a'.repeat(24), username: body.username } } } }; };
    const account = await api.registerTestUser(prefix);
    assert.match(account.username, /^[a-z0-9_]{3,30}$/);
    assert.equal(sent.email, account.username + '@example.com');
    assert.equal(names.has(account.username), false); names.add(account.username);
  }
});
