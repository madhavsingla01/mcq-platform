import { createSocialServiceApp, startSocialService } from '../../../packages/social-core/src/serviceApp.js';
import socialRoutes from './routes/social.routes.js';
import internalRoutes from './routes/internal.routes.js';
import Notification from '../../../packages/social-core/src/models/Notification.model.js';

const app = createSocialServiceApp('social-feed-service', socialRoutes, internalRoutes);
startSocialService(app, 'social-feed-service', () => Notification.init());

export default app;
