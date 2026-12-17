import { Router } from 'express';
import {
  answerAttempt,
  getAttemptQuestions,
  getAttemptById,
  getAttemptReview,
  startAttempt,
  submitAttemptById,
  syncAttemptTime,
  getResultByAttemptId,
  getResult,
  getActiveAttempt,
  syncAttempt,
  submitAttempt,
} from '../controllers/attempt.controller.js';
import { dismissFromContinue, getInProgressAttempts, getSubmissionCalendar, getUserAttempts } from '../controllers/attemptHistory.controller.js';
import { protect, optionalAuth, requireAttemptActor } from '../middleware/auth.middleware.js';
import { validateObjectId } from '../middleware/validation.middleware.js';
import { resolveQuizIdentifier } from '../middleware/quizIdentifier.middleware.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { readQuizRetention } from '../services/quiz/quizRetention.service.js';
import { readRetentionBenchmark } from '../services/quiz/retentionBenchmark.service.js';
import { readChallengeReport } from '../services/quiz/challengeReport.service.js';

const router = Router();

function requiredId(value: string | undefined, field: 'quizId' | 'challengeId') {
  if (!value) throw new AppError(`Invalid ${field}`, 400);
  return value;
}

// Standard attempt operations
router.get('/', optionalAuth, getUserAttempts);
router.get('/my-attempts', optionalAuth, getUserAttempts);
router.get('/user', optionalAuth, getUserAttempts);
router.post('/start', optionalAuth, resolveQuizIdentifier, startAttempt);
router.get('/studio-retention/:quizId', protect, validateObjectId('quizId'), catchAsync(async (req, res) => {
  const data = await readQuizRetention(requiredId(req.params.quizId, 'quizId'), requireAttemptActor(req)._id.toHexString(), req.query);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}));
router.get('/studio-retention-benchmark/:quizId', protect, validateObjectId('quizId'), catchAsync(async (req, res) => {
  const data = await readRetentionBenchmark(requiredId(req.params.quizId, 'quizId'), requireAttemptActor(req)._id.toHexString());
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}));
router.get('/studio-challenge/:challengeId', protect, validateObjectId('challengeId'), catchAsync(async (req, res) => {
  const data = await readChallengeReport(requiredId(req.params.challengeId, 'challengeId'), requireAttemptActor(req)._id.toHexString(), req.query);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}));
router.get('/in-progress', protect, getInProgressAttempts);
router.patch('/:id/dismiss-from-continue', protect, validateObjectId('id'), dismissFromContinue);
router.get('/submission-calendar', protect, getSubmissionCalendar);
router.get('/:id/questions', validateObjectId('id'), optionalAuth, getAttemptQuestions);
router.get('/:id/result', validateObjectId('id'), optionalAuth, getResultByAttemptId);
router.get('/:id/review', validateObjectId('id'), optionalAuth, getAttemptReview);
router.post('/:id/answer', validateObjectId('id'), optionalAuth, answerAttempt);
router.post('/:id/sync-time', validateObjectId('id'), optionalAuth, syncAttemptTime);
router.post('/:id/submit', validateObjectId('id'), optionalAuth, submitAttemptById);
router.get('/:id', validateObjectId('id'), optionalAuth, getAttemptById);

// Aliases for /api/v1/quiz/attempts/:attemptId/result and /api/v1/quiz/:id/attempt
router.get('/attempts/:attemptId/result', validateObjectId('attemptId'), optionalAuth, getResultByAttemptId);
router.get('/:id/attempt/active', optionalAuth, resolveQuizIdentifier, getActiveAttempt);
router.post('/:id/attempt', optionalAuth, resolveQuizIdentifier, startAttempt);
router.put('/:id/attempt/:attemptId', validateObjectId('attemptId'), optionalAuth, resolveQuizIdentifier, submitAttempt);
router.put('/:id/attempt/:attemptId/sync-progress', validateObjectId('attemptId'), optionalAuth, resolveQuizIdentifier, syncAttempt);
router.post('/:id/attempt/:attemptId/sync-progress', validateObjectId('attemptId'), optionalAuth, resolveQuizIdentifier, syncAttempt);
router.get('/:id/attempt/:attemptId/result', validateObjectId('attemptId'), optionalAuth, resolveQuizIdentifier, getResult);

export default router;
