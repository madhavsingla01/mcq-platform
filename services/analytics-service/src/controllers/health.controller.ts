import type { RequestHandler } from 'express';
import { isAnalyticsDatabaseReady } from '../config/db.js';

export const liveness: RequestHandler = (_req, res) => {
  res.json({ service: 'analytics-service', status: 'healthy', timestamp: new Date().toISOString() });
};

export const readiness: RequestHandler = async (_req, res) => {
  let ready = false;
  try {
    ready = await isAnalyticsDatabaseReady();
  } catch {
    // Gateway and deployment probes receive a bounded, non-sensitive failure response.
  }
  res.status(ready ? 200 : 503).json({
    service: 'analytics-service',
    status: ready ? 'healthy' : 'unavailable',
    ready,
    timestamp: new Date().toISOString(),
  });
};
