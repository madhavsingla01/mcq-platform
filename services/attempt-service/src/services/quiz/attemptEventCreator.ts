import mongoose from 'mongoose';

/** Creator-scoped analytics requires a real creator; legacy guest sources may have none. */
export function attemptEventCreatorId(value: unknown): string | null {
  if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
  if (typeof value === 'string' && /^[a-f\d]{24}$/i.test(value)) return value.toLowerCase();
  return null;
}
