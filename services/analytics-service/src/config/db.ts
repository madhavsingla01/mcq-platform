import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

let isListening = false;
let transactionCapable = false;

export const supportsAnalyticsTransactions = () => transactionCapable && mongoose.connection.readyState === 1;

export async function isAnalyticsDatabaseReady(): Promise<boolean> {
  const { db, readyState } = mongoose.connection;
  if (!db || readyState !== 1) return false;
  const hello: unknown = await db.admin().command({ hello: 1 }, { timeoutMS: 1000 });
  if (typeof hello !== 'object' || hello === null) return false;
  transactionCapable = ('setName' in hello && typeof hello.setName === 'string') ||
    ('msg' in hello && hello.msg === 'isdbgrid');
  return transactionCapable && 'isWritablePrimary' in hello && hello.isWritablePrimary === true;
}

/**
 * Connect to MongoDB with standard QuizFocus connection pooling options.
 * @param {string} uri - Analytics MongoDB connection URI
 * @returns {Promise<typeof mongoose>}
 */
export const connectDB = async (uri: string) => {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  try {
    const conn = await mongoose.connect(uri, {
      maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE ?? 10),
      minPoolSize: 0,
      maxIdleTimeMS: 30000,
      waitQueueTimeoutMS: 5000,
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    logger.info(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    if (!(await isAnalyticsDatabaseReady())) {
      logger.warn('Analytics event processing requires a writable MongoDB replica set or sharded cluster.');
    }

    if (!isListening) {
      mongoose.connection.on('error', (err) => {
        logger.error('MongoDB connection error:', err.message);
      });

      mongoose.connection.on('disconnected', () => {
        logger.warn('MongoDB disconnected.');
      });
      isListening = true;
    }

    return conn;
  } catch (error) {
    logger.error('MongoDB connection failed:', error instanceof Error ? error.message : error);
    throw error;
  }
};

/**
 * Disconnect cleanly from MongoDB.
 * @returns {Promise<void>}
 */
export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    transactionCapable = false;
    logger.info('MongoDB disconnected cleanly.');
  }
};

export default connectDB;
