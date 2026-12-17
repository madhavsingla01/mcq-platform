import { Router } from 'express';
import { protect, readToken } from '../middleware/auth.middleware.js';
import { requireActiveSession } from '../middleware/active-session.middleware.js';
import { AppError, notFoundHandler } from '../middleware/error.middleware.js';
import { readStudioReport } from '../services/studio-report.service.js';
import { readStudioSearchInsights } from '../services/studio-search-insights.service.js';
import { readStudioConversion, readStudioDownloads, readStudioRevenue } from '../services/studio-revenue.service.js';
import { readStudioTrends } from '../services/studio-trends.service.js';
import { readStudioRetention, readStudioRetentionBenchmark } from '../services/studio-retention.service.js';
import { readStudioChallenge } from '../services/studio-challenge.service.js';
import eventsRoutes from './events.routes.js';
import { readiness } from '../controllers/health.controller.js';

const router = Router();

router.get(['/health', '/ready'], readiness);

// Internal writes require a producer credential.
router.use('/events', eventsRoutes);

// Protected creator business routes (require authentication)
router.use(protect, requireActiveSession);

router.get('/studio/search-insights', async (req, res, next) => {
  try {
    if (!req.user) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json({
      success: true, data: await readStudioSearchInsights(req.user.id, req.query),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/studio/revenue', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json(await readStudioRevenue(token, req.query));
  } catch (error) {
    next(error);
  }
});

router.get('/studio/conversion', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json(await readStudioConversion(token, req.query));
  } catch (error) {
    next(error);
  }
});

router.get('/studio/downloads', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json(await readStudioDownloads(token, req.query));
  } catch (error) {
    next(error);
  }
});

router.get('/studio/trends', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token || !req.user) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: await readStudioTrends(req.user.id, token, req.query) });
  } catch (error) {
    next(error);
  }
});

router.get('/studio/retention', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json(await readStudioRetention(token, req.query));
  } catch (error) {
    next(error);
  }
});

router.get('/studio/retention-benchmark', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json(await readStudioRetentionBenchmark(token, req.query));
  } catch (error) {
    next(error);
  }
});

router.get('/studio/challenge', async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) throw new AppError('Not authenticated. Please log in.', 401);
    res.set('Cache-Control', 'private, no-store').json(await readStudioChallenge(token, req.query));
  } catch (error) {
    next(error);
  }
});

router.get(['/studio', '/overview', '/studio.csv'], async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token || !req.user) throw new AppError('Not authenticated. Please log in.', 401);
    const data = await readStudioReport(req.user.id, token, req.query);
    if (req.path === '/studio.csv') {
      const segmented = data.attemptSegments?.applied === true ||
        data.traffic?.selection === 'search' || data.traffic?.selection === 'unattributed';
      const header = 'date_utc,starts,completions,participants,submissions,abandonments,graded_answers,correct_answers,accuracy_percent,timed_completions,time_seconds' +
        (segmented ? '' : ',explore_impressions,explore_views') +
        (data.socialActivityAvailable ? ',likes_received,comments_received,link_shares_recorded' : '') +
        (data.publication ? ',quizzes_published,challenges_published' : '');
      const rows = data.daily.map(row => {
        const fields = [row.date, row.starts, row.completions, row.participants, row.submissions,
          row.abandonments, row.gradedAnswers, row.correctAnswers,
          row.gradedAnswers ? Number((100 * row.correctAnswers / row.gradedAnswers).toFixed(2)) : '',
          row.timedCompletions, row.seconds];
        if (!segmented) fields.push(row.impressions, row.attributedViews);
        if (data.socialActivityAvailable) fields.push(row.likesReceived, row.commentsReceived, row.linkSharesRecorded);
        if (data.publication) fields.push(row.quizzesPublished, row.challengesPublished);
        return fields.join(',');
      });
      res.attachment(`quizfocus-analytics-${data.range.from}-${data.range.to}.csv`).send([header, ...rows].join('\r\n'));
      return;
    }
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.use(notFoundHandler);

export default router;
