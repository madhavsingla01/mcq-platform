import type { Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/error.middleware.js';

export function requireUser(req: Request) {
  if (!req.user) throw new AppError('Authentication session unavailable', 401);
  return req.user;
}

export function database() {
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Marketplace datastore unavailable', 503);
  return db;
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function identifier(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
  if (record(value) && value._id !== value) return identifier(value._id);
  return '';
}

export function hasErrorCode(error: unknown, code: number): boolean {
  return record(error) && error.code === code;
}
