import mongoose from 'mongoose';
/**
 * QuizFocus Ingestion & Parser Service
 * Handles file uploads, MIME inspection, CSV/Excel/JSON parsing, and heuristic column mapping.
 */

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { connectDB } from './config/db.js';
import env from './config/env.js';
import { logger } from './utils/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { csrfProtection } from './middleware/csrf.middleware.js';
import uploadRoutes from './routes/upload.routes.js';
import parserRoutes from './routes/parser.routes.js';
import { recoverStalledImportJobs } from './services/parser/importPipeline.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure storage directories exist
const uploadDirs = ['uploads/temp', 'uploads/parsed', 'uploads/originals'];
uploadDirs.forEach((dir) => {
  const fullPath = path.join(__dirname, dir);
  if (!fs.existsSync(fullPath)) {
    fs.mkdirSync(fullPath, { recursive: true });
    logger.info(`Created directory: ${dir}`);
  }
});

const allowedOrigins = env.CLIENT_URL;

const app = express();


app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());
app.use(csrfProtection);

// Health check
app.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    service: 'parser-service', message: 'QuizFocus Parser Service. This port serves the API. Open the QuizFocus desktop app to use the website.',
    health: '/api/v1/health',
  });
});

app.get('/api/v1/health', (req, res) => {
  const healthy = mongoose.connection.readyState === 1;
  res.status(healthy ? 200 : 503).json({
    service: 'parser-service',
    status: healthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use('/api/v1/upload', uploadRoutes);
app.use('/api/v1/parser', parserRoutes);
app.use('/jobs', parserRoutes);

// Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

const start = async () => {
  try {
    await connectDB();
    recoverStalledImportJobs().catch((err) => logger.warn('Stalled job recovery warning:', err.message));
    app.listen(env.PORT, () => {
      logger.info(`🚀 Parser Service running on port ${env.PORT} [${env.NODE_ENV}]`);
    });
  } catch (err) {
    logger.error('Failed to start Parser Service:', err.message);
    process.exit(1);
  }
};

process.on('unhandledRejection', (err) => {
  logger.error('Unhandled Promise Rejection:', err);
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
});

if (env.NODE_ENV !== 'test') start();

export default app;
