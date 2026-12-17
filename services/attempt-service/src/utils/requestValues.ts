export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Accept numbers and legacy scalar form values without coercing objects. */
export function scalarNumber(value: unknown): number {
  return value === null || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
    ? Number(value) : Number.NaN;
}

export function cookiesFrom(request: { cookies?: unknown }): Record<string, unknown> {
  return isRecord(request.cookies) ? request.cookies : {};
}
