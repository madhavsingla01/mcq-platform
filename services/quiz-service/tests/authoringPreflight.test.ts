import { describe, it, expect } from '@jest/globals';
import mongoose from 'mongoose';
import { validateQuizEdit, validateQuestionReplacement } from '../src/services/quiz/authoringPreflight.js';
import { UpdateQuizUseCase } from '../src/application/use-cases/UpdateQuizUseCase.js';
import type { QuestionFields } from '../src/domain/repositories/IQuestionRepository.js';

const quizId = new mongoose.Types.ObjectId(), owner = new mongoose.Types.ObjectId();
const snapshot = { _id: quizId, title: 'Saved title', uploader: owner, visibility: 'public', isPublic: true,
  questionCount: 1, totalMarks: 1, metadata: { savedAsDraft: false } };
const question = { quizId, questionNumber: 1, questionType: 'short_answer', questionText: 'Saved question', correctAnswer: 'Answer' };

describe('Quiz edit preflight preserves persistent data on invalid input', () => {
  it('uses the actual parent and question persistence schemas without a database write', async () => {
    await expect(validateQuizEdit(snapshot, { title: 'Revised title' })).resolves.toBeUndefined();
    await expect(validateQuestionReplacement([question])).resolves.toBeUndefined();
    for (const changes of [{ title: 'x'.repeat(71) }, { description: 'x'.repeat(1001) }, { visibility: 'unknown' }])
      await expect(validateQuizEdit(snapshot, changes)).rejects.toThrow();
    for (const changes of [{ questionType: 'unknown' }, { marks: -1 }, { options: [{ label: 'A', text: '' }] }])
      await expect(validateQuestionReplacement([{ ...question, ...changes }])).rejects.toThrow();
    expect(snapshot.title).toBe('Saved title');
  });

  it('a rejected parent edit leaves original question IDs, contents and metadata untouched', async () => {
    let savedQuiz = { ...snapshot };
    let savedQuestions: QuestionFields[] = [{ ...question }];
    const useCase = new UpdateQuizUseCase({
      quizRepository: { fenceForAuthoring: async () => {}, findById: async () => snapshot, validateUpdate: validateQuizEdit,
        update: async (_id, changes) => { savedQuiz = { ...savedQuiz, ...changes }; return savedQuiz; } },
      attemptRepository: { countAttempts: async () => 0 },
      questionRepository: { validateMany: validateQuestionReplacement,
        deleteByQuizId: async () => { savedQuestions = []; }, saveMany: async records => { savedQuestions = records; } },
    });
    await expect(useCase.execute({ quizId, userId: owner, updatePayload: { title: 'x'.repeat(71),
      questions: [{ ...question, questionText: 'Must not replace the saved question' }] } })).rejects.toThrow();
    expect(savedQuiz.title).toBe('Saved title'); expect(savedQuestions).toEqual([question]);
    await expect(useCase.execute({ quizId, userId: owner, updatePayload: { title: 'Valid title',
      questions: [{ ...question, marks: -1 }] } })).rejects.toThrow();
    expect(savedQuestions).toEqual([question]);
  });

  it('partial metadata edits do not manufacture a visibility change', async () => {
    let committed: Record<string, unknown> | undefined;
    const useCase = new UpdateQuizUseCase({
      quizRepository: { fenceForAuthoring: async () => {}, findById: async () => snapshot, validateUpdate: validateQuizEdit,
        update: async (_id, changes) => { committed = changes; return { ...snapshot, ...changes }; } },
      attemptRepository: { countAttempts: async () => 0 },
      questionRepository: { validateMany: async () => {}, deleteByQuizId: async () => {}, saveMany: async () => {} },
    });
    await useCase.execute({ quizId, userId: owner, updatePayload: { title: 'Renamed' } });
    expect(committed).toEqual({ title: 'Renamed', version: 2 });
  });
});
