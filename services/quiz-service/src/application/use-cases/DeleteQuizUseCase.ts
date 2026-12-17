import { Challenge } from '../../domain/entities/Challenge.js';
import { DomainError } from '../../domain/errors/DomainError.js';
import type { IQuizRepository } from '../../domain/repositories/IQuizRepository.js';
import type { IQuestionRepository } from '../../domain/repositories/IQuestionRepository.js';
import type { IAttemptRepository } from '../../domain/repositories/IAttemptRepository.js';
import type { AuthoringBoundary, ManageQuizInput } from './UpdateQuizUseCase.js';

interface DeleteQuizDependencies {
  quizRepository: Pick<IQuizRepository, 'findById' | 'fenceForAuthoring' | 'delete'>;
  attemptRepository: Pick<IAttemptRepository, 'countAttempts' | 'deleteMany'>;
  questionRepository: Pick<IQuestionRepository, 'deleteByQuizId'>;
  authoringBoundary?: AuthoringBoundary;
}

export class DeleteQuizUseCase {
  private readonly quizRepository: DeleteQuizDependencies['quizRepository'];
  private readonly attemptRepository: DeleteQuizDependencies['attemptRepository'];
  private readonly questionRepository: DeleteQuizDependencies['questionRepository'];
  private readonly authoringBoundary: AuthoringBoundary;

  constructor({ quizRepository, attemptRepository, questionRepository, authoringBoundary = work => work() }: DeleteQuizDependencies) {
    this.quizRepository = quizRepository;
    this.attemptRepository = attemptRepository;
    this.questionRepository = questionRepository;
    this.authoringBoundary = authoringBoundary;
  }

  async execute({ quizId, userId = null, isAdmin = false }: ManageQuizInput) {
    return this.authoringBoundary(() => this.remove({ quizId, userId, isAdmin }));
  }

  async remove({ quizId, userId, isAdmin }: ManageQuizInput) {
    const quiz = await this.quizRepository.findById(quizId);
    if (!quiz) {
      throw new DomainError('Quiz not found', 404);
    }

    const isOwner = userId && String(quiz.uploader) === String(userId);
    if (!isOwner && !isAdmin) {
      throw new DomainError('You do not have permission to manage this quiz', 403);
    }

    const id = quiz._id || quiz.id || quizId;
    await this.quizRepository.fenceForAuthoring(id);
    const attemptCount = await this.attemptRepository.countAttempts({ quizId: id });

    // Enforce cancellation rule: allowed only before anyone starts
    if (quiz.isChallenge) {
      const challenge = new Challenge({ id, title: quiz.title });
      challenge.assertCanCancel(attemptCount);
    } else if (attemptCount > 0) {
      throw new Error('Cannot delete or cancel after participants have started');
    }

    await this.questionRepository.deleteByQuizId(id);
    await this.attemptRepository.deleteMany({ quizId: id });
    await this.quizRepository.delete(id);

    return true;
  }
}

export default DeleteQuizUseCase;
