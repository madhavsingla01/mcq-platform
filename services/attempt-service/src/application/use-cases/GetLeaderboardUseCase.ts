import { RankingService } from '../../domain/services/RankingService.js';
import { recordId } from '../useCaseRepositories.js';
import type { RecordId, UseCaseRepositories } from '../useCaseRepositories.js';

interface Repositories {
  quizRepository: Pick<UseCaseRepositories['quizRepository'], 'findById'>;
  attemptRepository: Pick<UseCaseRepositories['attemptRepository'], 'countAttempts' | 'findCompletedByQuizId'>;
}

export class GetLeaderboardUseCase {
  constructor(private readonly repositories: Repositories) {}

  async execute({ quizId }: { quizId: RecordId }) {
    const { quizRepository, attemptRepository } = this.repositories;
    const quiz = await quizRepository.findById(quizId);
    if (!quiz) {
      throw new Error('Quiz not found');
    }

    const isChallenge = Boolean(quiz.isChallenge);
    const deadlineAt = quiz.deadlineAt ? new Date(quiz.deadlineAt) : null;
    const now = new Date();
    const deadlinePassed = deadlineAt ? now >= deadlineAt : false;

    const persistedId = recordId(quiz);
    const participantCount = await attemptRepository.countAttempts({
      quizId: persistedId,
      isPractice: { $ne: true },
    });

    // Before deadline, display ONLY participant count; hide identities, scores, and ranks
    if (isChallenge && !deadlinePassed) {
      return {
        isChallenge: true,
        deadlinePassed: false,
        deadlineAt: quiz.deadlineAt,
        participantCount,
        leaderboard: [],
        message: 'Leaderboard and ranks are quarantined until the finalization deadline.',
      };
    }

    // Retrieve completed non-practice attempts
    const completedAttempts = await attemptRepository.findCompletedByQuizId(
      persistedId,
      { limit: 100 }
    );

    const rankedLeaderboard = RankingService.calculateRankings(completedAttempts, 'competition');

    return {
      isChallenge,
      deadlinePassed: isChallenge ? true : null,
      deadlineAt: quiz.deadlineAt || null,
      participantCount,
      leaderboard: rankedLeaderboard,
    };
  }
}

export default GetLeaderboardUseCase;
