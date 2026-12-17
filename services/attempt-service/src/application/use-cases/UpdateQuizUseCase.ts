import { Challenge } from '../../domain/entities/Challenge.js';
import { recordId } from '../useCaseRepositories.js';
import type { QuizRecord, RecordId, UseCaseRepositories } from '../useCaseRepositories.js';

interface Repositories {
  quizRepository: Pick<UseCaseRepositories['quizRepository'], 'findById' | 'update'>;
  attemptRepository: Pick<UseCaseRepositories['attemptRepository'], 'countAttempts'>;
  questionRepository: Pick<UseCaseRepositories['questionRepository'], 'deleteByQuizId' | 'saveMany'>;
}

interface UpdateQuizInput {
  quizId: RecordId;
  updatePayload: QuizRecord;
  userId?: RecordId | null;
  isAdmin?: boolean;
}

export class UpdateQuizUseCase {
  constructor(private readonly repositories: Repositories) {}

  async execute({ quizId, updatePayload, userId = null, isAdmin = false }: UpdateQuizInput) {
    const { quizRepository, attemptRepository, questionRepository } = this.repositories;
    const quiz = await quizRepository.findById(quizId);
    if (!quiz) {
      throw new Error('Quiz not found');
    }

    // Access check
    const isOwner = userId && String(quiz.uploader) === String(userId);
    if (!isOwner && !isAdmin) {
      throw new Error('You do not have permission to manage this quiz');
    }

    const persistedId = recordId(quiz);
    const attemptCount = await attemptRepository.countAttempts({ quizId: persistedId });

    // Enforce Challenge Domain Immutability
    if (quiz.isChallenge) {
      const challengeEntity = new Challenge({
        id: persistedId,
        title: quiz.title ?? '',
        questions: updatePayload.questions || [],
        durationMinutes: quiz.durationMinutes ?? 0,
        deadlineAt: quiz.deadlineAt ?? null,
        challengeStatus: quiz.challengeStatus ?? 'active',
      });

      challengeEntity.assertCanModify(updatePayload, attemptCount);
    }

    // Check question replacement constraint for all quizzes
    if (Array.isArray(updatePayload.questions)) {
      if (attemptCount > 0) {
        throw new Error('Questions cannot be replaced after attempts exist');
      }

      if (quiz.isChallenge && updatePayload.questions.length > 10) {
        throw new Error('Challenges cannot have more than 10 questions');
      }

      await questionRepository.deleteByQuizId(persistedId);
      const questionRecords = updatePayload.questions.map((q, idx) => ({
        ...q,
        quizId: persistedId,
        questionNumber: q.questionNumber || idx + 1,
        orderIndex: idx,
      }));
      await questionRepository.saveMany(questionRecords);
      quiz.questionCount = questionRecords.length;
    }

    // Update fields
    const updated = await quizRepository.update(persistedId, {
      ...updatePayload,
      isPublic: updatePayload.visibility === 'public',
    });

    return updated;
  }
}

export default UpdateQuizUseCase;
