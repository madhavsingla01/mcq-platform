import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Flag,
  KeyRound,
  Monitor,
  Play,
  RotateCcw,
  Shuffle,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import MarkdownMath from '../../../components/markdown/MarkdownMath';
import AccessibleMedia, { type ParticipantClip } from '../../../components/media/AccessibleMedia';
import {
  toParticipantPreviewQuiz,
  type PreviewQuestionItem,
} from '../serializers';
import type { BuilderMediaClip, BuilderMode, BuilderQuizData } from '../types';

export interface ParticipantPreviewModalProps {
  isOpen: boolean;
  quizData: BuilderQuizData;
  mode: BuilderMode;
  quizId: string | null;
  initialQuestionId?: string | null;
  onClose: () => void;
}

type PreviewStage = 'entry' | 'player' | 'summary';
type PreviewViewport = 'desktop' | 'mobile';

function toParticipantClips(rawClips: BuilderMediaClip[] | undefined): ParticipantClip[] {
  if (!Array.isArray(rawClips)) return [];
  const result: ParticipantClip[] = [];
  for (const clip of rawClips) {
    const rawKind = clip.kind ?? clip.type;
    const kind: 'audio' | 'video' | 'image' =
      rawKind === 'audio' ? 'audio' : rawKind === 'video' ? 'video' : 'image';
    result.push({
      kind,
      assetId: typeof clip['assetId'] === 'string' ? clip['assetId'] : null,
      captionAssetId: typeof clip['captionAssetId'] === 'string' ? clip['captionAssetId'] : null,
      describedAssetId:
        typeof clip['describedAssetId'] === 'string' ? clip['describedAssetId'] : null,
      describedCaptionAssetId:
        typeof clip['describedCaptionAssetId'] === 'string'
          ? clip['describedCaptionAssetId']
          : null,
      ...(typeof clip['label'] === 'string' ? { label: clip['label'] } : {}),
      ...(typeof clip.transcript === 'string' ? { transcript: clip.transcript } : {}),
      ...(typeof clip['language'] === 'string' ? { language: clip['language'] } : {}),
      ...(typeof clip['captionLanguage'] === 'string'
        ? { captionLanguage: clip['captionLanguage'] }
        : {}),
      ...(typeof clip['purpose'] === 'string' ? { purpose: clip['purpose'] } : {}),
      ...(typeof clip['signedLanguage'] === 'string'
        ? { signedLanguage: clip['signedLanguage'] }
        : {}),
    });
  }
  return result;
}

function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function evaluateQuestionAnswer(
  question: PreviewQuestionItem,
  response: string | string[] | undefined
): { isAnswered: boolean; isCorrect: boolean; earned: number } {
  if (question.questionType === 'short_answer') {
    const given = typeof response === 'string' ? response.trim() : '';
    if (!given) return { isAnswered: false, isCorrect: false, earned: 0 };
    const expected = question.correctAnswerText.trim().toLowerCase();
    const isCorrect = expected.length > 0 && given.toLowerCase() === expected;
    return {
      isAnswered: true,
      isCorrect,
      earned: isCorrect ? question.marks : -question.negativeMarks,
    };
  }

  if (question.questionType === 'checkboxes') {
    const picked = Array.isArray(response) ? response : [];
    if (picked.length === 0) return { isAnswered: false, isCorrect: false, earned: 0 };
    const expectedSet = new Set(question.correctLabels);
    const pickedSet = new Set(picked);
    const isCorrect =
      expectedSet.size > 0 &&
      expectedSet.size === pickedSet.size &&
      [...expectedSet].every((label) => pickedSet.has(label));
    return {
      isAnswered: true,
      isCorrect,
      earned: isCorrect ? question.marks : -question.negativeMarks,
    };
  }

  const chosen = typeof response === 'string' ? response : '';
  if (!chosen) return { isAnswered: false, isCorrect: false, earned: 0 };
  const isCorrect = question.correctLabels.includes(chosen);
  return {
    isAnswered: true,
    isCorrect,
    earned: isCorrect ? question.marks : -question.negativeMarks,
  };
}

export const ParticipantPreviewModal: React.FC<ParticipantPreviewModalProps> = ({
  isOpen,
  quizData,
  mode,
  quizId,
  initialQuestionId = null,
  onClose,
}) => {
  const [stage, setStage] = useState<PreviewStage>('entry');
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const [applyShuffle, setApplyShuffle] = useState<boolean>(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(42);
  const [showAnswerKey, setShowAnswerKey] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [responses, setResponses] = useState<Record<string, string | string[]>>({});
  const [revealedFeedbackIds, setRevealedFeedbackIds] = useState<Record<string, boolean>>({});
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const previewQuiz = useMemo(
    () =>
      toParticipantPreviewQuiz(quizData, mode, {
        applyShuffle,
        seed: shuffleSeed,
      }),
    [quizData, mode, applyShuffle, shuffleSeed]
  );

  // Sync start question when opening cleanly
  useEffect(() => {
    if (!isOpen) return;
    setStage('entry');
    setResponses({});
    setRevealedFeedbackIds({});
    setFlaggedIds({});
    setElapsedSeconds(0);
    if (initialQuestionId) {
      const idx = previewQuiz.questions.findIndex((q) => q.id === initialQuestionId);
      setCurrentIndex(idx >= 0 ? idx : 0);
    } else {
      setCurrentIndex(0);
    }
  }, [isOpen, initialQuestionId]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || stage !== 'player') return undefined;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, stage]);

  const currentQuestion = previewQuiz.questions[currentIndex] ?? previewQuiz.questions[0] ?? null;

  const summary = useMemo(() => {
    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;
    let rawScore = 0;

    const perQuestion = previewQuiz.questions.map((question) => {
      const outcome = evaluateQuestionAnswer(question, responses[question.id]);
      if (!outcome.isAnswered) {
        unansweredCount += 1;
      } else if (outcome.isCorrect) {
        correctCount += 1;
      } else {
        wrongCount += 1;
      }
      rawScore += outcome.earned;
      return { question, outcome };
    });

    const netScore = Math.max(0, Number(rawScore.toFixed(2)));
    const percentage =
      previewQuiz.totalMarks > 0
        ? Math.min(100, Math.round((netScore / previewQuiz.totalMarks) * 100))
        : 0;

    return {
      correctCount,
      wrongCount,
      unansweredCount,
      netScore,
      percentage,
      perQuestion,
    };
  }, [previewQuiz, responses]);

  if (!isOpen) return null;

  const handleRestartPreview = (nextStage: PreviewStage = 'player') => {
    setResponses({});
    setRevealedFeedbackIds({});
    setFlaggedIds({});
    setElapsedSeconds(0);
    setCurrentIndex(0);
    setShuffleSeed((s) => s + 1);
    setStage(nextStage);
  };

  const handleSelectSingle = (question: PreviewQuestionItem, optionLabel: string) => {
    if (previewQuiz.settings.instantFeedback && revealedFeedbackIds[question.id]) {
      return;
    }
    setResponses((prev) => ({ ...prev, [question.id]: optionLabel }));
    if (previewQuiz.settings.instantFeedback) {
      setRevealedFeedbackIds((prev) => ({ ...prev, [question.id]: true }));
    }
  };

  const handleToggleCheckbox = (question: PreviewQuestionItem, optionLabel: string) => {
    if (previewQuiz.settings.instantFeedback && revealedFeedbackIds[question.id]) {
      return;
    }
    setResponses((prev) => {
      const current = Array.isArray(prev[question.id]) ? prev[question.id] : [];
      const currentArr = Array.isArray(current) ? current : [];
      const exists = currentArr.includes(optionLabel);
      const next = exists
        ? currentArr.filter((item) => item !== optionLabel)
        : [...currentArr, optionLabel];
      return { ...prev, [question.id]: next };
    });
  };

  const totalTimerSeconds =
    previewQuiz.durationMinutes > 0 && (previewQuiz.isChallenge || previewQuiz.settings.timerMode !== 'none')
      ? previewQuiz.durationMinutes * 60
      : 0;
  const remainingTimerSeconds = totalTimerSeconds > 0 ? Math.max(0, totalTimerSeconds - elapsedSeconds) : 0;

  const currentResponse = currentQuestion ? responses[currentQuestion.id] : undefined;
  const currentEvaluation = currentQuestion
    ? evaluateQuestionAnswer(currentQuestion, currentResponse)
    : null;
  const isFeedbackVisible = Boolean(
    currentQuestion &&
      (showAnswerKey ||
        stage === 'summary' ||
        (previewQuiz.settings.instantFeedback && revealedFeedbackIds[currentQuestion.id]))
  );

  return (
    <div
      className="uqb-preview-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Participant quiz preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="uqb-preview-modal">
        <div className="uqb-preview-toolbar">
          <div className="uqb-preview-toolbar-left">
            <span className="uqb-preview-badge">
              <Eye size={13} aria-hidden="true" />
              <span>End-User Preview · Simulated (Not Recorded)</span>
            </span>

            <div className="uqb-preview-segmented" role="tablist" aria-label="Preview screen stage">
              <button
                type="button"
                role="tab"
                aria-selected={stage === 'entry'}
                className={stage === 'entry' ? 'is-active' : ''}
                onClick={() => setStage('entry')}
              >
                Entry Screen
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={stage === 'player'}
                className={stage === 'player' ? 'is-active' : ''}
                onClick={() => setStage('player')}
              >
                Player ({previewQuiz.questions.length} Qs)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={stage === 'summary'}
                className={stage === 'summary' ? 'is-active' : ''}
                onClick={() => setStage('summary')}
              >
                Summary
              </button>
            </div>
          </div>

          <div className="uqb-preview-toolbar-controls">
            {(previewQuiz.settings.shuffleQuestions || previewQuiz.settings.shuffleOptions) && (
              <button
                type="button"
                className={`uqb-chip-btn ${applyShuffle ? 'is-active' : ''}`}
                onClick={() => setApplyShuffle((prev) => !prev)}
                title="Preview configured question/option shuffle"
              >
                <Shuffle size={13} aria-hidden="true" />
                <span>{applyShuffle ? 'Shuffled' : 'Test Shuffle'}</span>
              </button>
            )}

            <button
              type="button"
              className={`uqb-chip-btn ${showAnswerKey ? 'is-active' : ''}`}
              onClick={() => setShowAnswerKey((prev) => !prev)}
              aria-pressed={showAnswerKey}
            >
              <KeyRound size={13} aria-hidden="true" />
              <span>Answer Key</span>
            </button>

            <div className="uqb-preview-segmented" role="group" aria-label="Viewport size">
              <button
                type="button"
                className={viewport === 'desktop' ? 'is-active' : ''}
                onClick={() => setViewport('desktop')}
                aria-label="Desktop preview width"
              >
                <Monitor size={13} />
              </button>
              <button
                type="button"
                className={viewport === 'mobile' ? 'is-active' : ''}
                onClick={() => setViewport('mobile')}
                aria-label="Mobile preview width"
              >
                <Smartphone size={13} />
              </button>
            </div>

            <button
              type="button"
              className="uqb-chip-btn"
              onClick={() => handleRestartPreview(stage)}
              title="Reset simulated preview answers"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              className="uqb-icon-btn"
              onClick={onClose}
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="uqb-preview-viewport">
          <div className={`uqb-preview-frame ${viewport === 'mobile' ? 'is-mobile' : ''}`}>
            {stage === 'entry' && (
              <div className="uqb-preview-entry">
                {previewQuiz.thumbnail && (
                  <div className="uqb-preview-cover">
                    <img src={previewQuiz.thumbnail} alt={`${previewQuiz.title} cover artwork`} />
                  </div>
                )}

                <div className="uqb-preview-entry-card">
                  <div className="uqb-bank-card-meta">
                    <span className="uqb-tag-pill">
                      {previewQuiz.isChallenge ? 'Timed Challenge' : 'Quiz'}
                    </span>
                    <span className="uqb-tag-pill">{previewQuiz.category}</span>
                    <span className="uqb-tag-pill">{previewQuiz.difficulty}</span>
                    <span className="uqb-tag-pill">
                      {previewQuiz.visibility === 'public' ? 'Public' : 'Private'}
                    </span>
                  </div>

                  <h2>{previewQuiz.title}</h2>
                  {previewQuiz.description ? (
                    <p className="uqb-preview-entry-desc">{previewQuiz.description}</p>
                  ) : (
                    <p className="uqb-preview-entry-desc">No description provided.</p>
                  )}

                  <div className="uqb-preview-stats">
                    <div className="uqb-preview-stat">
                      <span>Questions</span>
                      <strong>{previewQuiz.questionCount}</strong>
                    </div>
                    <div className="uqb-preview-stat">
                      <span>Total Points</span>
                      <strong>{previewQuiz.totalMarks}</strong>
                    </div>
                    <div className="uqb-preview-stat">
                      <span>Timer</span>
                      <strong>
                        {totalTimerSeconds > 0
                          ? `${previewQuiz.durationMinutes} min (${previewQuiz.settings.timerMode})`
                          : 'Untimed'}
                      </strong>
                    </div>
                    <div className="uqb-preview-stat">
                      <span>Instant Feedback</span>
                      <strong>{previewQuiz.settings.instantFeedback ? 'On' : 'Off'}</strong>
                    </div>
                    <div className="uqb-preview-stat">
                      <span>Post-Submit Review</span>
                      <strong>{previewQuiz.settings.allowReview ? 'Allowed' : 'Sealed'}</strong>
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      className="uqb-primary-btn"
                      onClick={() => setStage('player')}
                      disabled={previewQuiz.questions.length === 0}
                    >
                      <Play size={15} aria-hidden="true" />
                      <span>
                        {previewQuiz.isChallenge ? 'Enter Challenge Preview' : 'Start Quiz Preview'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {stage === 'player' && currentQuestion && (
              <div className="uqb-preview-player">
                <div className="uqb-preview-player-bar">
                  <div>
                    <strong>
                      Question {currentIndex + 1} of {previewQuiz.questions.length}
                    </strong>
                    <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--color-text-muted)' }}>
                      +{currentQuestion.marks} pts
                      {currentQuestion.negativeMarks > 0
                        ? ` · -${currentQuestion.negativeMarks} wrong`
                        : ''}
                    </span>
                  </div>

                  <div className="uqb-bank-card-meta">
                    <span className="uqb-tag-pill">
                      <Clock size={12} aria-hidden="true" style={{ marginRight: 4 }} />
                      {totalTimerSeconds > 0
                        ? `${formatTimerClock(remainingTimerSeconds)} left`
                        : `${formatTimerClock(elapsedSeconds)} elapsed`}
                    </span>

                    <button
                      type="button"
                      className={`uqb-chip-btn ${flaggedIds[currentQuestion.id] ? 'is-active' : ''}`}
                      onClick={() =>
                        setFlaggedIds((prev) => ({
                          ...prev,
                          [currentQuestion.id]: !prev[currentQuestion.id],
                        }))
                      }
                      aria-pressed={Boolean(flaggedIds[currentQuestion.id])}
                    >
                      <Flag size={13} aria-hidden="true" />
                      <span>{flaggedIds[currentQuestion.id] ? 'Flagged' : 'Flag'}</span>
                    </button>
                  </div>
                </div>

                <div className="uqb-preview-dots" role="navigation" aria-label="Preview question jump">
                  {previewQuiz.questions.map((q, idx) => {
                    const evalState = evaluateQuestionAnswer(q, responses[q.id]);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        className={[
                          'uqb-preview-dot',
                          idx === currentIndex ? 'is-current' : '',
                          evalState.isAnswered ? 'is-answered' : '',
                          flaggedIds[q.id] ? 'is-flagged' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => setCurrentIndex(idx)}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>

                <div className="uqb-preview-question-card">
                  <div className="uqb-preview-prompt">
                    <MarkdownMath content={currentQuestion.questionText} components={undefined} />
                  </div>

                  {currentQuestion.accessibilityMedia.length > 0 && (
                    <AccessibleMedia
                      clips={toParticipantClips(currentQuestion.accessibilityMedia)}
                      text={currentQuestion.questionText}
                      quizId={quizId}
                      preview
                    />
                  )}

                  {currentQuestion.questionType === 'short_answer' ? (
                    <div className="uqb-preview-options">
                      <input
                        type="text"
                        className="uqb-input"
                        placeholder="Type participant short answer..."
                        value={typeof currentResponse === 'string' ? currentResponse : ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setResponses((prev) => ({ ...prev, [currentQuestion.id]: val }));
                        }}
                        aria-label="Preview short answer input"
                      />
                      {previewQuiz.settings.instantFeedback && !revealedFeedbackIds[currentQuestion.id] && (
                        <div>
                          <button
                            type="button"
                            className="uqb-chip-btn is-active"
                            onClick={() =>
                              setRevealedFeedbackIds((prev) => ({ ...prev, [currentQuestion.id]: true }))
                            }
                          >
                            Check Answer
                          </button>
                        </div>
                      )}
                      {isFeedbackVisible && currentQuestion.correctAnswerText && (
                        <div className="uqb-preview-explanation">
                          <strong>Expected Answer:</strong> {currentQuestion.correctAnswerText}
                        </div>
                      )}
                    </div>
                  ) : currentQuestion.questionType === 'dropdown' ? (
                    <div className="uqb-preview-options">
                      <select
                        className="uqb-select"
                        value={typeof currentResponse === 'string' ? currentResponse : ''}
                        onChange={(e) => handleSelectSingle(currentQuestion, e.target.value)}
                        aria-label="Preview dropdown answer"
                      >
                        <option value="">Select an option...</option>
                        {currentQuestion.options.map((opt) => (
                          <option key={opt.id} value={opt.label}>
                            {opt.label}. {opt.text || '(Empty option)'}
                          </option>
                        ))}
                      </select>
                      {isFeedbackVisible && (
                        <div className="uqb-preview-explanation">
                          <strong>Correct option:</strong> {currentQuestion.correctLabels.join(', ') || 'None'}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="uqb-preview-options">
                      {currentQuestion.options.map((opt) => {
                        const isMulti = currentQuestion.questionType === 'checkboxes';
                        const isSelected = isMulti
                          ? Array.isArray(currentResponse) && currentResponse.includes(opt.label)
                          : currentResponse === opt.label;
                        const showCorrectStyle = isFeedbackVisible && opt.isCorrect;
                        const showWrongStyle = isFeedbackVisible && isSelected && !opt.isCorrect;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={[
                              'uqb-preview-option',
                              isSelected ? 'is-selected' : '',
                              showCorrectStyle ? 'is-correct' : '',
                              showWrongStyle ? 'is-wrong' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            onClick={() =>
                              isMulti
                                ? handleToggleCheckbox(currentQuestion, opt.label)
                                : handleSelectSingle(currentQuestion, opt.label)
                            }
                            aria-pressed={isSelected}
                          >
                            <span className="uqb-preview-option-key">{opt.label}</span>
                            <div style={{ flex: 1 }}>
                              <MarkdownMath content={opt.text || '(Empty option)'} components={undefined} />
                              {opt.accessibilityMedia.length > 0 && (
                                <AccessibleMedia
                                  clips={toParticipantClips(opt.accessibilityMedia)}
                                  text={opt.text}
                                  quizId={quizId}
                                  preview
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}

                      {currentQuestion.questionType === 'checkboxes' &&
                        previewQuiz.settings.instantFeedback &&
                        !revealedFeedbackIds[currentQuestion.id] && (
                          <div>
                            <button
                              type="button"
                              className="uqb-chip-btn is-active"
                              onClick={() =>
                                setRevealedFeedbackIds((prev) => ({ ...prev, [currentQuestion.id]: true }))
                              }
                            >
                              Check Selected Answers
                            </button>
                          </div>
                        )}
                    </div>
                  )}

                  {isFeedbackVisible && currentEvaluation?.isAnswered && (
                    <div className="uqb-preview-explanation">
                      <strong>
                        {currentEvaluation.isCorrect
                          ? `Correct (+${currentQuestion.marks} pts)`
                          : `Incorrect (${currentQuestion.negativeMarks > 0 ? `-${currentQuestion.negativeMarks}` : '0'} pts)`}
                      </strong>
                    </div>
                  )}

                  {isFeedbackVisible &&
                    (previewQuiz.settings.showExplanation || showAnswerKey) &&
                    (currentQuestion.explanation || currentQuestion.explanationMedia.length > 0) && (
                      <div className="uqb-preview-explanation">
                        {currentQuestion.explanation && (
                          <>
                            <strong>Explanation:</strong>{' '}
                            <MarkdownMath content={currentQuestion.explanation} components={undefined} />
                          </>
                        )}
                        {currentQuestion.explanationMedia.length > 0 && (
                          <AccessibleMedia
                            clips={toParticipantClips(currentQuestion.explanationMedia)}
                            text={currentQuestion.explanation}
                            quizId={quizId}
                            preview
                          />
                        )}
                      </div>
                    )}
                </div>

                <div className="uqb-preview-nav-row">
                  <button
                    type="button"
                    className="uqb-tool-btn"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
                  >
                    <ChevronLeft size={15} aria-hidden="true" />
                    <span>Previous</span>
                  </button>

                  <div className="uqb-bank-card-meta">
                    {currentIndex < previewQuiz.questions.length - 1 ? (
                      <button
                        type="button"
                        className="uqb-primary-btn"
                        onClick={() =>
                          setCurrentIndex((idx) => Math.min(previewQuiz.questions.length - 1, idx + 1))
                        }
                      >
                        <span>Next</span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="uqb-primary-btn"
                        onClick={() => setStage('summary')}
                      >
                        <span>Finish Preview</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {stage === 'summary' && (
              <div className="uqb-preview-entry">
                <div className="uqb-preview-entry-card">
                  <div className="uqb-bank-card-meta">
                    <span className="uqb-tag-pill">Simulated Result</span>
                    <span className="uqb-tag-pill">{formatTimerClock(elapsedSeconds)} elapsed</span>
                  </div>
                  <h2>
                    {summary.netScore} / {previewQuiz.totalMarks} pts ({summary.percentage}%)
                  </h2>

                  <div className="uqb-preview-stats">
                    <div className="uqb-preview-stat">
                      <span>Correct</span>
                      <strong>{summary.correctCount}</strong>
                    </div>
                    <div className="uqb-preview-stat">
                      <span>Incorrect</span>
                      <strong>{summary.wrongCount}</strong>
                    </div>
                    <div className="uqb-preview-stat">
                      <span>Unanswered</span>
                      <strong>{summary.unansweredCount}</strong>
                    </div>
                  </div>

                  <div className="uqb-preview-nav-row">
                    <button
                      type="button"
                      className="uqb-tool-btn"
                      onClick={() => setStage('player')}
                    >
                      Back to Questions
                    </button>
                    <button
                      type="button"
                      className="uqb-primary-btn"
                      onClick={() => handleRestartPreview('player')}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Restart Preview</span>
                    </button>
                  </div>
                </div>

                {(previewQuiz.settings.allowReview || showAnswerKey) ? (
                  previewQuiz.questions.map((q, idx) => {
                    const row = summary.perQuestion[idx];
                    const outcome = row?.outcome ?? { isAnswered: false, isCorrect: false, earned: 0 };
                    return (
                      <div key={q.id} className="uqb-preview-question-card">
                        <div className="uqb-preview-nav-row">
                          <strong>Question {idx + 1}</strong>
                          <span
                            className="uqb-tag-pill"
                            style={{
                              color: outcome.isCorrect
                                ? 'var(--color-success)'
                                : outcome.isAnswered
                                  ? 'var(--color-danger)'
                                  : 'var(--color-text-muted)',
                            }}
                          >
                            {outcome.isCorrect ? (
                              <>
                                <CheckCircle2 size={12} aria-hidden="true" style={{ marginRight: 4 }} />
                                Correct (+{q.marks})
                              </>
                            ) : outcome.isAnswered ? (
                              <>
                                <XCircle size={12} aria-hidden="true" style={{ marginRight: 4 }} />
                                Incorrect ({outcome.earned})
                              </>
                            ) : (
                              'Unanswered'
                            )}
                          </span>
                        </div>
                        <MarkdownMath content={q.questionText} components={undefined} />
                        <div className="uqb-preview-explanation">
                          <strong>Answer Key:</strong>{' '}
                          {q.questionType === 'short_answer'
                            ? q.correctAnswerText || 'N/A'
                            : q.options
                                .filter((o) => o.isCorrect)
                                .map((o) => `${o.label}. ${o.text}`)
                                .join(' · ') || 'None'}
                          {q.explanation ? ` — ${q.explanation}` : ''}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="uqb-panel-notice">
                    Post-submission answer review is disabled in your Configuration rules. Enable
                    <strong> Answer Key</strong> in the preview toolbar to inspect answers anyway.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

export default ParticipantPreviewModal;
