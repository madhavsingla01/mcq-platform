import { Challenge } from '../../domain/entities/Challenge.js';
import { recordId } from '../useCaseRepositories.js';
import type { RecordId, UseCaseRepositories } from '../useCaseRepositories.js';

interface Repositories {
  quizRepository: Pick<UseCaseRepositories['quizRepository'], 'findById' | 'delete'>;
  attemptRepository: Pick<UseCaseRepositories['attemptRepository'], 'countAttempts' | 'deleteMany'>;
  questionRepository: Pick<UseCaseRepositories['questionRepository'], 'deleteByQuizId'>;
}

interface DeleteQuizInput {
  quizId: RecordId;
  userId?: RecordId | null;
  isAdmin?: boolean;
}

export class DeleteQuizUseCase {
  constructor(private readonly repositories: Repositories) {}

  async execute({ quizId, userId = null, isAdmin = false }: DeleteQuizInput) {
    const { quizRepository, attemptRepository, questionRepository } = this.repositories;
    const quiz = await quizRepository.findById(quizId);
    if (!quiz) {
      throw new Error('Quiz not found');
    }

    const isOwner = userId && String(quiz.uploader) === String(userId);
    if (!isOwner && !isAdmin) {
      throw new Error('You do not have permission to manage this quiz');
    }

    const persistedId = recordId(quiz);
    const attemptCount = await attemptRepository.countAttempts({ quizId: persistedId });

    // Enforce cancellation rule: allowed only before anyone starts
    if (quiz.isChallenge) {
      const challenge = new Challenge({ id: persistedId, title: quiz.title ?? '' });
      challenge.assertCanCancel(attemptCount);
    } else if (attemptCount > 0) {
      throw new Error('Cannot delete or cancel after participants have started');
    }

    await questionRepository.deleteByQuizId(persistedId);
    await attemptRepository.deleteMany({ quizId: persistedId });
    await quizRepository.delete(persistedId);

    return true;
  }
}

export default DeleteQuizUseCase;
