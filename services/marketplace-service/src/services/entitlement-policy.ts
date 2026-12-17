/** Shared by model instances and plain database/API projections; malformed expiry never grants access. */
export function isEffective(entitlement: unknown): boolean {
  if (!entitlement || typeof entitlement !== 'object' || !('status' in entitlement) || entitlement.status !== 'active') return false;
  if (!('validUntil' in entitlement) || entitlement.validUntil === null || entitlement.validUntil === undefined) return true;
  const expiry = entitlement.validUntil;
  if (!(expiry instanceof Date) && typeof expiry !== 'string') return false;
  return new Date(expiry).getTime() > Date.now();
}
