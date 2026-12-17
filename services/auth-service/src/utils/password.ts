import { AppError } from '../middleware/error.middleware.js';

export function validateNewPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < 6) {
    throw new AppError('Password must be at least 6 characters', 400);
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new AppError('Password must be at most 72 UTF-8 bytes', 400);
  }
}
