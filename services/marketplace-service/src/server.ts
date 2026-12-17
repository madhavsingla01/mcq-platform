import type { Server } from 'node:http';
import express, { type RequestHandler } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import env from './config/env.js';
import logger from './utils/logger.js';
import { connectDB, disconnectDB } from './config/db.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import marketplaceRoutes from './routes/marketplace.routes.js';
import { reconcileOutstandingOrders, stripeWebhook } from './routes/commerce.routes.js';
import MarketplaceVisit from './models/MarketplaceVisit.model.js';
import { startOutboxWorker, stopOutboxWorker, OutboxEvent } from './services/outbox.service.js';
import { flushModerationReceipts } from './services/moderation-delivery.service.js';
import { flushCommerceReceipts } from './services/commerce-delivery.service.js';
import MarketplaceListing from './models/MarketplaceListing.model.js';
import SellerProfile from './models/SellerProfile.model.js';
import MarketplaceOrder from './models/MarketplaceOrder.model.js';
import SellerApplication from './models/SellerApplication.model.js';
import SellerAccount from './models/SellerAccount.model.js';
import SellerVerification from './models/SellerVerification.model.js';
import SellerStore from './models/SellerStore.model.js';
import { flushSellerReceipts } from './services/seller-events.service.js';
import { flushDuplicateAuditReceipts } from './services/listing-duplicate-audit.service.js';
import MarketplacePurchaseVersion from './models/MarketplacePurchaseVersion.model.js';
import MarketplaceSourcePreparation from './models/MarketplaceSourcePreparation.model.js';
import sellerVerificationWebhooks from './routes/seller-verification-webhooks.routes.js';

const app = express();


app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
  })
);

app.post('/api/v1/marketplace/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }), stripeWebhook);
app.use('/api/v1/marketplace/webhooks/seller-verification', sellerVerificationWebhooks);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Top-level health and readiness probes
const probeHandler: RequestHandler = (req, res) => {
  res.status(200).json({
    service: 'marketplace-service',
    status: 'healthy',
    timestamp: new Date().toISOString(),
  });
};

app.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    service: 'marketplace-service', message: 'QuizFocus Marketplace Service. This port serves the API. Open the QuizFocus desktop app to use the website.',
    health: '/api/v1/health',
  });
});

app.get('/health', probeHandler);
app.get('/ready', probeHandler);
app.get('/api/v1/health', probeHandler);
app.get('/api/v1/ready', probeHandler);

// Mount domain routes under /api/v1/marketplace
app.use('/api/v1/marketplace', marketplaceRoutes);

// Catch-all 404 and global error handling
app.use(notFoundHandler);
app.use(errorHandler);

let server: Server | null = null;
let stopping = false;
let reconciliationTimer: NodeJS.Timeout | null = null;

export const shutdown = async (exitProcess = true) => {
  if (stopping) return;
  stopping = true;
  stopOutboxWorker();
  if (reconciliationTimer) { clearInterval(reconciliationTimer); reconciliationTimer = null; }

  logger.info('Shutting down Marketplace Service...');

  const deadline = setTimeout(() => {
    logger.warn('Shutdown deadline reached, forcing exit.');
    if (exitProcess) process.exit(1);
  }, 10000);
  deadline.unref();

  try {
    if (server) {
      const current = server;
      current.closeIdleConnections();
      await new Promise<void>((resolve, reject) => current.close(error => error ? reject(error) : resolve()));
      server = null;
      logger.info('HTTP server closed.');
    }
    await disconnectDB();
  } catch (err) {
    logger.error('Error during HTTP server drain or DB disconnect:', err);
  } finally {
    clearTimeout(deadline);
    stopping = false;
    if (exitProcess) process.exit(0);
  }
};

export const start = async (port = env.PORT) => {
  stopping = false;
  try {
    await connectDB();
    await MarketplaceVisit.init();
    await OutboxEvent.init();
    await Promise.all([MarketplaceListing.init(), SellerProfile.init(), MarketplaceOrder.init(), SellerApplication.init(), SellerAccount.init(), SellerVerification.init(), SellerStore.init(), MarketplacePurchaseVersion.init(), MarketplaceSourcePreparation.init()]);
  } catch (err) {
    logger.error('Database connection failed during startup:', err instanceof Error ? err.message : err);
    if (process.env.NODE_ENV !== 'test') {
      throw err;
    }
  }

  return new Promise<Server>((resolve, reject) => {
    try {
      const listening = app.listen(port, () => {
        if (env.NODE_ENV !== 'test') startOutboxWorker(5000, async () => {
          await flushModerationReceipts();
          await flushCommerceReceipts();
          await flushSellerReceipts();
          await flushDuplicateAuditReceipts();
        });
        logger.info(`🚀 Marketplace Service running on port ${port} [${env.NODE_ENV}]`);
        if (env.NODE_ENV !== 'test' && !reconciliationTimer) {
          reconciliationTimer = setInterval(() => {
            void reconcileOutstandingOrders().catch(error => logger.error('Marketplace reconciliation failed:', error));
          }, 5 * 60_000);
          reconciliationTimer.unref();
        }
        resolve(listening);
      });

      server = listening;
      listening.on('error', (err) => {
        logger.error('Marketplace Service error:', err.message);
        reject(err);
      });
    } catch (err) {
      reject(err);
    }
  });
};

process.once('SIGINT', () => shutdown(true));
process.once('SIGTERM', () => shutdown(true));

process.on('unhandledRejection', (err) => {
  logger.error('Unhandled Promise Rejection:', err);
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
});

if (process.env.NODE_ENV !== 'test') {
  start().catch((err) => {
    logger.error('Failed to start Marketplace Service:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

export { app };
export default app;
