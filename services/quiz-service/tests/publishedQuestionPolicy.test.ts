import { describe, it, expect } from '@jest/globals';
import { assertPublishedQuestion } from '../src/domain/services/PublishedQuestionPolicy.js';
import { UpdateQuizUseCase } from '../src/application/use-cases/UpdateQuizUseCase.js';

describe('Published questions use the same rules across editing, draft publication and bank copies', () => {
  const question = { questionType: 'multiple_choice', options: [{ label: 'A', text: 'First', isCorrect: true }, { label: 'B', text: 'Second' }], correctAnswer: 'A' };
  it('supports single choice, dropdown, checkboxes and expected written answers', () => {
    for (const type of ['multiple_choice', 'dropdown']) expect(() => assertPublishedQuestion({ ...question, questionType: type })).not.toThrow();
    expect(() => assertPublishedQuestion({ ...question, questionType: 'checkboxes', correctAnswer: ['A', 'B'],
      options: question.options.map(option => ({ ...option, isCorrect: true })) })).not.toThrow();
    expect(() => assertPublishedQuestion({ questionType: 'short_answer', correctAnswer: 'Expected text' })).not.toThrow();
  });
  it('rejects incomplete, unsupported, ambiguous and mismatched answers', () => {
    for (const input of [{ questionType: 'short_answer', correctAnswer: '' }, { questionType: 'paragraph' },
      { ...question, options: [] }, { ...question, correctAnswer: 'Z' }, { ...question, correctAnswer: ['A', 'B'] },
      { ...question, correctAnswer: 'B' }, { ...question, questionType: 'checkboxes', correctAnswer: ['A', 'A'] },
      { ...question, options: [{ label: 'A', isCorrect: true }, { label: 'A' }] },
      { ...question, options: [{ label: 'A', isCorrect: true }, { label: 'B', isCorrect: true }] }]) {
      expect(() => assertPublishedQuestion(input)).toThrow();
    }
  });
  it('rejects invalid replacements before deleting existing questions while leaving unfinished drafts editable', async () => {
    let removals = 0;
    let draft = false;
    const snapshot = { _id: 'quiz', uploader: 'owner', title: 'Question replacement fixture' };
    const useCase = new UpdateQuizUseCase({
      quizRepository: {
        fenceForAuthoring: async () => {},
        findById: async () => ({ ...snapshot, metadata: { savedAsDraft: draft } }),
        validateUpdate: async () => {},
        update: async (_id, data) => ({ ...snapshot, metadata: { savedAsDraft: draft }, ...data }),
      },
      attemptRepository: { countAttempts: async () => 0 },
      questionRepository: { validateMany: async () => {}, deleteByQuizId: async () => { removals++; }, saveMany: async items => items },
    });
    await expect(useCase.execute({ quizId: 'quiz', userId: 'owner', updatePayload: { questions: [] } })).rejects.toThrow();
    await expect(useCase.execute({ quizId: 'quiz', userId: 'owner', updatePayload: { questions: [{ questionType: 'short_answer' }] } })).rejects.toThrow();
    expect(removals).toBe(0);
    draft = true;
    await useCase.execute({ quizId: 'quiz', userId: 'owner', updatePayload: { questions: [] } });
    expect(removals).toBe(1);
  });
});
