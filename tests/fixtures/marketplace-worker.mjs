// Disposable-stack entry point: keep the provider adapter in test mode while exercising the real worker.
import { start } from '../../services/marketplace-service/dist/server.js';
import { startOutboxWorker } from '../../services/marketplace-service/dist/services/outbox.service.js';
import { flushModerationReceipts } from '../../services/marketplace-service/dist/services/moderation-delivery.service.js';
import { flushCommerceReceipts } from '../../services/marketplace-service/dist/services/commerce-delivery.service.js';

if (process.env.NODE_ENV !== 'test' || !/^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/.test(process.env.MONGO_URI || '')) {
  throw new Error('The Marketplace fixture requires an isolated verification database');
}
await start();
startOutboxWorker(250, async () => { await flushModerationReceipts(); await flushCommerceReceipts(); });
