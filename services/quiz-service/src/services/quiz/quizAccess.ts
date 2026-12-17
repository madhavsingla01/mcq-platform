import Quiz, { type QuizFields } from '../../models/Quiz.model.js';
import type { QuizId } from '../../domain/repositories/IQuizRepository.js';
import { AppError } from '../../middleware/error.middleware.js';
import { isRecord } from '../../utils/requestValues.js';
import { assertMarketplaceQuizAccess } from '../marketplaceAccess.service.js';

type Viewer = { _id: QuizId; role?: string };
type QuizOwner = { uploader?: unknown };
type ReadableQuiz = QuizOwner & { _id: QuizId } & Pick<QuizFields,
  'visibility' | 'isPublic' | 'accessType' | 'isRestricted' | 'isChallenge' | 'challengeStatus' | 'metadata'>;

const uploaderFields = 'name username avatar bio followersCount quizCount';

export async function resolveQuizDoc(identifier: QuizId | null | undefined, {
  populateUploader = false, select = null,
}: { populateUploader?: boolean; select?: string | null } = {}) {
  if (!identifier) return null;
  const raw = String(identifier).trim();
  const upper = raw.toUpperCase();
  const code = upper.startsWith('!') ? upper : '!' + upper.replace(/^#/, '');
  const query = /^[a-f\d]{24}$/i.test(raw) ? Quiz.findById(raw) : Quiz.findOne({
    $or: [{ quizCode: code }, { quizCode: upper }, { quizCode: '!' + upper }],
  });
  if (select) query.select(select);
  if (populateUploader) query.populate('uploader', uploaderFields);
  return query.exec();
}

export function ownsQuiz(quiz: QuizOwner, viewer: Viewer) {
  const uploader = quiz.uploader;
  const id = (isRecord(uploader) && uploader._id) || uploader;
  return Boolean(id && String(id) === String(viewer._id));
}

export function canManageQuiz(quiz: QuizOwner, viewer?: Viewer) {
  return Boolean(viewer && (viewer.role === 'admin' || ownsQuiz(quiz, viewer)));
}

export function assertQuizManageAccess(quiz: QuizOwner, req: { user?: Viewer }) {
  if (!req.user) throw new AppError('Not authorized', 401);
  if (!canManageQuiz(quiz, req.user)) throw new AppError('Not authorized to manage this quiz', 403);
}

export async function assertQuizReadAccess(quiz: ReadableQuiz, req: { user?: Viewer }) {
  await assertMarketplaceQuizAccess(quiz, req.user);
  const privateQuiz = quiz.visibility === 'private' ||
    quiz.accessType === 'invite_only' ||
    quiz.isRestricted === true ||
    (quiz.isChallenge && ['draft', 'publishing'].includes(quiz.challengeStatus)) ||
    (isRecord(quiz.metadata) && quiz.metadata.savedAsDraft === true);
  if (!privateQuiz && (quiz.visibility === 'public' || quiz.visibility === 'unlisted' || quiz.isPublic === true)) return;
  if (!req.user) throw new AppError('Not authorized to view this quiz', 401);
  if (!canManageQuiz(quiz, req.user)) throw new AppError('Not authorized to view this quiz', 403);
}
