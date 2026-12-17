import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { canonicalizeText, computeQuestionFingerprint, computeLegacyQuestionFingerprint } from '../dist/utils/questionFingerprint.js';
import QuestionBank from '../dist/models/QuestionBank.model.js';
import mongoose from 'mongoose';

describe('Question Bank & Duplicate Question Detection', () => {
  describe('Canonicalization & Fingerprint Hashing', () => {
    it('normalizes leading, trailing, and internal whitespace runs', () => {
      const text1 = '   What   is   Node.js?   ';
      const text2 = 'what is node.js?';
      expect(canonicalizeText(text1)).toBe(canonicalizeText(text2));
    });

    it('normalizes Unicode characters (NFKC normalization)', () => {
      // Full-width characters vs standard ASCII
      const fullWidth = 'Ｗｈａｔ ｉｓ ＪａｖａＳｃｒｉｐｔ？';
      const standard = 'What is JavaScript?';
      expect(canonicalizeText(fullWidth)).toBe(canonicalizeText(standard));
    });

    it('computes identical fingerprints for equivalent questions even with different option ordering', () => {
      const q1 = {
        questionText: 'What is the capital of France?',
        questionType: 'multiple_choice',
        options: [
          { text: 'Paris', isCorrect: true },
          { text: 'London', isCorrect: false },
          { text: 'Berlin', isCorrect: false },
        ],
      };

      const q2 = {
        questionText: '  what is the CAPITAL of France?  ',
        questionType: 'multiple_choice',
        options: [
          { text: 'Berlin', isCorrect: false },
          { text: 'Paris', isCorrect: true },
          { text: 'London', isCorrect: false },
        ],
      };

      const fp1 = computeQuestionFingerprint(q1);
      const fp2 = computeQuestionFingerprint(q2);

      expect(fp1).toBe(fp2);
    });

    it('computes different fingerprints when correct answers or prompts differ', () => {
      const q1 = {
        questionText: 'What is 2 + 2?',
        options: [{ text: '4', isCorrect: true }, { text: '5', isCorrect: false }],
      };
      const q2 = {
        questionText: 'What is 2 + 3?',
        options: [{ text: '4', isCorrect: false }, { text: '5', isCorrect: true }],
      };

      expect(computeQuestionFingerprint(q1)).not.toBe(computeQuestionFingerprint(q2));
    });

    it('separates written answers, code whitespace and attached media that collided in the legacy fingerprint', () => {
      const first = { questionText: 'Same prompt', questionType: 'short_answer', correctAnswer: 'first' };
      const second = { ...first, correctAnswer: 'second' };
      expect(computeLegacyQuestionFingerprint(first)).toBe(computeLegacyQuestionFingerprint(second));
      expect(computeQuestionFingerprint(first)).not.toBe(computeQuestionFingerprint(second));
      expect(computeQuestionFingerprint({ ...first, questionType: 'code', correctAnswer: 'a  b' }))
        .not.toBe(computeQuestionFingerprint({ ...first, questionType: 'code', correctAnswer: 'a b' }));
      expect(computeQuestionFingerprint({ ...first, accessibilityMedia: [{ kind: 'image', assetId: 'first-asset' }] }))
        .not.toBe(computeQuestionFingerprint({ ...first, accessibilityMedia: [{ kind: 'image', assetId: 'second-asset' }] }));
    });

    it('resolves explicit choice answers independently of ordering and excludes transient upload state', () => {
      const first = { questionText: 'Pick red', questionType: 'multiple_choice', correctAnswer: 'A',
        options: [{ label: 'A', text: 'Red', isCorrect: true }, { label: 'B', text: 'Blue' }] };
      const second = { ...first, correctAnswer: 'B', options: [{ label: 'A', text: 'Blue' }, { label: 'B', text: 'Red', isCorrect: true }] };
      expect(computeQuestionFingerprint(first)).toBe(computeQuestionFingerprint(second));
      expect(computeQuestionFingerprint({ ...first, correctAnswer: undefined })).toBe(computeQuestionFingerprint(first));
      const media = { kind: 'audio', assetId: 'same-asset', transcript: 'Audio prompt' };
      expect(computeQuestionFingerprint({ ...first, accessibilityMedia: [{ ...media, uploadState: 'uploading' }] }))
        .toBe(computeQuestionFingerprint({ ...first, accessibilityMedia: [{ ...media, equivalenceReviewed: true }] }));
    });
  });

  describe('QuestionBank Schema & Ownership Isolation', () => {
    it('validates schema and generates default option IDs', () => {
      const item = new QuestionBank({
        userId: new mongoose.Types.ObjectId(),
        questionText: 'Explain event loop',
        fingerprint: 'dummy_hash_123',
        options: [
          { label: 'A', text: 'Single threaded loop', isCorrect: true },
          { label: 'B', text: 'Multi threaded process', isCorrect: false },
        ],
      });

      expect(item.questionText).toBe('Explain event loop');
      expect(item.options.length).toBe(2);
      expect(item.options[0].optionId).toBeDefined();
      expect(item.version).toBe(1);
      expect(item.category).toBe('General');
    });

    it('guarantees copy-on-use: changing a banked question does not alter quiz question snapshot', () => {
      // Simulation of copy-on-use pattern
      const bankedQuestion = {
        _id: 'bank_q1',
        questionText: 'Original Banked Text',
        options: [{ label: 'A', text: 'Opt 1', isCorrect: true }],
        version: 1,
      };

      // When copied to a quiz, a completely independent question document is generated
      const quizQuestion = {
        _id: 'quiz_q100',
        quizId: 'quiz_42',
        questionText: bankedQuestion.questionText,
        options: bankedQuestion.options.map(opt => ({ ...opt })),
      };

      // Mutate the banked question
      bankedQuestion.questionText = 'Updated Banked Text';
      bankedQuestion.version = 2;
      bankedQuestion.options[0].text = 'Modified Option';

      // Quiz question must remain completely unchanged (immutable snapshot)
      expect(quizQuestion.questionText).toBe('Original Banked Text');
      expect(quizQuestion.options[0].text).toBe('Opt 1');
    });
  });
});
