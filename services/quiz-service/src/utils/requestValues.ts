export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function cookiesFrom(request: { cookies?: unknown }): Record<string, unknown> {
  return isRecord(request.cookies) ? request.cookies : {};
}
