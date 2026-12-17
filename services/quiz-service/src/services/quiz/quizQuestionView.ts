import { isRecord } from '../../utils/requestValues.js';

function questionRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) return {};
  const raw: unknown = typeof value.toObject === 'function' ? value.toObject() : value;
  return isRecord(raw) ? raw : {};
}

function participantMedia(item: Record<string, unknown>) {
  if (!Array.isArray(item.accessibilityMedia) || !item.accessibilityMedia.length) return item;
  const clips: readonly unknown[] = item.accessibilityMedia;
  return { ...item, accessibilityMedia: clips.filter(isRecord).map(clip => ({
    kind: clip.kind, assetId: clip.assetId, label: clip.label, transcript: clip.transcript,
    language: clip.language, purpose: clip.purpose, signedLanguage: clip.signedLanguage,
    captionAssetId: clip.captionAssetId, captionLanguage: clip.captionLanguage,
    describedAssetId: clip.describedAssetId, describedCaptionAssetId: clip.describedCaptionAssetId,
  })) };
}

export function sanitizeQuestionsForClient(questions: readonly unknown[] | null | undefined, {
  isOwner = false, isChallenge = false, deadlinePassed = false,
}: { isOwner?: boolean; isChallenge?: boolean; deadlinePassed?: boolean } = {}) {
  const revealAnswers = isChallenge ? deadlinePassed : isOwner;
  return (questions ?? []).map(question => {
    const raw = questionRecord(question);
    if (revealAnswers) return { ...raw };

    const { correctAnswer, explanation, explanationMedia, ...safeQuestion } = raw;
    if (Array.isArray(safeQuestion.options)) {
      const options: readonly unknown[] = safeQuestion.options;
      safeQuestion.options = options.map(option => {
        const { isCorrect, ...safeOption } = questionRecord(option);
        return participantMedia(safeOption);
      });
    }
    return participantMedia(safeQuestion);
  });
}
