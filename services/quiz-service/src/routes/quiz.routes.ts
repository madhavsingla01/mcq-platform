import { validateQuestionMedia } from '../services/questionMedia.service.js';
import { catchAsync } from '../middleware/error.middleware.js';
import { Router } from 'express';
import {
  listQuizRevisions,
  getQuizRevision,
  restoreQuizRevision,
} from '../controllers/quizRevision.controller.js';
import { generateQuiz } from '../controllers/quizGeneration.controller.js';
import { getQuizAnalytics, getQuizAttempts, getChallengeLeaderboard } from '../controllers/quizReports.controller.js';
import { getQuiz, getIntegrationQuiz, getQuizByCode, getQuizQuestions, getMyQuizzes } from '../controllers/quizRead.controller.js';
import { deleteQuiz, updateQuiz, uploadQuizCover, removeQuizCover } from '../controllers/quizWrite.controller.js';
import { commitImportDraft, getIntegrationImportQuestions } from '../controllers/quizImport.controller.js';
import {
  createChallenge,
  getDrafts,
  getDraftById,
  updateDraft,
  appendIntegrationQuizQuestions,
  validateIntegrationQuizDraft,
  publishDraft,
  duplicateDraft,
  deleteDraft,
  saveManualDraft,
} from '../controllers/quizDraft.controller.js';
import {
  listBankQuestions,
  createBankQuestion,
  getBankQuestionById,
  updateBankQuestion,
  deleteBankQuestion,
  saveQuestionsFromQuiz,
  copyBankQuestionToQuiz,
} from '../controllers/questionBank.controller.js';
import { optionalAuth, protect } from '../middleware/auth.middleware.js';
import { validateObjectId, validateQuizIdentifier } from '../middleware/validation.middleware.js';
import { readPublicDiscoveryCatalog, recordExploreActivity } from '../controllers/discovery-events.controller.js';
import { isRecord } from '../utils/requestValues.js';
import { createSourceRelease, getSourceRelease } from '../controllers/sourceRelease.controller.js';

const router = Router();

router.post('/:id/source-releases', protect, validateObjectId('id'), createSourceRelease);
router.get('/:id/source-releases/:releaseId', protect, validateObjectId('id'), validateObjectId('releaseId'), getSourceRelease);

router.post('/generate', optionalAuth, generateQuiz);
router.post('/imports/commit', protect, commitImportDraft);
router.get('/imports/:id/questions', protect, validateObjectId('id'), getIntegrationImportQuestions);
router.post('/challenge', protect, createChallenge);
router.post('/manual', protect, saveManualDraft);
router.post('/media-validation', protect, catchAsync(async (req, res) => {
  if (!isRecord(req.body) || !Array.isArray(req.body.questions)) return res.status(400).json({ success: false, message: 'questions array is required' });
  const questions = await validateQuestionMedia(req.body.questions, req, { draft: req.body.draft === true });
  res.json({ success: true, data: { questions } });
}));
router.get('/my', protect, getMyQuizzes);
router.get('/my/:id', protect, validateObjectId('id'), getIntegrationQuiz);
router.get('/discovery/catalog', protect, catchAsync(readPublicDiscoveryCatalog));
router.post('/:id/explore-activity', protect, validateObjectId('id'), catchAsync(recordExploreActivity));

// Dedicated Draft Management Endpoints
router.get('/drafts', protect, getDrafts);
router.get('/drafts/:id', validateObjectId('id'), protect, getDraftById);
router.put('/drafts/:id', validateObjectId('id'), protect, updateDraft);
router.post('/drafts/:id/questions', protect, validateObjectId('id'), appendIntegrationQuizQuestions);
router.post('/drafts/:id/validate', protect, validateObjectId('id'), validateIntegrationQuizDraft);
router.post('/drafts/:id/publish', validateObjectId('id'), protect, publishDraft);
router.post('/drafts/:id/duplicate', validateObjectId('id'), protect, duplicateDraft);
router.delete('/drafts/:id', validateObjectId('id'), protect, deleteDraft);

// Question Bank Endpoints (Owner-scoped, Reusable Questions, Copy-on-Use)
router.use('/bank', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.get('/bank', protect, listBankQuestions);
router.post('/bank', protect, createBankQuestion);
router.get('/bank/:id', validateObjectId('id'), protect, getBankQuestionById);
router.put('/bank/:id', validateObjectId('id'), protect, updateBankQuestion);
router.delete('/bank/:id', validateObjectId('id'), protect, deleteBankQuestion);
router.post('/bank/from-quiz/:quizId', validateObjectId('quizId'), protect, saveQuestionsFromQuiz);
router.post('/bank/use/:id', validateObjectId('id'), protect, copyBankQuestionToQuiz);

// Lookup quiz directly by symbolic code (e.g., !QZ-XXXXXX, QZ-XXXXXX)
router.get('/code/:quizCode', optionalAuth, getQuizByCode);

router.get('/:id', validateQuizIdentifier('id'), optionalAuth, getQuiz);
router.get('/:id/revisions', validateQuizIdentifier('id'), protect, listQuizRevisions);
router.get('/:id/revisions/:revisionId', validateQuizIdentifier('id'), validateObjectId('revisionId'), protect, getQuizRevision);
router.post('/:id/revisions/:revisionId/restore', validateQuizIdentifier('id'), validateObjectId('revisionId'), protect, restoreQuizRevision);
router.get('/:id/leaderboard', validateQuizIdentifier('id'), optionalAuth, getChallengeLeaderboard);
router.put('/:id', validateQuizIdentifier('id'), protect, updateQuiz);
router.post('/:id/cover', validateQuizIdentifier('id'), protect, uploadQuizCover);
router.delete('/:id/cover', validateQuizIdentifier('id'), protect, removeQuizCover);
router.delete('/:id', validateQuizIdentifier('id'), protect, deleteQuiz);
router.get('/:id/analytics', validateQuizIdentifier('id'), optionalAuth, getQuizAnalytics);
router.get('/:id/attempts', validateQuizIdentifier('id'), protect, getQuizAttempts);
router.get('/:id/questions', validateQuizIdentifier('id'), optionalAuth, getQuizQuestions);

export default router;
