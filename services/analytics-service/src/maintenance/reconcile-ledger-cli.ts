import { mongo } from 'mongoose';
import { reconcileAnalyticsLedger } from './reconcile-ledger.js';

async function main() {
  const uri = process.env.ANALYTICS_RECONCILE_MONGO_URI;
  if (!uri) {
    console.error('Set ANALYTICS_RECONCILE_MONGO_URI to the Analytics database.');
    process.exitCode = 1;
    return;
  }
  try {
    const client = new mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    try {
      const result = await client.withSession({ snapshot: true }, session =>
        reconcileAnalyticsLedger(client.db(), session),
      );
      console.log(JSON.stringify(result, null, 2));
      if (result.eventsWithoutReceipt || result.receiptsWithoutEvent || result.receiptsWithDifferentMetadata) {
        process.exitCode = 2;
      }
    } finally {
      await client.close();
    }
  } catch {
    console.error('Unable to reconcile the Analytics ledger. Check connectivity and read permissions.');
    process.exitCode = 1;
  }
}

await main();
