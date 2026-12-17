import { Router } from 'express';
import { receiveMarketplaceNotification } from '../../../../packages/social-core/src/controllers/marketplaceNotifications.controller.js';
const router = Router();
router.post('/marketplace-events', receiveMarketplaceNotification);
export default router;
