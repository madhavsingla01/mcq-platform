import { BankQuestionDraftFields, BankQuestionFields, BankQuestionRecord } from '../../../../../contracts/v1/question-bank.js';

export const bankTypes: readonly [BankQuestionFields['questionType'], string][] = [
  ['multiple_choice', 'Single choice'], ['checkboxes', 'Multiple select'], ['dropdown', 'Dropdown'], ['short_answer', 'Short answer'],
  ['paragraph', 'Paragraph'], ['file_upload', 'File upload'], ['linear_scale', 'Linear scale'], ['rating', 'Rating'],
  ['multiple_choice_grid', 'Single-choice grid'], ['tick_box_grid', 'Checkbox grid'], ['date', 'Date'], ['time', 'Time'],
  ['code', 'Code'], ['coding_link', 'Coding link'],
];
export const difficulties: BankQuestionFields['difficulty'][] = ['All Levels', 'Beginner', 'Intermediate', 'Advanced'];
export const typeName = (type: string) => bankTypes.find(([value]) => value === type)?.[1] || type;
export function blankBankQuestion(): BankQuestionFields {
  return { questionText: '', questionType: 'multiple_choice', category: 'General', difficulty: 'All Levels', tags: [],
    explanation: '', accessibilityMedia: [], options: ['A', 'B'].map(label => ({ optionId: crypto.randomUUID(), label,
      text: '', isCorrect: false, accessibilityMedia: [] })) };
}
export function bankFields(item: BankQuestionRecord): BankQuestionFields {
  return structuredClone({ questionText: item.questionText, questionType: item.questionType, category: item.category,
    difficulty: item.difficulty, tags: item.tags, explanation: item.explanation, accessibilityMedia: item.accessibilityMedia,
    options: item.options, ...(item.correctAnswer === undefined ? {} : { correctAnswer: item.correctAnswer }) });
}
export function recoveredBankDraft(owner: string): { fields: BankQuestionFields; item?: BankQuestionRecord } | null {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(`quizfocus:bank-draft:${owner}`) || 'null');
    if (!raw || typeof raw !== 'object' || !('fields' in raw)) return null;
    const fields = BankQuestionDraftFields.safeParse(raw.fields);
    const item = 'item' in raw ? BankQuestionRecord.safeParse(raw.item) : null;
    if (!fields.success || item && (!item.success || item.data.userId !== owner)) return null;
    return { fields: fields.data, ...(item?.success ? { item: item.data } : {}) };
  } catch { return null; }
}
