import { recordId, uploaderId } from '../useCaseRepositories.js';
import type { RecordId, UseCaseRepositories } from '../useCaseRepositories.js';

interface Repositories {
  quizRepository: Pick<UseCaseRepositories['quizRepository'], 'findById'>;
  attemptRepository: Pick<UseCaseRepositories['attemptRepository'], 'findPriorAttempt' | 'findActiveAttempt' | 'save'>;
  questionRepository: Pick<UseCaseRepositories['questionRepository'], 'findByQuizId'>;
}

interface StartAttemptInput {
  quizId: RecordId;
  userId?: RecordId | null;
  sessionId?: string | null;
  forceNew?: boolean;
  instantFeedback?: boolean;
  timerMode?: string | null;
  timeLimit?: string | number | null;
  isQuickMode?: boolean;
}

/**
 * StartAttemptUseCase
 * Orchestrates creating or resuming quiz and challenge attempts.
 * Pure application layer with zero Express/HTTP dependencies.
 */
export class StartAttemptUseCase {
  constructor(private readonly repositories: Repositories) {}

  async execute({
    quizId,
    userId = null,
    sessionId = null,
    forceNew = false,
    instantFeedback = false,
    timerMode = null,
    timeLimit = null,
    isQuickMode = false,
  }: StartAttemptInput) {
    const { quizRepository, attemptRepository, questionRepository } = this.repositories;
    const quiz = await quizRepository.findById(quizId);
    if (!quiz) {
      throw Object.assign(new Error('Quiz not found'), { statusCode: 404 });
    }

    const isChallenge = Boolean(quiz.isChallenge);
    const deadlinePassed = quiz.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;
    const isCreator = userId && String(uploaderId(quiz.uploader)) === String(userId);

    if (isChallenge) {
      if (deadlinePassed) {
        throw Object.assign(new Error('This challenge has concluded and is no longer accepting attempts.'), { statusCode: 400 });
      }

      if (!isCreator && (userId || sessionId)) {
        const priorAttempt = await attemptRepository.findPriorAttempt({ quizId, userId, sessionId });
        if (priorAttempt) {
          throw Object.assign(new Error('Only one attempt is permitted per participant for this challenge.'), { statusCode: 403 });
        }
      }
    }

    // Check for existing active attempt
    let existingAttempt = await attemptRepository.findActiveAttempt({ quizId, userId, sessionId });
    if (existingAttempt && forceNew && !isChallenge) {
      existingAttempt.status = 'abandoned';
      existingAttempt.abandonedAt = new Date();
      existingAttempt.completed = false;
      existingAttempt.syncStatus = 'synced';
      await attemptRepository.save(existingAttempt);
      existingAttempt = null;
    }

    if (existingAttempt) {
      return {
        attempt: existingAttempt,
        recovered: true,
        isChallenge,
        deadlinePassed,
      };
    }

    const questions = await questionRepository.findByQuizId(quizId);
    const timeLimitMinutes = Number(isChallenge
      ? (quiz.durationMinutes || quiz.settings?.timeLimit || 0)
      : (timeLimit ?? (quiz.settings?.timeLimit || 0)));

    const resolvedTimerMode = isChallenge ? 'strict' : (timerMode || quiz.settings?.timerMode || 'none');
    const validTimerMode = resolvedTimerMode === 'soft' || resolvedTimerMode === 'strict' ? resolvedTimerMode : 'none';
    const allowedDurationMs = timeLimitMinutes > 0 ? timeLimitMinutes * 60 * 1000 : 0;
    const startedAt = new Date();
    let deadlineAt = allowedDurationMs > 0 && validTimerMode !== 'none'
      ? new Date(startedAt.getTime() + allowedDurationMs)
      : null;

    if (isChallenge && quiz.deadlineAt) {
      const challengeDeadline = new Date(quiz.deadlineAt);
      if (!deadlineAt || deadlineAt > challengeDeadline) {
        deadlineAt = challengeDeadline;
      }
    }

    const isPractice = Boolean(isChallenge && isCreator);
    const resolvedInstantFeedback = !isChallenge && (quiz.settings?.instantFeedback === true || instantFeedback === true || isQuickMode);

    const initialAnswers = (questions || []).map((q, idx) => ({
      questionId: recordId(q),
      selectedAnswer: null,
      isCorrect: false,
      marksAwarded: 0,
      timeTakenMs: 0,
      isLocked: false,
      answeredAt: null,
      orderIndex: idx,
    }));

    const attempt = await attemptRepository.save({
      quizId: recordId(quiz),
      userId: userId || null,
      sessionId: userId ? null : sessionId,
      answers: initialAnswers,
      totalQuestions: questions.length,
      totalMarks: isChallenge ? questions.length : (quiz.totalMarks || questions.reduce((acc, q) => acc + (q.marks || 1), 0)),
      isQuickMode: !isChallenge && isQuickMode,
      isPractice,
      instantFeedback: resolvedInstantFeedback,
      timerMode: validTimerMode,
      allowedDurationMs,
      deadlineAt,
      startedAt,
      lastServerSyncAt: new Date(),
      syncStatus: 'synced',
      status: 'in_progress',
      progress: {
        currentQuestionId: questions[0]?._id || null,
        answeredCount: 0,
        markedForReviewCount: 0,
        totalQuestions: questions.length,
        percentage: 0,
        updatedAt: new Date(),
      },
    });

    return {
      attempt,
      recovered: false,
      isChallenge,
      deadlinePassed,
    };
  }
}

export default StartAttemptUseCase;

