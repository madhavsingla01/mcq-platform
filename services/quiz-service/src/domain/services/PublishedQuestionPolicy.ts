import { DomainError } from '../errors/DomainError.js';

interface PublishedQuestion {
  questionType?: unknown;
  questionNumber?: unknown;
  options?: unknown;
  correctAnswer?: unknown;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Bank entries and drafts may be unfinished; scored, published questions must be answerable. */
export function assertPublishedQuestion(question: PublishedQuestion): void {
  const type = question.questionType || 'multiple_choice';
  const prefix = typeof question.questionNumber === 'number' ? `Question ${question.questionNumber}` : 'Question';
  if (typeof type !== 'string' || !['multiple_choice', 'dropdown', 'checkboxes', 'short_answer'].includes(type))
    throw new DomainError(`${prefix}: choose a supported quiz question type.`, 400);
  if (type === 'short_answer') {
    if (typeof question.correctAnswer !== 'string' || !question.correctAnswer.trim())
      throw new DomainError(`${prefix} is missing its expected answer.`, 400);
    return;
  }
  const options: unknown[] = Array.isArray(question.options) ? question.options : [];
  if (options.length < 2 || !options.every(record)) throw new DomainError(`${prefix} must have at least 2 valid options.`, 400);
  const labels = options.map((option, index) => typeof option.label === 'string' ? option.label.trim().toUpperCase() : String.fromCharCode(65 + index));
  if (labels.some(label => !label) || new Set(labels).size !== labels.length)
    throw new DomainError(`${prefix} must have distinct answer labels.`, 400);
  const explicit: unknown[] = Array.isArray(question.correctAnswer) ? question.correctAnswer
    : question.correctAnswer === undefined || question.correctAnswer === null || question.correctAnswer === '' ? [] : [question.correctAnswer];
  const flagged = options.flatMap((option, index) => option.isCorrect === true ? [labels[index]] : []);
  const answers: unknown[] = explicit.length ? explicit : flagged;
  if (!answers.length) throw new DomainError(`${prefix} is missing a correct answer.`, 400);
  if (answers.some(answer => typeof answer !== 'string' || !labels.includes(answer.trim().toUpperCase())))
    throw new DomainError(`${prefix} has a correct answer that does not match an option.`, 400);
  const normalizedAnswers = answers.flatMap(answer => typeof answer === 'string' ? [answer.trim().toUpperCase()] : []);
  if (new Set(normalizedAnswers).size !== normalizedAnswers.length)
    throw new DomainError(`${prefix} must not repeat a correct answer.`, 400);
  if (explicit.length && flagged.length && JSON.stringify(flagged.toSorted()) !== JSON.stringify(normalizedAnswers.toSorted()))
    throw new DomainError(`${prefix} has conflicting correct-answer selections.`, 400);
  if (type !== 'checkboxes' && (answers.length !== 1 || flagged.length > 1))
    throw new DomainError(`${prefix} needs exactly one correct answer.`, 400);
}
