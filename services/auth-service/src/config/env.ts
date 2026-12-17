import dotenv from 'dotenv';
dotenv.config();

const env = {
  PORT: Number(process.env.PORT),
  AUTH_TRUST_PROXY_HOPS: Number(process.env.AUTH_TRUST_PROXY_HOPS ?? 0),
  AUTH_SECURITY_AUDIT_RETENTION_DAYS: Number(process.env.AUTH_SECURITY_AUDIT_RETENTION_DAYS ?? 90),
  AUTH_ACCOUNT_CLEANUP_INTERVAL_MS: Number(process.env.AUTH_ACCOUNT_CLEANUP_INTERVAL_MS ?? 5000),
  AUTH_TERMS_VERSION: process.env.AUTH_TERMS_VERSION?.trim() || '',
  AUTH_TERMS_URL: process.env.AUTH_TERMS_URL?.trim() || '',
  AUTH_PRIVACY_VERSION: process.env.AUTH_PRIVACY_VERSION?.trim() || '',
  AUTH_PRIVACY_URL: process.env.AUTH_PRIVACY_URL?.trim() || '',
  ANALYTICS_SERVICE_URL: process.env.ANALYTICS_SERVICE_URL || 'http://127.0.0.1:5015',
  ANALYTICS_AUTH_INGEST_KEY: process.env.ANALYTICS_AUTH_INGEST_KEY || '',
  NODE_ENV: process.env.NODE_ENV || '',
  MONGO_URI: process.env.MONGO_URI || '',
  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '',
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '',
  CLIENT_URL: (process.env.CLIENT_URL || '').split(',').map((origin) => origin.trim()).filter(Boolean),
  isDev: process.env.NODE_ENV === 'development',
  isProd: process.env.NODE_ENV === 'production',
};

if (!Number.isInteger(env.PORT) || env.PORT < 1 || env.PORT > 65535) throw new Error('PORT must be an integer from 1 to 65535');
if (!Number.isInteger(env.AUTH_TRUST_PROXY_HOPS) || env.AUTH_TRUST_PROXY_HOPS < 0 || env.AUTH_TRUST_PROXY_HOPS > 1) {
  throw new Error('AUTH_TRUST_PROXY_HOPS must be 0 or 1');
}
if (!Number.isInteger(env.AUTH_SECURITY_AUDIT_RETENTION_DAYS) || env.AUTH_SECURITY_AUDIT_RETENTION_DAYS < 1 || env.AUTH_SECURITY_AUDIT_RETENTION_DAYS > 3650) {
  throw new Error('AUTH_SECURITY_AUDIT_RETENTION_DAYS must be an integer from 1 to 3650');
}
if (!Number.isInteger(env.AUTH_ACCOUNT_CLEANUP_INTERVAL_MS) || env.AUTH_ACCOUNT_CLEANUP_INTERVAL_MS < 1000 || env.AUTH_ACCOUNT_CLEANUP_INTERVAL_MS > 60000) {
  throw new Error('AUTH_ACCOUNT_CLEANUP_INTERVAL_MS must be an integer from 1000 to 60000');
}
for (const key of ['NODE_ENV', 'MONGO_URI', 'JWT_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN'] as const) if (!env[key]) throw new Error(`${key} is required`);
if (!env.CLIENT_URL.length) throw new Error('CLIENT_URL must contain at least one allowed origin');

const jwtSecret = env.JWT_SECRET;
if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32 || /default-jwt-secret|mcq-platform-jwt-secret-change-in-production|quizfocus-local-development-secret|replace-with-/i.test(jwtSecret)) {
  throw new Error('JWT_SECRET must be a configured, non-placeholder secret of at least 32 bytes');
}
if (!env.JWT_REFRESH_SECRET || Buffer.byteLength(env.JWT_REFRESH_SECRET) < 32 || /default-refresh-secret|mcq-platform-refresh-secret-change-in-production|replace-with-/i.test(env.JWT_REFRESH_SECRET)) {
  throw new Error('JWT_REFRESH_SECRET must be a configured, non-placeholder secret of at least 32 bytes');
}
if (env.JWT_REFRESH_SECRET === env.JWT_SECRET) throw new Error('Access and refresh tokens require distinct signing secrets');
if (env.ANALYTICS_AUTH_INGEST_KEY && !/^[A-Za-z0-9_-]{32,256}$/.test(env.ANALYTICS_AUTH_INGEST_KEY)) {
  throw new Error('ANALYTICS_AUTH_INGEST_KEY must contain 32–256 URL-safe characters');
}
try {
  const analyticsUrl = new URL(env.ANALYTICS_SERVICE_URL);
  if (!['http:', 'https:'].includes(analyticsUrl.protocol) || analyticsUrl.username || analyticsUrl.password ||
      analyticsUrl.pathname !== '/' || analyticsUrl.search || analyticsUrl.hash) {
    throw new Error();
  }
} catch {
  throw new Error('ANALYTICS_SERVICE_URL must be a secure service origin');
}

export default env;
