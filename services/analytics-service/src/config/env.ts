import dotenv from 'dotenv';
import { readProducerCredentials } from './producers.js';

dotenv.config();

/**
 * Validate and normalize environment configuration for analytics-service.
 * @param {Object} source - Environment variables map (defaults to process.env)
 * @returns {Object} Validated environment configuration
 */
export interface EnvSource {
  [key: string]: unknown;
  PORT?: string | number | undefined;
  NODE_ENV?: string | undefined;
  CLIENT_URL?: string | readonly unknown[] | undefined;
  JWT_SECRET?: string | undefined;
  MONGO_URI?: string | undefined;
  AUTH_SERVICE_URL?: string | undefined;
  MARKETPLACE_SERVICE_URL?: string | undefined;
  QUIZ_SERVICE_URL?: string | undefined;
  ATTEMPT_SERVICE_URL?: string | undefined;
}

function serviceOrigin(value: string, setting: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${setting} must be an HTTP or HTTPS origin`);
  }
  return url.origin;
}

export function validateEnv(source: EnvSource = process.env) {
  const portRaw = source.PORT !== undefined && source.PORT !== '' ? source.PORT : 5015;
  const PORT = Number(portRaw);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }

  const NODE_ENV = typeof source.NODE_ENV === 'string' ? source.NODE_ENV : '';
  if (!NODE_ENV) {
    throw new Error('NODE_ENV is required');
  }

  const clientUrlRaw = source.CLIENT_URL || '';
  const CLIENT_URL = (typeof clientUrlRaw === 'string' ? clientUrlRaw.split(',') : clientUrlRaw)
    .map((origin) => (typeof origin === 'string' ? origin.trim() : ''))
    .filter(Boolean);
  if (!CLIENT_URL.length) {
    throw new Error('CLIENT_URL must contain at least one allowed origin');
  }

  const jwtSecret = typeof source.JWT_SECRET === 'string' ? source.JWT_SECRET : '';
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is required');
  }
  if (Buffer.byteLength(jwtSecret) < 32) {
    throw new Error('JWT_SECRET must be at least 32 bytes');
  }

  const isProd = NODE_ENV === 'production';
  const isDev = NODE_ENV === 'development';

  if (
    isProd &&
    /default-jwt-secret|mcq-platform-jwt-secret-change-in-production|quizfocus-local-development-secret|replace-with-/i.test(jwtSecret)
  ) {
    throw new Error('JWT_SECRET must be a configured, non-placeholder secret in production');
  }

  const mongoUri = source.MONGO_URI ?? (isProd ? '' : 'mongodb://127.0.0.1:27018/quizfocus_analytics?directConnection=true');
  if (!mongoUri) throw new Error('MONGO_URI is required');

  if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
    throw new Error('MONGO_URI must be a valid MongoDB connection string');
  }

  return {
    PORT,
    NODE_ENV,
    CLIENT_URL,
    JWT_SECRET: jwtSecret,
    MONGO_URI: mongoUri,
    AUTH_SERVICE_URL: serviceOrigin(source.AUTH_SERVICE_URL || 'http://127.0.0.1:5001', 'AUTH_SERVICE_URL'),
    MARKETPLACE_SERVICE_URL: serviceOrigin(source.MARKETPLACE_SERVICE_URL || 'http://127.0.0.1:5013', 'MARKETPLACE_SERVICE_URL'),
    QUIZ_SERVICE_URL: serviceOrigin(source.QUIZ_SERVICE_URL || 'http://127.0.0.1:5002', 'QUIZ_SERVICE_URL'),
    ATTEMPT_SERVICE_URL: serviceOrigin(source.ATTEMPT_SERVICE_URL || 'http://127.0.0.1:5004', 'ATTEMPT_SERVICE_URL'),
    producerCredentials: readProducerCredentials(source, jwtSecret),
    isDev,
    isProd,
  };
}

export const env = validateEnv();
export default env;
