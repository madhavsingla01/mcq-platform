import type { FilterQuery } from 'mongoose';
import AttemptModel, { type AttemptFields } from '../../models/Attempt.model.js';
import type { IAttemptRepository, AttemptFilter } from '../../domain/repositories/IAttemptRepository.js';
import type { QuizId } from '../../domain/repositories/IQuizRepository.js';
import type { RankedAttempt, RankedParticipant } from '../../domain/services/RankingService.js';

export class MongooseAttemptRepository implements IAttemptRepository {
  async findById(id: QuizId) {
    return AttemptModel.findById(id);
  }

  async findActiveAttempt({ quizId, userId = null, sessionId = null }: { quizId: QuizId; userId?: QuizId | null; sessionId?: string | null }) {
    const query: FilterQuery<AttemptFields> = {
      quizId,
      status: 'in_progress',
    };

    if (userId) {
      query.userId = userId;
    } else if (sessionId) {
      query.sessionId = sessionId;
    } else {
      return null;
    }

    return AttemptModel.findOne(query).sort({ createdAt: -1 });
  }

  async findCompletedByQuizId(quizId: QuizId, { limit = 100 } = {}): Promise<RankedAttempt[]> {
    return AttemptModel.find({
      quizId,
      status: 'completed',
      isPractice: { $ne: true },
    })
      .select('userId score totalMarks totalTime totalTimeMs percentage completedAt updatedAt isPractice')
      .sort({ score: -1, totalTimeMs: 1, completedAt: 1 })
      .limit(limit)
      .populate<{ userId: RankedParticipant | null }>('userId', 'name username avatar')
      .lean();
  }

  async countAttempts(filter: AttemptFilter = {}) {
    return AttemptModel.countDocuments(filter);
  }

  async save(attemptData: Record<string, unknown>) {
    if (attemptData._id || attemptData.id) {
      const id = attemptData._id || attemptData.id;
      return AttemptModel.findByIdAndUpdate(id, attemptData, { new: true });
    }
    const doc = new AttemptModel(attemptData);
    return doc.save();
  }

  async update(id: QuizId, updateData: Record<string, unknown>) {
    return AttemptModel.findByIdAndUpdate(id, updateData, { new: true });
  }

  async deleteMany(filter: AttemptFilter = {}) {
    return AttemptModel.deleteMany(filter);
  }
}

export default MongooseAttemptRepository;
