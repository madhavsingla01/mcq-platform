/** Configure only local development draft encryption; no approvals, agreements or payment capabilities. */
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { sellerEncryptionConfig } from '../services/marketplace-service/dist/services/seller-pii.service.js';
const require = createRequire(new URL('../services/marketplace-service/package.json', import.meta.url));
const target = new URL('../services/marketplace-service/.env', import.meta.url);
const original = await readFile(target, 'utf8'), config = require('dotenv').parse(original);
const database = process.env.MONGO_URI || config.MONGO_URI || 'mongodb://127.0.0.1:27017/mcq-platform';
if (process.env.NODE_ENV === 'production' || config.NODE_ENV !== 'development' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname)) {
  throw new Error('Only loopback development configuration can be changed by this helper.');
}
if (config.SELLER_PII_KEY_ID || config.SELLER_PII_KEYS) {
  sellerEncryptionConfig(config);
  console.log('Existing seller encryption configuration retained.');
} else if (!process.argv.includes('--apply')) {
  console.log('Local seller draft encryption is not configured. Run with --apply to generate a persistent local key.');
} else {
  const keyId = 'local-dev-v1', keys = JSON.stringify({ [keyId]: randomBytes(32).toString('base64') });
  let updated = original;
  for (const [name, value] of Object.entries({ SELLER_PII_KEY_ID: keyId, SELLER_PII_KEYS: `'${keys}'` })) {
    const line = new RegExp(`^${name}=.*$`, 'm');
    updated = line.test(updated) ? updated.replace(line, `${name}=${value}`) : `${updated.trimEnd()}\n${name}=${value}\n`;
  }
  await mkdir(new URL('../.runtime/', import.meta.url), { recursive: true });
  const temporary = new URL(`../.runtime/seller-env-${randomUUID()}.tmp`, import.meta.url);
  try { await writeFile(temporary, updated, { flag: 'wx', mode: 0o600 }); await rename(temporary, target); }
  finally { await unlink(temporary).catch(() => {}); }
  console.log('Persistent local draft encryption configured. No seller account or payment configuration was changed.');
}
