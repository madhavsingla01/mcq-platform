import { Challenge } from '../../domain/entities/Challenge.js';
import { assertQuestionMutationAllowed } from '../../domain/services/QuestionMutationPolicy.js';
import { assertPublishedQuestion } from '../../domain/services/PublishedQuestionPolicy.js';
import { DomainError } from '../../domain/errors/DomainError.js';
import type { IQuizRepository, QuizEdit, QuizId, QuizSnapshot } from '../../domain/repositories/IQuizRepository.js';
import type { IQuestionRepository, QuizQuestionFields } from '../../domain/repositories/IQuestionRepository.js';
import type { IAttemptRepository } from '../../domain/repositories/IAttemptRepository.js';

export type AuthoringBoundary = <Result>(work: () => Promise<Result>) => Promise<Result>;

export interface ManageQuizInput {
  quizId: QuizId;
  userId?: QuizId | null;
  isAdmin?: boolean;
}

interface UpdateQuizInput extends ManageQuizInput {
  updatePayload: QuizEdit;
}

interface UpdateQuizDependencies<Quiz extends QuizSnapshot> {
  quizRepository: Pick<IQuizRepository<Quiz>, 'findById' | 'fenceForAuthoring' | 'validateUpdate' | 'update'>;
  attemptRepository: Pick<IAttemptRepository, 'countAttempts'>;
  questionRepository: IQuestionRepository;
  authoringBoundary?: AuthoringBoundary;
}

export class UpdateQuizUseCase<Quiz extends QuizSnapshot> {
  private readonly quizRepository: UpdateQuizDependencies<Quiz>['quizRepository'];
  private readonly attemptRepository: UpdateQuizDependencies<Quiz>['attemptRepository'];
  private readonly questionRepository: IQuestionRepository;
  private readonly authoringBoundary: AuthoringBoundary;

  constructor({ quizRepository, attemptRepository, questionRepository, authoringBoundary = work => work() }: UpdateQuizDependencies<Quiz>) {
    this.quizRepository = quizRepository;
    this.attemptRepository = attemptRepository;
    this.questionRepository = questionRepository;
    this.authoringBoundary = authoringBoundary;
  }

  async execute({ quizId, updatePayload, userId = null, isAdmin = false }: UpdateQuizInput) {
    return this.authoringBoundary(() => this.update({ quizId, updatePayload, userId, isAdmin }));
  }

  async update({ quizId, updatePayload, userId, isAdmin }: UpdateQuizInput) {
    const quiz = await this.quizRepository.findById(quizId);
    if (!quiz) {
      throw new DomainError('Quiz not found', 404);
    }

    // Access check
    const isOwner = userId && String(quiz.uploader) === String(userId);
    if (!isOwner && !isAdmin) {
      throw new DomainError('You do not have permission to manage this quiz', 403);
    }

    const id = quiz._id || quiz.id || quizId;
    await this.quizRepository.fenceForAuthoring(id);
    const { expectedVersion, ...sanitizedPayload } = updatePayload;
    if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '') {
      const expected = Number(expectedVersion);
      const currentVersion = Number(quiz.version || 1);
      if (Number.isInteger(expected) && expected !== currentVersion) {
        throw new DomainError(
          `Version conflict: expected v${expected}, server is currently at v${currentVersion}. Reload before saving.`,
          409
        );
      }
    }
    const attemptCount = await this.attemptRepository.countAttempts({ quizId: id });

    // Enforce Challenge Domain Immutability
    if (quiz.isChallenge) {
      const challengeEntity = new Challenge({
        id,
        title: quiz.title,
        questions: updatePayload.questions || [],
        durationMinutes: quiz.durationMinutes,
        deadlineAt: quiz.deadlineAt,
        challengeStatus: quiz.challengeStatus,
      });

      challengeEntity.assertCanModify(updatePayload, attemptCount);
    }

    let questionRecords: QuizQuestionFields[] | undefined;
    // Check question replacement constraint for all quizzes
    if (Array.isArray(updatePayload.questions)) {
      assertQuestionMutationAllowed(quiz.isChallenge === true, attemptCount, updatePayload.questions.length);
      const metadata = quiz.metadata;
      const draft = typeof metadata === 'object' && metadata !== null &&
        'savedAsDraft' in metadata && metadata.savedAsDraft === true;
      if (!draft && quiz.challengeStatus !== 'draft') {
        if (!updatePayload.questions.length) throw new DomainError('A published quiz must have at least one question.', 400);
        for (const question of updatePayload.questions) assertPublishedQuestion(question);
      }

      questionRecords = updatePayload.questions.map((q, idx) => ({
        ...q,
        quizId: id,
        questionNumber: q.questionNumber || idx + 1,
        orderIndex: idx,
      }));
      await this.questionRepository.validateMany(questionRecords);
    }

    const changes = {
      ...sanitizedPayload,
      version: (Number(quiz.version) || 1) + 1,
      ...(questionRecords ? { questionCount: questionRecords.length } : {}),
      ...(sanitizedPayload.visibility === undefined ? {} : { isPublic: sanitizedPayload.visibility === 'public' }),
    };
    // No saved question may change until the complete prospective edit is valid.
    await this.quizRepository.validateUpdate(quiz, changes);
    if (questionRecords) {
      await this.questionRepository.deleteByQuizId(id);
      await this.questionRepository.saveMany(questionRecords);
    }
    return this.quizRepository.update(id, changes);
  }
}

export default UpdateQuizUseCase;
