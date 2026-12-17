import { firstMediaIssue } from '../../utils/builderMediaState';
import {
  CHALLENGE_MAX_QUESTIONS,
  type BuilderMediaClip,
  type BuilderMode,
  type BuilderQuestion,
  type BuilderQuizData,
  type BuilderValidationReport,
  type ValidationIssue,
} from './types';

function inspectMediaList(
  clips: BuilderMediaClip[] | undefined,
  visibleText: string,
  questionId: string,
  questionIndex: number,
  issues: ValidationIssue[],
  labelPrefix: string
): void {
  if (!Array.isArray(clips) || clips.length === 0) return;

  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i];
    if (!clip) continue;
    const state = clip.uploadState ?? clip.status;
    if (state === 'uploading' || state === 'pending') {
      issues.push({
        id: `media-uploading-${questionId}-${labelPrefix}-${i}`,
        scope: 'media',
        severity: 'error',
        questionId,
        questionIndex,
        field: 'accessibilityMedia',
        message: `${labelPrefix}: wait for media upload to finish before publishing.`,
      });
      return;
    }
    if (state === 'error' || state === 'failed') {
      issues.push({
        id: `media-failed-${questionId}-${labelPrefix}-${i}`,
        scope: 'media',
        severity: 'error',
        questionId,
        questionIndex,
        field: 'accessibilityMedia',
        message: `${labelPrefix}: fix or remove the failed media upload.`,
      });
      return;
    }
  }

  const issue = firstMediaIssue(clips, visibleText);
  if (typeof issue === 'string' && issue.length > 0) {
    issues.push({
      id: `media-a11y-${questionId}-${labelPrefix}`,
      scope: 'media',
      severity: 'error',
      questionId,
      questionIndex,
      field: 'accessibilityMedia',
      message: `${labelPrefix}: ${issue}`,
    });
  }
}

function validateSingleQuestion(question: BuilderQuestion, index: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const label = `Question ${index + 1}`;
  const hasText = question.question.trim().length > 0;
  const hasMedia = question.accessibilityMedia.length > 0;

  if (!hasText && !hasMedia) {
    issues.push({
      id: `q-empty-prompt-${question.id}`,
      scope: 'question',
      severity: 'error',
      questionId: question.id,
      questionIndex: index,
      field: 'question',
      message: `${label}: add a question prompt or attach accessible media.`,
    });
  }

  inspectMediaList(question.accessibilityMedia, question.question, question.id, index, issues, `${label} media`);
  if (question.explanationMedia?.length) {
    inspectMediaList(
      question.explanationMedia,
      question.explanation,
      question.id,
      index,
      issues,
      `${label} explanation media`
    );
  }

  if (question.marks < 1) {
    issues.push({
      id: `q-marks-${question.id}`,
      scope: 'question',
      severity: 'error',
      questionId: question.id,
      questionIndex: index,
      field: 'marks',
      message: `${label}: points must be at least 1.`,
    });
  }

  if (question.negativeMarks < 0) {
    issues.push({
      id: `q-neg-${question.id}`,
      scope: 'question',
      severity: 'error',
      questionId: question.id,
      questionIndex: index,
      field: 'negativeMarks',
      message: `${label}: negative marks cannot be negative.`,
    });
  }

  if (question.type === 'short_answer') {
    if (!question.correctAnswerText.trim()) {
      issues.push({
        id: `q-short-answer-${question.id}`,
        scope: 'question',
        severity: 'error',
        questionId: question.id,
        questionIndex: index,
        field: 'correctAnswerText',
        message: `${label}: provide the expected reference answer for short answer grading.`,
      });
    }
    return issues;
  }

  const validOptions = question.options.filter(
    (opt) => opt.text.trim().length > 0 || (opt.accessibilityMedia?.length ?? 0) > 0
  );
  if (question.options.length < 2 || validOptions.length < 2) {
    issues.push({
      id: `q-min-options-${question.id}`,
      scope: 'question',
      severity: 'error',
      questionId: question.id,
      questionIndex: index,
      field: 'options',
      message: `${label}: at least 2 non-empty options are required.`,
    });
  }

  const blankOptions = question.options.filter(
    (opt) => opt.text.trim().length === 0 && (opt.accessibilityMedia?.length ?? 0) === 0
  );
  if (blankOptions.length > 0 && question.options.length >= 2) {
    issues.push({
      id: `q-blank-option-${question.id}`,
      scope: 'question',
      severity: 'warning',
      questionId: question.id,
      questionIndex: index,
      field: 'options',
      message: `${label}: ${blankOptions.length} option${blankOptions.length === 1 ? ' has' : 's have'} no text or media.`,
    });
  }

  const correctCount = question.options.filter((opt) => opt.isCorrect).length;
  if (correctCount === 0) {
    issues.push({
      id: `q-no-correct-${question.id}`,
      scope: 'question',
      severity: 'error',
      questionId: question.id,
      questionIndex: index,
      field: 'options',
      message: `${label}: mark at least one correct option.`,
    });
  } else if (question.type !== 'checkboxes' && correctCount > 1) {
    issues.push({
      id: `q-multi-correct-${question.id}`,
      scope: 'question',
      severity: 'warning',
      questionId: question.id,
      questionIndex: index,
      field: 'options',
      message: `${label}: single-choice question has ${correctCount} options marked correct.`,
    });
  }

  for (let i = 0; i < question.options.length; i += 1) {
    const opt = question.options[i];
    if (opt?.accessibilityMedia?.length) {
      inspectMediaList(
        opt.accessibilityMedia,
        opt.text,
        question.id,
        index,
        issues,
        `${label} Option ${i + 1}`
      );
    }
  }

  return issues;
}

export function validateBuilderState(
  data: BuilderQuizData,
  mode: BuilderMode
): BuilderValidationReport {
  const issues: ValidationIssue[] = [];
  const trimmedTitle = data.title.trim();

  if (!trimmedTitle) {
    issues.push({
      id: 'quiz-missing-title',
      scope: 'quiz',
      severity: 'error',
      field: 'title',
      message: `${mode === 'challenge' ? 'Challenge' : 'Quiz'} title is required.`,
    });
  } else if (trimmedTitle === 'Untitled Quiz' || trimmedTitle === 'Untitled Challenge') {
    issues.push({
      id: 'quiz-default-title',
      scope: 'quiz',
      severity: 'warning',
      field: 'title',
      message: 'Give your assessment a descriptive title before sharing.',
    });
  }

  if (data.questions.length === 0) {
    issues.push({
      id: 'quiz-no-questions',
      scope: 'quiz',
      severity: 'error',
      field: 'questions',
      message: 'Add at least 1 question before publishing.',
    });
  }

  if (mode === 'challenge') {
    if (data.questions.length > CHALLENGE_MAX_QUESTIONS) {
      issues.push({
        id: 'challenge-max-questions',
        scope: 'quiz',
        severity: 'error',
        field: 'questions',
        message: `Challenges support at most ${CHALLENGE_MAX_QUESTIONS} questions.`,
      });
    }
    if (!Number.isFinite(data.challenge.durationMinutes) || data.challenge.durationMinutes <= 0) {
      issues.push({
        id: 'challenge-duration',
        scope: 'quiz',
        severity: 'error',
        field: 'durationMinutes',
        message: 'Challenges require a positive duration in minutes.',
      });
    }
    const parsedDeadline = data.challenge.deadlineAt ? new Date(data.challenge.deadlineAt) : null;
    if (!parsedDeadline || Number.isNaN(parsedDeadline.getTime()) || parsedDeadline.getTime() <= Date.now()) {
      issues.push({
        id: 'challenge-deadline',
        scope: 'quiz',
        severity: 'error',
        field: 'deadlineAt',
        message: 'Challenges require a deadline strictly in the future.',
      });
    }
  } else if (data.settings.timerMode !== 'none' && data.settings.timeLimit <= 0) {
    issues.push({
      id: 'quiz-timer-limit',
      scope: 'quiz',
      severity: 'warning',
      field: 'timeLimit',
      message: 'Set a positive time limit (minutes) when using soft or strict timer mode.',
    });
  }

  const issuesByQuestionId: Record<string, ValidationIssue[]> = {};
  for (let i = 0; i < data.questions.length; i += 1) {
    const q = data.questions[i];
    if (!q) continue;
    const qIssues = validateSingleQuestion(q, i);
    if (qIssues.length > 0) {
      issuesByQuestionId[q.id] = qIssues;
      issues.push(...qIssues);
    }
  }

  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');

  const validQuestionsCount = data.questions.filter((q) => {
    const qIssues = issuesByQuestionId[q.id] ?? [];
    return !qIssues.some((issue) => issue.severity === 'error');
  }).length;

  let readinessScore = 10;
  if (trimmedTitle && trimmedTitle !== 'Untitled Quiz' && trimmedTitle !== 'Untitled Challenge') {
    readinessScore += 20;
  }
  if (data.category.trim() && data.category !== 'General') {
    readinessScore += 10;
  }
  if (data.description.trim()) {
    readinessScore += 10;
  }
  if (data.questions.length > 0) {
    readinessScore += Math.round((validQuestionsCount / data.questions.length) * 40);
  }
  if (errors.length === 0 && data.questions.length > 0) {
    readinessScore += 10;
  }

  return {
    canPublish: errors.length === 0,
    readinessScore: Math.min(100, Math.max(0, readinessScore)),
    errors,
    warnings,
    issuesByQuestionId,
  };
}
