import type { FilterQuery, HydratedDocument, QueryOptions } from 'mongoose';
import QuizModel, { type QuizFields } from '../../models/Quiz.model.js';
import type { IQuizRepository, QuizId, QuizSnapshot } from '../../domain/repositories/IQuizRepository.js';
import { validateQuizEdit } from '../../services/quiz/authoringPreflight.js';
import { fenceQuizForAuthoring } from '../../services/quiz/authoringBoundary.js';

type QuizDocument = HydratedDocument<QuizFields>;

export class MongooseQuizRepository implements IQuizRepository<QuizDocument> {
  async findById(id: QuizId) {
    return QuizModel.findById(id);
  }

  async fenceForAuthoring(id: QuizId) {
    await fenceQuizForAuthoring(String(id));
  }

  async find(filter: FilterQuery<QuizFields> = {}, options: QueryOptions<QuizFields> = {}) {
    let query = QuizModel.find(filter);
    if (options.sort) query = query.sort(options.sort);
    if (options.skip) query = query.skip(options.skip);
    if (options.limit) query = query.limit(options.limit);
    if (options.select) query = query.select(options.select);
    if (typeof options.populate === 'string') query = query.populate(options.populate);
    else if (options.populate) query = query.populate(options.populate);
    return options.lean ? query.lean().exec() : query.exec();
  }

  async save(quizData: Record<string, unknown>) {
    if (quizData._id || quizData.id) {
      const id = quizData._id || quizData.id;
      return QuizModel.findByIdAndUpdate(id, quizData, { new: true, runValidators: true });
    }
    const doc = new QuizModel(quizData);
    return doc.save();
  }

  async update(id: QuizId, updateData: Record<string, unknown>) {
    return QuizModel.findByIdAndUpdate(id, updateData, { new: true, runValidators: true });
  }

  async validateUpdate(quiz: QuizSnapshot, changes: Record<string, unknown>) {
    await validateQuizEdit(quiz.toObject ? quiz.toObject() : quiz, changes);
  }

  async delete(id: QuizId) {
    return QuizModel.findByIdAndDelete(id);
  }

  async count(filter: FilterQuery<QuizFields> = {}) {
    return QuizModel.countDocuments(filter);
  }
}

export default MongooseQuizRepository;
