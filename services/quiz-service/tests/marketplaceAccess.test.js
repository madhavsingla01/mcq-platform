import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { assertMarketplaceQuizAccess } from '../dist/services/marketplaceAccess.service.js';

const uri = `mongodb://127.0.0.1:27017/mcq_quiz_access_${randomUUID().replaceAll('-', '')}`;
let db;
let available = false;

beforeAll(async () => {
  try { await mongoose.connect(uri, { serverSelectionTimeoutMS: 2500 }); db = mongoose.connection.db; available = true; }
  catch { available = false; }
});
afterAll(async () => { if (available) { await db.dropDatabase(); await mongoose.disconnect(); } });

describe('marketplace quiz entitlement boundary', () => {
  it('blocks unentitled and revoked buyers even when a published listing returns to draft', async () => {
    if (!available) return;
    const quizId = new mongoose.Types.ObjectId();
    const seller = new mongoose.Types.ObjectId();
    const buyer = new mongoose.Types.ObjectId();
    const listingId = new mongoose.Types.ObjectId();
    const quiz = { _id: quizId };
    await assertMarketplaceQuizAccess(quiz, undefined);
    await db.collection('marketplacelistings').insertOne({ _id: listingId, sellerId: seller, status: 'published',
      publishedAt: new Date(), contentRef: { contentType: 'quiz', contentId: quizId.toString() } });
    await expect(assertMarketplaceQuizAccess(quiz, undefined)).rejects.toMatchObject({ statusCode: 401 });
    await expect(assertMarketplaceQuizAccess(quiz, { _id: buyer })).rejects.toMatchObject({ statusCode: 403 });
    await assertMarketplaceQuizAccess(quiz, { _id: seller });
    await db.collection('marketplaceentitlements').insertOne({ listingId, userId: buyer, status: 'active' });
    await assertMarketplaceQuizAccess(quiz, { _id: buyer });
    await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'suspended' } });
    await assertMarketplaceQuizAccess(quiz, { _id: buyer });
    await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'taken_down' } });
    await expect(assertMarketplaceQuizAccess(quiz, { _id: buyer })).rejects.toMatchObject({ statusCode: 403 });
    await assertMarketplaceQuizAccess(quiz, { _id: seller });
    await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'none' } });
    await assertMarketplaceQuizAccess(quiz, { _id: buyer });
    await db.collection('marketplaceentitlements').updateOne({ userId: buyer },
      { $set: { validUntil: new Date(Date.now() - 1000) } });
    await expect(assertMarketplaceQuizAccess(quiz, { _id: buyer })).rejects.toMatchObject({ statusCode: 403 });
    await db.collection('marketplaceentitlements').updateOne({ userId: buyer },
      { $set: { validUntil: null, status: 'revoked' } });
    await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { status: 'draft' } });
    await expect(assertMarketplaceQuizAccess(quiz, { _id: buyer })).rejects.toMatchObject({ statusCode: 403 });
  });
});
