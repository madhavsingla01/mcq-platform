import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import env from '../config/env.js';

const digest = (value: string) => createHash('sha256').update(value).digest();
const producers = env.producerCredentials.map(({ producer, events, credential }) => ({
  producer,
  events,
  digest: digest(credential),
}));

export const authenticateProducer: RequestHandler = (req, res, next) => {
  const token = /^Bearer ([A-Za-z0-9_-]{32,256})$/i.exec(req.get('authorization') ?? '')?.[1];
  const candidate = token ? digest(token) : undefined;
  const identity = candidate && producers.find((producer) => timingSafeEqual(producer.digest, candidate));
  if (!identity) {
    res.set('WWW-Authenticate', 'Bearer realm="analytics-ingest"');
    res.status(401).json({ success: false, message: 'Analytics producer authentication required' });
    return;
  }
  res.locals.analyticsProducer = identity;
  next();
};

export type ProducerLocals = {
  analyticsProducer: Pick<(typeof producers)[number], 'producer' | 'events'>;
};
