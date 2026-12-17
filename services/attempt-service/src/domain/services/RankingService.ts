import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { isRecord } from '../../utils/requestValues.js';

type Id = Types.ObjectId | string;
interface LeaderboardUser {
  _id: Id;
  name?: string | null;
  username?: string | null;
  avatar?: string | null;
  preferences?: unknown;
}

interface RankingAttempt {
  _id?: Id;
  id?: Id;
  userId?: LeaderboardUser | Id | null;
  isPractice?: boolean;
  score?: number | null;
  totalMarks?: number | null;
  totalTimeMs?: number | null;
  totalTime?: number | null;
  percentage?: number | null;
  completedAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

function attemptTime(attempt: RankingAttempt, fallback: number) {
  return attempt.totalTimeMs ?? (attempt.totalTime ? attempt.totalTime * 1000 : fallback);
}

/**
 * Domain Service: Ranking & Leaderboard Calculation
 * Encapsulates leaderboard ranking, tie-breaking, and practice exclusion.
 */
export class RankingService {
  /**
   * Calculate competitive rankings according to QuizFocus rules.
   * - Excludes creator practice attempts.
   * - Sorts: score DESC, completion time ASC.
   * - Identical scores and times receive the same rank.
   *
   * Competition ranks skip positions after ties (1, 1, 3). Dense ranks do not (1, 1, 2).
   */
  static calculateRankings(attempts: readonly RankingAttempt[] | null = [], strategy: 'competition' | 'dense' = 'competition') {
    // 1. Exclude practice runs
    const competitiveAttempts = (attempts || []).filter((a) => !a.isPractice);

    // 2. Sort: score descending, then faster completion time ascending
    competitiveAttempts.sort((a, b) => {
      const scoreDiff = (b.score || 0) - (a.score || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return attemptTime(a, Infinity) - attemptTime(b, Infinity);
    });

    // 3. Apply ranking
    let currentRank = 1;
    return competitiveAttempts.map((entry, index) => {
      const prev = competitiveAttempts[index - 1];
      if (prev) {
        const isTied = (entry.score || 0) === (prev.score || 0) && attemptTime(entry, Infinity) === attemptTime(prev, Infinity);
        if (!isTied) {
          currentRank = strategy === 'dense' ? currentRank + 1 : index + 1;
        }
      }

      const user = entry.userId;
      const profile = user && typeof user === 'object' && !(user instanceof mongoose.Types.ObjectId) ? user : null;
      const preferences = isRecord(profile?.preferences) ? profile.preferences : {};
      const challengeSettings = isRecord(preferences.challenges) ? preferences.challenges : {};
      const isVisibleOnLeaderboard = preferences.showOnLeaderboard !== false &&
        challengeSettings.showOnLeaderboards !== false;

      return {
        rank: currentRank,
        attemptId: entry._id || entry.id,
        user: user ? (
          isVisibleOnLeaderboard ? {
            _id: profile?._id || user,
            name: profile?.name || 'Anonymous',
            username: profile?.username || 'user',
            avatar: profile?.avatar || '',
          } : {
            _id: null,
            name: 'Anonymous Learner',
            username: 'anonymous',
            avatar: '',
            isPseudonymized: true,
          }
        ) : {
          _id: null,
          name: 'Guest',
          username: 'guest',
          avatar: '',
        },
        score: entry.score || 0,
        totalMarks: entry.totalMarks || 0,
        totalTimeMs: attemptTime(entry, 0),
        percentage: entry.percentage || 0,
        completedAt: entry.completedAt || entry.updatedAt || new Date(),
      };
    });
  }
}

export default RankingService;
