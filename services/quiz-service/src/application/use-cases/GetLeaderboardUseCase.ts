import { RankingService } from '../../domain/services/RankingService.js';
import type { IQuizRepository, QuizId } from '../../domain/repositories/IQuizRepository.js';
import type { IAttemptRepository } from '../../domain/repositories/IAttemptRepository.js';

interface LeaderboardDependencies {
  quizRepository: Pick<IQuizRepository, 'findById'>;
  attemptRepository: Pick<IAttemptRepository, 'countAttempts' | 'findCompletedByQuizId'>;
}

export class GetLeaderboardUseCase {
  private readonly quizRepository: LeaderboardDependencies['quizRepository'];
  private readonly attemptRepository: LeaderboardDependencies['attemptRepository'];

  constructor({ quizRepository, attemptRepository }: LeaderboardDependencies) {
    this.quizRepository = quizRepository;
    this.attemptRepository = attemptRepository;
  }

  async execute({ quizId }: { quizId: QuizId }) {
    const quiz = await this.quizRepository.findById(quizId);
    if (!quiz) {
      throw new Error('Quiz not found');
    }

    const id = quiz._id || quiz.id || quizId;
    const isChallenge = Boolean(quiz.isChallenge);
    const deadlineAt = quiz.deadlineAt ? new Date(quiz.deadlineAt) : null;
    const now = new Date();
    const deadlinePassed = deadlineAt ? now >= deadlineAt : false;

    const participantCount = await this.attemptRepository.countAttempts({
      quizId: id,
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
    const completedAttempts = await this.attemptRepository.findCompletedByQuizId(
      id,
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
