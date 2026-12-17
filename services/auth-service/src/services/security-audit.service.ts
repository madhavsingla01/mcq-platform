import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import type { Request } from 'express';
import env from '../config/env.js';

type SessionAuditEvent = 'register' | 'login' | 'logout' | 'refresh' | 'password_change' |
  'email_change' | 'email_verification' | 'session_revocation' | 'account_deletion' | 'password_reset';
type AuditOutcome = 'succeeded' | 'denied' | 'verification_required' | 'revoked';

interface SecurityAuditEntry {
  _id?: Types.ObjectId | string;
  event: SessionAuditEvent | 'account_cleanup';
  outcome: AuditOutcome;
  actorId?: string;
  requestId?: string;
  createdAt: Date;
  expiresAt: Date;
}

function events() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Auth security audit requires a database connection');
  return db.collection<SecurityAuditEntry>('authsecurityaudits');
}

export async function initializeSecurityAudit() {
  await Promise.all([
    events().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    events().createIndex({ createdAt: -1, _id: -1 }),
  ]);
}

export async function auditSession(req: Pick<Request, 'get'>, event: SessionAuditEvent, outcome: AuditOutcome, userId?: Types.ObjectId | string) {
  const requestId = req.get('x-request-id');
  const createdAt = new Date();
  const entry = {
    event,
    outcome,
    ...(userId ? { actorId: String(userId) } : {}),
    ...(requestId && /^[\w.-]{1,100}$/.test(requestId) ? { requestId } : {}),
  };
  console.info(JSON.stringify({ category: 'identity-security', ...entry, at: createdAt.toISOString() }));
  try {
    const expiresAt = new Date(createdAt.getTime() + env.AUTH_SECURITY_AUDIT_RETENTION_DAYS * 86400000);
    await events().insertOne({ ...entry, createdAt, expiresAt });
  } catch {
    console.error(JSON.stringify({ category: 'identity-security', event: 'audit_persistence_failed' }));
  }
}

/** Cleanup must not discard its durable task until this idempotent completion event is stored. */
export async function auditAccountCleanup(userId: Types.ObjectId | string) {
  const createdAt = new Date();
  const entry = { event: 'account_cleanup', outcome: 'succeeded', actorId: String(userId) } satisfies
    Pick<SecurityAuditEntry, 'event' | 'outcome' | 'actorId'>;
  const expiresAt = new Date(createdAt.getTime() + env.AUTH_SECURITY_AUDIT_RETENTION_DAYS * 86400000);
  const result = await events().updateOne({ _id: `account-cleanup:${String(userId)}` },
    { $setOnInsert: { ...entry, createdAt, expiresAt } }, { upsert: true });
  if (result.upsertedCount) console.info(JSON.stringify({ category: 'identity-security', ...entry, at: createdAt.toISOString() }));
}
