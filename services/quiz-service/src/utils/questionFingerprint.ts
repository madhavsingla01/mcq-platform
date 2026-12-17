import { createHash } from 'node:crypto';

/**
 * Normalizes text for deterministic semantic equivalence checking.
 * Applies Unicode NFKC normalization, strips leading/trailing whitespace,
 * converts to lowercase, and collapses internal whitespace runs.
 */
export function canonicalizeText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface QuestionFingerprintInput {
  questionText: string;
  questionType?: string;
  options?: ReadonlyArray<{ text?: string | undefined; label?: string | undefined; optionId?: string | undefined;
    isCorrect?: boolean | undefined; accessibilityMedia?: readonly unknown[] | undefined }>;
  correctAnswer?: unknown;
  accessibilityMedia?: readonly unknown[];
}

/**
 * Computes a collision-resistant deterministic SHA-256 fingerprint
 * representing the canonical content of a question.
 */
export function computeLegacyQuestionFingerprint(question: QuestionFingerprintInput): string {
  const prompt = canonicalizeText(question.questionText || '');
  const type = (question.questionType || 'multiple_choice').toLowerCase();

  const sortedOptions = (question.options || [])
    .map(opt => ({
      text: canonicalizeText(opt.text || ''),
      isCorrect: Boolean(opt.isCorrect),
    }))
    .sort((a, b) => a.text.localeCompare(b.text));

  const payload = JSON.stringify({
    prompt,
    type,
    options: sortedOptions,
  });

  return createHash('sha256').update(payload).digest('hex');
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function canonicalAnswer(value: unknown, depth = 0): unknown {
  if (depth > 12) return '[unsupported-depth]';
  // Written/code answers are case and whitespace sensitive; do not turn distinct answers into a duplicate.
  if (typeof value === 'string') return value;
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item: unknown) => canonicalAnswer(item, depth + 1));
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalAnswer(value[key], depth + 1)]));
  return null;
}

function mediaContent(value: readonly unknown[] | undefined) {
  const fields = ['kind', 'assetId', 'captionAssetId', 'describedAssetId', 'describedCaptionAssetId', 'label',
    'transcript', 'language', 'captionLanguage', 'signedLanguage', 'purpose'];
  return (value || []).filter(record).map(clip => Object.fromEntries(fields.map(key => [key,
    typeof clip[key] === 'string' && clip[key] !== '' ? canonicalAnswer(clip[key]) : key === 'purpose' ? 'speech' : null])))
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

/** Version two includes answer semantics and media; the legacy hash is retained for indexed lookups of old records. */
export function computeQuestionFingerprint(question: QuestionFingerprintInput): string {
  const type = question.questionType || 'multiple_choice';
  const options = question.options || [];
  const keys = options.map(option => JSON.stringify({ text: canonicalizeText(option.text), media: mediaContent(option.accessibilityMedia) }));
  const flagged = keys.filter((_key, index) => options[index]?.isCorrect === true).sort();
  let answer: unknown = canonicalAnswer(question.correctAnswer);
  if (['multiple_choice', 'dropdown', 'checkboxes'].includes(type)) {
    const raw = question.correctAnswer;
    const tokens: unknown[] = raw === undefined || raw === null || raw === '' ? [] : Array.isArray(raw) ? raw : [raw];
    const selected: string[] = [];
    let resolved = true;
    for (const token of tokens) {
      if (typeof token !== 'string' && typeof token !== 'number') { resolved = false; break; }
      const text = String(token).trim();
      let index = options.findIndex((option, optionIndex) => option.optionId === text
        || (option.label || String.fromCharCode(65 + optionIndex)).toUpperCase() === text.toUpperCase()
        || canonicalizeText(option.text) === canonicalizeText(text));
      if (index < 0 && /^\d+$/u.test(text)) index = Number(text) - 1;
      const key = keys[index];
      if (!key) { resolved = false; break; }
      selected.push(key);
    }
    const effective = [...new Set(tokens.length ? selected : flagged)].sort();
    answer = resolved ? { selected: effective, conflictingFlags: flagged.length && JSON.stringify(flagged) !== JSON.stringify(effective) ? flagged : [] }
      : { unresolved: canonicalAnswer(raw), flagged };
  }
  const payload = { version: 2, prompt: canonicalizeText(question.questionText), type,
    options: keys.toSorted(), answer, media: mediaContent(question.accessibilityMedia) };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
