import mongoose from 'mongoose';
import { isRecord } from '../utils/requestValues.js';

function withParticipantMedia(item: Record<string, unknown>) {
  if (!Array.isArray(item.accessibilityMedia) || !item.accessibilityMedia.length) return item;
  const clips: unknown[] = item.accessibilityMedia;
  return {
    ...item,
    accessibilityMedia: clips.filter(isRecord).map(clip => ({
      kind: clip.kind, assetId: clip.assetId, label: clip.label, transcript: clip.transcript,
      language: clip.language, purpose: clip.purpose, signedLanguage: clip.signedLanguage,
      captionAssetId: clip.captionAssetId, captionLanguage: clip.captionLanguage,
      describedAssetId: clip.describedAssetId, describedCaptionAssetId: clip.describedCaptionAssetId,
    })),
  };
}

export function sanitizeQuestionsForContest(questions: readonly unknown[] = [], deadlinePassed = false) {
  return questions.flatMap(question => {
    const source: unknown = question instanceof mongoose.Document ? question.toObject() : question;
    if (!isRecord(source)) return [];
    if (deadlinePassed) return [withParticipantMedia(source)];
    const { correctOption: _option, correctOptionIndex: _optionIndex, correctAnswer: _answer,
      explanation: _explanation, ...raw } = source;
    if (Array.isArray(raw.options)) {
      const options: unknown[] = raw.options;
      raw.options = options.map(option => {
        if (!isRecord(option)) return option;
        const { isCorrect: _correct, ...rest } = option;
        return withParticipantMedia(rest);
      });
    }
    return [withParticipantMedia(raw)];
  });
}
