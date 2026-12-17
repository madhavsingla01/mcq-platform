import { Router } from 'express';
import { getQuizAnalytics, getQuizAttempts } from '../controllers/quizReports.controller.js';
import { getQuiz, getQuizQuestions, listQuizzes } from '../controllers/quizRead.controller.js';
import { createQuiz, deleteQuiz, updateQuiz } from '../controllers/quizWrite.controller.js';
import { createChallenge, saveManualDraft } from '../controllers/quizDraft.controller.js';
import { optionalAuth, protect } from '../middleware/auth.middleware.js';
import { validateQuizIdentifier } from '../middleware/validation.middleware.js';

const router = Router();

router.get('/', optionalAuth, listQuizzes);
router.post('/challenge', protect, createChallenge);
router.post('/manual', protect, saveManualDraft);
router.post('/', protect, createQuiz);
router.get('/:id', validateQuizIdentifier('id'), optionalAuth, getQuiz);
router.put('/:id', validateQuizIdentifier('id'), protect, updateQuiz);
router.put('/:id/settings', validateQuizIdentifier('id'), protect, updateQuiz);
router.delete('/:id', validateQuizIdentifier('id'), protect, deleteQuiz);
router.get('/:id/questions', validateQuizIdentifier('id'), optionalAuth, getQuizQuestions);
router.get('/:id/analytics', validateQuizIdentifier('id'), optionalAuth, getQuizAnalytics);
router.get('/:id/attempts', validateQuizIdentifier('id'), protect, getQuizAttempts);

export default router;
