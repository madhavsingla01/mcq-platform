import mongoose from 'mongoose';
import { isRecord } from '../../utils/requestValues.js';

interface AttemptVisibility {
  isChallenge?: boolean;
  deadlinePassed?: boolean;
  revealAnswers?: boolean;
}

function plainFields(value: unknown): Record<string, unknown> {
  if (value instanceof mongoose.Document) return value.toObject<Record<string, unknown>>();
  return isRecord(value) ? { ...value } : {};
}

function withParticipantMedia(item: Record<string, unknown>) {
  if (!Array.isArray(item.accessibilityMedia) || !item.accessibilityMedia.length) return item;
  const accessibilityMedia = item.accessibilityMedia.map((value: unknown) => {
    const clip = isRecord(value) ? value : {};
    return {
      kind: clip.kind, assetId: clip.assetId, label: clip.label, transcript: clip.transcript,
      language: clip.language, purpose: clip.purpose, signedLanguage: clip.signedLanguage,
      captionAssetId: clip.captionAssetId, captionLanguage: clip.captionLanguage,
      describedAssetId: clip.describedAssetId, describedCaptionAssetId: clip.describedCaptionAssetId,
    };
  });
  return { ...item, accessibilityMedia };
}

export function sanitizeQuestionsForClient(
  questions: readonly unknown[],
  { revealAnswers = false, hideExplanations = false } = {},
) {
  return questions.map(value => {
    const question = plainFields(value);
    if (!revealAnswers) {
      delete question.correctAnswer;
      delete question.explanation;
    } else if (hideExplanations) {
      question.explanation = '';
    }
    if (Array.isArray(question.options)) {
      question.options = question.options.map((value: unknown) => {
        const option = plainFields(value);
        if (!revealAnswers) delete option.isCorrect;
        return withParticipantMedia(option);
      });
    }
    return withParticipantMedia(question);
  });
}

export function sanitizeAttemptForClient(
  attemptDoc: unknown,
  { isChallenge = false, deadlinePassed = false, revealAnswers = false }: AttemptVisibility = {},
) {
  if (!attemptDoc) return null;
  const attempt = plainFields(attemptDoc);
  delete attempt.questionSnapshot;
  delete attempt.sessionId;
  delete attempt.analyticsSource;
  delete attempt.analyticsStartDevice;
  delete attempt.analyticsPublicBenchmark;
  delete attempt.analyticsFollowerStatus;
  delete attempt.dismissedFromContinueAt;

  const isCompleted = attempt.status === 'completed';
  const canRevealFullAnswers = revealAnswers && (isChallenge ? deadlinePassed : isCompleted);
  if (Array.isArray(attempt.answers)) {
    attempt.answers = attempt.answers.map((answer: unknown) => {
      const sanitized = plainFields(answer);
      if (!canRevealFullAnswers) delete sanitized.correctOptionId;
      const instantFeedback = !isChallenge && !isCompleted && attempt.instantFeedback && sanitized.isLocked;
      if (!canRevealFullAnswers && !instantFeedback) {
        sanitized.isCorrect = false;
        sanitized.marksAwarded = 0;
      }
      return sanitized;
    });
  }

  if (isChallenge && !deadlinePassed) {
    attempt.score = null;
    attempt.percentage = null;
    attempt.correctCount = null;
    attempt.wrongCount = null;
    attempt.unansweredCount = null;
    if (attempt.analytics) attempt.analytics = null;
  }

  return attempt;
}
