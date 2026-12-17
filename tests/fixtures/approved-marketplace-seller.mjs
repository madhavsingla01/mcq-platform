import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from '../../services/marketplace-service/node_modules/mongoose/index.js';
import SellerApplication from '../../services/marketplace-service/dist/models/SellerApplication.model.js';
import SellerAccount from '../../services/marketplace-service/dist/models/SellerAccount.model.js';
import { encryptSellerFields } from '../../services/marketplace-service/dist/services/seller-pii.service.js';

/** Explicit seller grants for disposable test databases only; never a migration/backfill. */
export async function approvedSellerFixture(db, ownerId, reviewerId = new mongoose.Types.ObjectId()) {
  const verification = process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION === '1' && db.databaseName === 'quizfocus_verification'
    && /^mongodb:\/\/127\.0\.0\.1:(?!27017\/)[1-9]\d{3,4}\/quizfocus_verification$/.test(process.env.MONGO_URI || '')
    && db.client?.options?.hosts?.some(host => `mongodb://${host}/quizfocus_verification` === process.env.MONGO_URI);
  if (process.env.NODE_ENV !== 'test' || (!/^(?:qf_|mcq_).*[a-f\d]{32}$/.test(db.databaseName) && !verification) || db.databaseName === 'mcq-platform') {
    throw new Error('Seller fixture is restricted to explicitly disposable test databases');
  }
  if (String(ownerId) === String(reviewerId)) throw new Error('Seller test reviewer must be independent');
  if (!process.env.SELLER_PII_KEY_ID && !process.env.SELLER_PII_KEYS) {
    process.env.SELLER_PII_KEY_ID = 'fixture'; process.env.SELLER_PII_KEYS = JSON.stringify({ fixture: randomBytes(32).toString('base64') });
  }
  const _id = new mongoose.Types.ObjectId(), receipt = randomUUID(), at = new Date();
  const fields = { country: 'IN', sellerType: 'INDIVIDUAL', legalName: 'Disposable seller fixture', storeName: 'Fixture store',
    storeSlug: `fixture-${ownerId}`, contactEmail: 'fixture@example.invalid' };
  const encryptedFields = encryptSellerFields(fields, String(_id), String(ownerId));
  const application = new SellerApplication({ _id, userId: ownerId, state: 'APPROVED', approvalEventId: receipt, decidedBy: reviewerId, decidedAt: at,
    encryptedFields, currentSubmission: 1, policyVersion: 'fixture-policy', agreementVersion: 'fixture-agreement', agreementAcceptedAt: at,
    submissions: [{ number: 1, fields: encryptedFields, policyVersion: 'fixture-policy', agreementVersion: 'fixture-agreement', agreementAcceptedAt: at, submittedAt: at }] });
  const account = new SellerAccount({ userId: ownerId, applicationId: _id, approvalEventId: receipt, approvedBy: reviewerId, approvedAt: at, state: 'ACTIVE' });
  if (verification) {
    // The integration caller owns a native client to a separate disposable server.
    // Validate with the owning schemas, then persist through that exact client.
    await Promise.all([application.validate(), account.validate()]);
    await db.collection(SellerApplication.collection.name).insertOne({ ...application.toObject(), createdAt: at, updatedAt: at });
    await db.collection(SellerAccount.collection.name).insertOne({ ...account.toObject(), createdAt: at, updatedAt: at });
    return account;
  }
  await application.save();
  return account.save();
}
