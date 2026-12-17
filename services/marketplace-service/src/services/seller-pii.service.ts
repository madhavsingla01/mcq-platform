import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { SellerApplicationFields, type SellerFields } from '@quizfocus/contracts/v1/seller.js';
import { AppError } from '../middleware/error.middleware.js';

export interface EncryptedSellerFields { keyId: string; iv: string; tag: string; ciphertext: string; }
export interface SellerEncryptionConfig { activeKeyId: string; keys: ReadonlyMap<string, Buffer>; }
export function sellerEncryptionConfig(source: NodeJS.ProcessEnv = process.env): SellerEncryptionConfig {
  try {
    const activeKeyId = source.SELLER_PII_KEY_ID;
    if (!activeKeyId || !/^[a-zA-Z0-9_-]{1,60}$/.test(activeKeyId)) throw new Error('Unavailable');
    const raw: unknown = JSON.parse(source.SELLER_PII_KEYS || 'null');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Unavailable');
    const keys = new Map<string, Buffer>();
    for (const [id, value] of Object.entries(raw)) {
      if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id) || typeof value !== 'string') throw new Error('Unavailable');
      const key = Buffer.from(value, 'base64');
      if (key.byteLength !== 32 || key.toString('base64') !== value) throw new Error('Unavailable');
      keys.set(id, key);
    }
    if (!keys.has(activeKeyId) || keys.size > 10) throw new Error('Unavailable');
    return { activeKeyId, keys };
  } catch { throw new AppError('Seller registration encryption is not configured', 503); }
}
const context = (applicationId: string, ownerId: string, purpose: 'fields' | 'note' = 'fields') => {
  if (![applicationId, ownerId].every(id => /^[a-f\d]{24}$/i.test(id))) throw new AppError('Invalid seller application identity', 400);
  return Buffer.from(`quizfocus:seller-application:v1:${applicationId}:${ownerId}${purpose === 'note' ? ':note' : ''}`, 'utf8');
};
function seal(value: unknown, applicationId: string, ownerId: string, config: SellerEncryptionConfig, purpose: 'fields' | 'note'): EncryptedSellerFields {
  const key = config.keys.get(config.activeKeyId);
  if (!key || key.byteLength !== 32) throw new AppError('Seller registration encryption is unavailable', 503);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(context(applicationId, ownerId, purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { keyId: config.activeKeyId, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}
function open(encrypted: EncryptedSellerFields, applicationId: string, ownerId: string, config: SellerEncryptionConfig, purpose: 'fields' | 'note'): unknown {
  try {
    const key = config.keys.get(encrypted.keyId);
    const iv = Buffer.from(encrypted.iv, 'base64'), tag = Buffer.from(encrypted.tag, 'base64');
    if (!key || key.byteLength !== 32 || iv.byteLength !== 12 || tag.byteLength !== 16 || encrypted.ciphertext.length > 32768) throw new Error('Invalid');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(context(applicationId, ownerId, purpose)); decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext, 'base64')), decipher.final()]);
    const value: unknown = JSON.parse(plain.toString('utf8'));
    return value;
  } catch { throw new AppError('Seller registration details are unavailable', 503); }
}
export function encryptSellerFields(fields: SellerFields, applicationId: string, ownerId: string, config = sellerEncryptionConfig()) {
  return seal(SellerApplicationFields.parse(fields), applicationId, ownerId, config, 'fields');
}
export function decryptSellerFields(encrypted: EncryptedSellerFields, applicationId: string, ownerId: string, config = sellerEncryptionConfig()): SellerFields {
  return SellerApplicationFields.parse(open(encrypted, applicationId, ownerId, config, 'fields'));
}
export function encryptSellerNote(note: string, applicationId: string, ownerId: string, config = sellerEncryptionConfig()) {
  if (!note.trim() || note.length > 1000) throw new AppError('Seller feedback must be 1 to 1000 characters', 400);
  return seal(note, applicationId, ownerId, config, 'note');
}
export function decryptSellerNote(encrypted: EncryptedSellerFields, applicationId: string, ownerId: string, config = sellerEncryptionConfig()) {
  const note = open(encrypted, applicationId, ownerId, config, 'note');
  if (typeof note !== 'string' || note.length > 1000) throw new AppError('Seller feedback is unavailable', 503);
  return note;
}
