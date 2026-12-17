import QuestionModel from '../../models/Question.model.js';
import type { IQuestionRepository, QuizQuestionFields } from '../../domain/repositories/IQuestionRepository.js';
import type { QuizId } from '../../domain/repositories/IQuizRepository.js';
import { validateQuestionReplacement } from '../../services/quiz/authoringPreflight.js';

export class MongooseQuestionRepository implements IQuestionRepository {
  async findByQuizId(quizId: QuizId, { sorted = true } = {}) {
    let query = QuestionModel.find({ quizId });
    if (sorted) {
      query = query.sort({ orderIndex: 1, questionNumber: 1 });
    }
    return query.exec();
  }

  async saveMany(questions: QuizQuestionFields[]) {
    return QuestionModel.insertMany(questions);
  }

  async validateMany(questions: QuizQuestionFields[]) {
    await validateQuestionReplacement(questions);
  }

  async deleteByQuizId(quizId: QuizId) {
    return QuestionModel.deleteMany({ quizId });
  }
}

export default MongooseQuestionRepository;
