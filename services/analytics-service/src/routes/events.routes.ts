import { Router } from 'express';
import { ingestEvent } from '../controllers/events.controller.js';
import { authenticateProducer } from '../middleware/producer-auth.middleware.js';

const router = Router();

// POST /api/v1/analytics/events/ingest
router.post(['/ingest', '/'], authenticateProducer, ingestEvent);

export default router;
