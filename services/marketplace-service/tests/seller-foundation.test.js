import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { assertApplicationTransition, submissionRequirements } from '../dist/services/seller-application-policy.service.js';
import { encryptSellerFields, decryptSellerFields, sellerEncryptionConfig } from '../dist/services/seller-pii.service.js';
import SellerApplication from '../dist/models/SellerApplication.model.js';
import SellerAccount from '../dist/models/SellerAccount.model.js';

const owner = '111111111111111111111111', app = '222222222222222222222222', reviewer = '333333333333333333333333';
test('applicants, automated checks and self-review cannot approve a seller', () => {
  for (const actor of [{ kind: 'applicant', userId: owner }, { kind: 'system', userId: reviewer }, { kind: 'reviewer', userId: owner }]) {
    assert.throws(() => assertApplicationTransition('UNDER_REVIEW', 'APPROVED', owner, actor));
  }
  assert.doesNotThrow(() => assertApplicationTransition('UNDER_REVIEW', 'APPROVED', owner, { kind: 'reviewer', userId: reviewer }));
  assert.throws(() => assertApplicationTransition('DRAFT', 'APPROVED', owner, { kind: 'reviewer', userId: reviewer }));
  assert.throws(() => assertApplicationTransition('APPROVED', 'DRAFT', owner, { kind: 'applicant', userId: owner }));
  assert.throws(() => assertApplicationTransition('DRAFT', 'SUBMITTED', owner, { kind: 'applicant', userId: reviewer }));
});
test('submission checks actual country, identity, email, risk and current agreement independently', () => {
  const fields = { sellerType: 'BUSINESS', country: 'IN', legalName: 'Name', businessName: 'Business', storeName: 'Store', storeSlug: 'my-store', contactEmail: 'a@example.com' };
  const policy = { country: 'IN', version: 'p1', sellerTypes: ['BUSINESS'], requiredFields: [], businessRequiredFields: ['businessRegistrationReference'],
    identityVerificationRequired: true, taxVerificationRequired: true, paidSalesEnabled: false, currencies: [] };
  const evidence = { emailVerified: true, sessionRiskCleared: true, identityVerified: true, taxVerified: true,
    policyVersion: 'p1', agreementVersion: 'a1', agreementAccepted: true };
  const expected = { policyVersion: 'p1', agreementVersion: 'a1' };
  assert.deepEqual(submissionRequirements(fields, policy, evidence, expected).missingFields, ['businessRegistrationReference']);
  const complete = { ...fields, businessRegistrationReference: 'provider-ref' };
  assert.equal(submissionRequirements(complete, policy, evidence, expected).eligible, true);
  for (const field of ['emailVerified', 'sessionRiskCleared', 'identityVerified', 'taxVerified', 'agreementAccepted']) {
    assert.equal(submissionRequirements(complete, policy, { ...evidence, [field]: false }, expected).eligible, false, field);
  }
  assert.equal(submissionRequirements(complete, undefined, evidence, expected).eligible, false);
  assert.equal(submissionRequirements(complete, { ...policy, country: 'US' }, evidence, expected).eligible, false);
  assert.equal(submissionRequirements(complete, policy, { ...evidence, agreementVersion: 'old' }, expected).eligible, false);
});
test('encrypted seller fields reject tampering, cross-owner copying and missing keys', () => {
  const config = { activeKeyId: 'v1', keys: new Map([['v1', randomBytes(32)]]) };
  const fields = { legalName: 'Private Legal Name', contactEmail: 'private@example.com' };
  const encrypted = encryptSellerFields(fields, app, owner, config);
  assert.equal(JSON.stringify(encrypted).includes(fields.legalName), false);
  assert.deepEqual(decryptSellerFields(encrypted, app, owner, config), fields);
  assert.throws(() => decryptSellerFields(encrypted, app, reviewer, config));
  assert.throws(() => decryptSellerFields(encrypted, reviewer, owner, config));
  assert.throws(() => decryptSellerFields({ ...encrypted, tag: randomBytes(16).toString('base64') }, app, owner, config));
  assert.throws(() => decryptSellerFields(encrypted, app, owner, { activeKeyId: 'v2', keys: new Map() }));
  assert.throws(() => sellerEncryptionConfig({}));
  assert.throws(() => sellerEncryptionConfig({ SELLER_PII_KEY_ID: 'v1', SELLER_PII_KEYS: JSON.stringify({ v1: 'short' }) }));
});
test('PII key rotation retains explicit old keys and produces non-repeating nonces', () => {
  const oldKey = randomBytes(32), newKey = randomBytes(32);
  const oldConfig = sellerEncryptionConfig({ SELLER_PII_KEY_ID: 'old', SELLER_PII_KEYS: JSON.stringify({ old: oldKey.toString('base64') }) });
  const first = encryptSellerFields({ legalName: 'Name' }, app, owner, oldConfig);
  const rotated = sellerEncryptionConfig({ SELLER_PII_KEY_ID: 'new', SELLER_PII_KEYS: JSON.stringify({ old: oldKey.toString('base64'), new: newKey.toString('base64') }) });
  assert.deepEqual(decryptSellerFields(first, app, owner, rotated), { legalName: 'Name' });
  assert.equal(encryptSellerFields({}, app, owner, rotated).keyId, 'new');
  assert.notEqual(first.iv, encryptSellerFields({}, app, owner, oldConfig).iv);
});
test('new records cannot silently grant seller privileges and reserve unique ownership and store URLs', async () => {
  const application = new SellerApplication({ userId: owner, encryptedFields: { keyId: 'v1', iv: 'iv', tag: 'tag', ciphertext: 'ciphertext' } });
  assert.equal(application.state, 'DRAFT');
  assert.equal(SellerApplication.schema.path('encryptedFields').options.select, false);
  assert.ok(SellerApplication.schema.indexes().some(([keys, options]) => keys.userId === 1 && options.unique));
  assert.ok(SellerApplication.schema.indexes().some(([keys, options]) => keys.storeSlug === 1 && options.unique && options.partialFilterExpression));
  const account = new SellerAccount({ userId: owner, applicationId: app });
  assert.equal(account.state, 'RESTRICTED');
  await assert.rejects(account.validate(), /approvedBy|approvedAt/);
});
