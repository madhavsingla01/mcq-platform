import type { Request, Response, NextFunction } from 'express';
import type { ProducerLocals } from '../middleware/producer-auth.middleware.js';
import { IngestionEnvelopeSchema } from '../validators/events.validator.js';
import { recordAnalyticsEvent } from '../services/event-ingestion.service.js';

export const ingestEvent = async (req: Request<Record<string, string>, unknown, unknown>, res: Response<unknown, ProducerLocals>, next: NextFunction): Promise<void> => {
  try {
    // Validate the envelope before touching the database.
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        success: false,
        message: 'Invalid payload: request body must be a JSON object',
        errors: ['Request body missing or malformed'],
      });
      return;
    }

    const parseResult = IngestionEnvelopeSchema.safeParse(req.body);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
      res.status(400).json({
        success: false,
        message: issues[0] || 'Invalid event envelope',
        errors: issues,
      });
      return;
    }

    const envelope = parseResult.data;
    const identity = res.locals.analyticsProducer;
    if (identity.producer !== envelope.producer || !identity.events.includes(envelope.eventType)) {
      res.status(403).json({ success: false, message: 'Producer is not authorized for this event' });
      return;
    }

    const { duplicate } = await recordAnalyticsEvent(envelope);
    const result = { processed: true, duplicate, eventId: envelope.eventId };
    res.status(200).json({
      success: true,
      ...result,
      message: duplicate ? 'Duplicate event detected, skipped processing' : 'Event processed successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
