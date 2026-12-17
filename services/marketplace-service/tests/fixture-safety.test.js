import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';

const keys = ['NODE_ENV', 'MONGO_URI', 'QUIZFOCUS_DISPOSABLE_VERIFICATION'];
const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
afterEach(() => {
  for (const key of keys) {
    if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
  }
});
const actor = '111111111111111111111111', reviewer = '222222222222222222222222';
const db = (name, host) => ({ databaseName: name, client: { options: { hosts: [host] } },
  collection() { throw new Error('Unsafe fixture write attempted'); },
});

test('seller approval fixtures reject ordinary databases, non-test execution and mismatched disposable hosts', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', QUIZFOCUS_DISPOSABLE_VERIFICATION: '1',
    MONGO_URI: 'mongodb://127.0.0.1:61234/quizfocus_verification' });
  for (const unsafe of [db('mcq-platform', '127.0.0.1:27017'), db('quizfocus_verification', '127.0.0.1:61235'),
    db('another_database', '127.0.0.1:61234')]) {
    await assert.rejects(approvedSellerFixture(unsafe, actor, reviewer), /restricted to explicitly disposable/);
  }
  process.env.NODE_ENV = 'production';
  await assert.rejects(approvedSellerFixture(db('quizfocus_verification', '127.0.0.1:61234'), actor, reviewer), /restricted to explicitly disposable/);
});

test('verification seller fixtures require the runner opt-in, a separate server and an independent reviewer', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://127.0.0.1:27017/quizfocus_verification', QUIZFOCUS_DISPOSABLE_VERIFICATION: '1' });
  await assert.rejects(approvedSellerFixture(db('quizfocus_verification', '127.0.0.1:27017'), actor, reviewer), /restricted to explicitly disposable/);
  process.env.MONGO_URI = 'mongodb://127.0.0.1:61234/quizfocus_verification';
  delete process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION;
  await assert.rejects(approvedSellerFixture(db('quizfocus_verification', '127.0.0.1:61234'), actor, reviewer), /restricted to explicitly disposable/);
  process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION = '1';
  await assert.rejects(approvedSellerFixture(db('quizfocus_verification', '127.0.0.1:61234'), actor, actor), /reviewer must be independent/);
});
