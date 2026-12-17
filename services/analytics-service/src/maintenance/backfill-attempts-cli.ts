import { createHash } from 'node:crypto';
import mongoose, { mongo } from 'mongoose';
import { connectDB, disconnectDB, supportsAnalyticsTransactions } from '../config/db.js';
import { initializeAnalyticsModels } from '../models/index.js';
import { fingerprintAnalyticsEvent, recordAnalyticsEvent } from '../services/event-ingestion.service.js';
import { parseHistoryWindow, scanAttemptHistory } from './attempt-history.js';
import { attemptCountBaseline, reconcileAttemptCounts } from './reconcile-attempt-counts.js';

async function run(write: boolean) {
  const sourceUri = process.env.ANALYTICS_BACKFILL_SOURCE_URI;
  const targetUri = process.env.ANALYTICS_BACKFILL_TARGET_URI;
  const compareUri = process.env.ANALYTICS_BACKFILL_COMPARE_URI;
  if (!sourceUri || (write && !targetUri)) throw new Error('Configure the backfill source and write target');
  const window = parseHistoryWindow(process.env.ANALYTICS_BACKFILL_FROM, process.env.ANALYTICS_BACKFILL_TO);
  const source = new mongo.MongoClient(sourceUri, { serverSelectionTimeoutMS: 5000 });
  const compare = compareUri ? new mongo.MongoClient(compareUri, { serverSelectionTimeoutMS: 5000 }) : undefined;

  try {
    const sourceDb = source.db();
    const collections = await sourceDb.listCollections(
      { name: { $in: ['attempts', 'quizzes'] } }, { nameOnly: true, authorizedCollections: true },
    ).toArray();
    if (collections.length !== 2) throw new Error('The source must expose Attempt and Quiz records');
    const baseline = attemptCountBaseline();
    const skipped: Record<string, number> = {};
    const expected: Record<string, number> = {};
    let inserted = 0;
    let duplicates = 0;
    let targetDb: mongo.Db | undefined;
    const manifest = { from: window.from.toISOString(), to: window.to.toISOString(), sourceDatabase: sourceDb.databaseName };
    const sourceHosts = source.options.srvHost ?? source.options.hosts.map(host => host.toString()).sort();
    const manifestHash = createHash('sha256').update(JSON.stringify({ ...manifest, sourceHosts })).digest('hex');
    if (write && targetUri) {
      const candidate = new mongo.MongoClient(targetUri).db().databaseName;
      if (candidate === sourceDb.databaseName || candidate === compare?.db().databaseName ||
          !/^quizfocus_analytics_backfill_[a-z0-9_]+$/.test(candidate)) {
        throw new Error('Select a separate Analytics backfill database');
      }
      await connectDB(targetUri);
      if (!supportsAnalyticsTransactions() || !mongoose.connection.db) throw new Error('Target storage requires transactions');
      targetDb = mongoose.connection.db;
      const runs = targetDb.collection<{ _id: string; hash: string }>('analytics_backfill_scope');
      const scope = await runs.findOneAndUpdate(
        { _id: 'attempt-history-v1' }, { $setOnInsert: { hash: manifestHash, ...manifest } }, { upsert: true, returnDocument: 'after' },
      );
      if (scope?.hash !== manifestHash) throw new Error('This target belongs to a different backfill window');
      await initializeAnalyticsModels();
    }

    const sourceDigest = createHash('sha256');
    for await (const row of scanAttemptHistory(sourceDb, window)) {
      if ('skip' in row && row.skip) {
        skipped[row.skip] = (skipped[row.skip] ?? 0) + 1;
        continue;
      }
      if (!row.event) continue;
      const event = row.event;
      baseline.record(event);
      expected[event.eventType] = (expected[event.eventType] ?? 0) + 1;
      sourceDigest.update(fingerprintAnalyticsEvent(event));
      if (targetDb) {
        const result = await recordAnalyticsEvent(event);
        if (result.duplicate) duplicates += 1;
        else inserted += 1;
      }
    }

    const rebuilt = targetDb ? await reconcileAttemptCounts(targetDb, baseline, window, true) : undefined;
    const existing = compare ? await reconcileAttemptCounts(compare.db(), baseline, window) : undefined;
    const differences = [rebuilt, existing].some(result =>
      result && Object.values(result).some(report => report.differingRows > 0),
    );
    return { manifest, mode: write ? 'write' : 'dry-run', expected, skipped, inserted, duplicates,
      sourceDigest: sourceDigest.digest('hex'), rebuilt, existing, differences };
  } finally {
    await Promise.all([source.close(), compare?.close(), disconnectDB()]);
  }
}

try {
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== '--write')) throw new Error('The only supported flag is --write');
  const result = await run(flags.includes('--write'));
  console.log(JSON.stringify(result, null, 2));
  if (result.differences) process.exitCode = 2;
} catch {
  console.error('Analytics backfill stopped. Check the UTC date window, read access, and the target database scope.');
  process.exitCode = 1;
}
