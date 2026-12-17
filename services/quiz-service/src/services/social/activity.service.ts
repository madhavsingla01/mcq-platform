import Quiz from '../../models/Quiz.model.js';
import type { QuizId } from '../../domain/repositories/IQuizRepository.js';
import { logger } from '../../utils/logger.js';
import { isRecord } from '../../utils/requestValues.js';

interface QuizSummary {
  _id: QuizId;
  title?: string;
  visibility?: string | null;
  isPublic?: boolean;
  metadata?: unknown;
  questions?: readonly unknown[];
  draftData?: unknown;
  questionCount?: number;
  isChallenge?: boolean;
  deadlineAt?: Date | string | number | null;
  likeCount?: number;
  commentCount?: number;
  bookmarkCount?: number;
  shareCount?: number;
}

export const publicQuizFilter = {
  visibility: { $ne: 'private' },
  $or: [{ visibility: 'public' }, { isPublic: true }],
  'metadata.savedAsDraft': { $ne: true },
};

export const isPublicQuiz = (quiz: QuizSummary | null | undefined) => Boolean(
  quiz &&
  quiz.visibility !== 'private' &&
  (quiz.visibility === 'public' || quiz.isPublic === true) &&
  (!isRecord(quiz.metadata) || quiz.metadata.savedAsDraft !== true)
);

interface ActivityInput {
  actorId?: QuizId | null;
  verb: string;
  quizId?: QuizId | null;
  targetUserId?: QuizId | null;
  commentId?: QuizId | null;
  visibility?: string;
  metadata?: Record<string, unknown>;
  notifyRecipientId?: QuizId | null;
}

export const recordActivity = async ({
  actorId,
  verb,
  quizId = null,
  visibility = 'public',
  metadata = {},
}: ActivityInput) => {
  if (!actorId || !verb) return null;
  logger?.info?.(`[quiz-service:activity] ${verb} by ${actorId} on quiz ${quizId || 'N/A'}`);
  return { actor: actorId, verb, quiz: quizId, visibility, metadata };
};

export const decorateQuizzesForViewer = async <Quiz extends QuizSummary>(
  quizzes: readonly (Quiz & { toObject?: () => Quiz })[], _viewerId?: QuizId | null,
) => {
  return quizzes.map((quiz) => {
    const plainQuiz = typeof quiz.toObject === 'function' ? quiz.toObject() : quiz;
    // The shared quizzes collection can contain embedded authoring data from Challenge.
    const { questions, draftData, ...metadata } = plainQuiz;
    return {
      ...metadata,
      questionCount: plainQuiz.questionCount || questions?.length || 0,
      ...(plainQuiz.isChallenge && !(plainQuiz.deadlineAt && new Date(plainQuiz.deadlineAt) <= new Date()) ? { avgScore: 0 } : {}),
      social: {
        likeCount: plainQuiz.likeCount || 0,
        commentCount: plainQuiz.commentCount || 0,
        bookmarkCount: plainQuiz.bookmarkCount || 0,
        shareCount: plainQuiz.shareCount || 0,
        likedByMe: false,
        bookmarkedByMe: false,
      },
    };
  });
};

export const createQuizPublishedActivity = async ({ quiz, actorId }: { quiz: QuizSummary | null; actorId?: QuizId | null }) => {
  if (!quiz || !actorId || !isPublicQuiz(quiz)) return null;

  await Quiz.findByIdAndUpdate(quiz._id, {
    lastSocialActivityAt: new Date(),
  });

  return recordActivity({
    actorId,
    verb: 'quiz_published',
    quizId: quiz._id,
    visibility: 'public',
    metadata: {
      title: quiz.title,
      questionCount: quiz.questionCount,
    },
  });
};

export const deleteQuizSocialData = async (quizId: QuizId) => {
  logger?.info?.(`[quiz-service] Cascading social data cleanup deferred to social-service for quiz ${quizId}`);
  return true;
};

export const deleteUserSocialData = async (_userId: QuizId) => {
  return true;
};

export const socialHelpers = {
  publicQuizFilter,
  isPublicQuiz,
  recordActivity,
  decorateQuizzesForViewer,
  createQuizPublishedActivity,
  deleteQuizSocialData,
  deleteUserSocialData,
};

export default socialHelpers;

