import AccessibleMedia from '../../components/media/AccessibleMedia';
import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import IconNavigation from '../../components/ui/IconNavigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle, Percent, Timer, Zap, ChevronDown, EyeOff, RotateCcw, LayoutDashboard, Shield, Trophy, Lock } from 'lucide-react';
import { usePageSearch } from '../../components/search/PageSearchContext';
import api from '../../api/axios';
import { Badge, Button, Spinner } from '../../components/ui';
import { formatDurationMs, getGuestSessionId } from '../../utils/quizSession';
import './Result.css';

const hasAnswer = (answer) => Array.isArray(answer.selectedAnswer)
  ? answer.selectedAnswer.length > 0
  : Boolean(answer.selectedAnswer);
const mediaSearchText = (item) => (item.accessibilityMedia || []).flatMap(({ label, transcript }) => [label, transcript]);

const getAnswerTimeMs = (answer) => Number(answer?.timeTakenMs || 0) || Number(answer?.timeTaken || 0) * 1000;

const SCORE_TIERS = [
  { min: 90, label: 'Outstanding', color: 'var(--color-primary)' },
  { min: 75, label: 'Excellent', color: 'var(--color-primary)' },
  { min: 50, label: 'Good Work', color: 'var(--color-primary)' },
  { min: 0, label: 'Keep Practicing', color: 'var(--color-primary)' },
];

const RESULT_PAGES = {
  overview: 'Overview',
  performance: 'Performance summary',
  timeline: 'Question timeline',
  review: 'Review answers',
};
const LEGACY_RESULT_HASH_PAGES = {
  '#result-overview': 'overview',
  '#result-performance': 'performance',
  '#result-timeline': 'timeline',
  '#result-review': 'review',
};

function getScoreTier(pct) {
  return SCORE_TIERS.find((t) => pct >= t.min) || SCORE_TIERS[SCORE_TIERS.length - 1];
}

/* â”€â”€ Animated SVG Score Ring â”€â”€ */
function ScoreRing({ percentage, size = 160, strokeWidth = 10 }) {
  const ringRef = useRef(null);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percentage / 100) * circumference;
  const tier = getScoreTier(percentage);

  useEffect(() => {
    if (ringRef.current) {
      ringRef.current.style.strokeDashoffset = circumference;
      requestAnimationFrame(() => {
        ringRef.current.style.transition = 'stroke-dashoffset 0.3s cubic-bezier(0.23, 1, 0.32, 1)';
        ringRef.current.style.strokeDashoffset = offset;
      });
    }
  }, [circumference, offset]);

  return (
    <div className="score-ring-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none"
          stroke="var(--color-border-light)" strokeWidth={strokeWidth} />
        <circle ref={ringRef} cx={size / 2} cy={size / 2} r={radius} fill="none"
          stroke={tier.color} strokeWidth={strokeWidth} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference}
          transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="score-ring-inner">
        <span className="score-ring-pct">{percentage}%</span>
        <Trophy size={24} aria-hidden="true" className="score-ring-emoji" />
      </div>
    </div>
  );
}

export default function Result({ page = 'overview' }) {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { query: searchQuery } = usePageSearch();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const resultData = result?.id === attemptId ? result.data : null;
  const [error, setError] = useState('');
  const [expandedQ, setExpandedQ] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const reviewRefs = useRef({});
  const headingRef = useRef(null);
  const requestedQuestion = Number.parseInt(searchParams.get('question') || '', 10) - 1;

  useEffect(() => {
    if (!location.hash || !LEGACY_RESULT_HASH_PAGES[location.hash]) return;
    const legacyPage = LEGACY_RESULT_HASH_PAGES[location.hash];
    const target = legacyPage === 'overview'
      ? `/result/${attemptId}`
      : `/result/${attemptId}/${legacyPage}`;
    navigate(target, { replace: true });
  }, [attemptId, location.hash, navigate]);

  useEffect(() => {
    if (!loading) headingRef.current?.focus();
  }, [loading, attemptId, page]);

  useEffect(() => {
    let cancelled = false;
    setError('');
    const fetchResult = async () => {
      try {
        const sessionId = getGuestSessionId();
        const response = await api.get(`/quiz/attempts/${attemptId}/result`, {
          headers: { 'x-quiz-session-id': sessionId },
        });
        if (!cancelled) setResult({ id: attemptId, data: response.data.data });
      } catch (err) {
        if (!cancelled) {
          console.error('[Result Load Error]:', err?.response?.data || err.message);
          setError(err?.response?.data?.message || 'Failed to load results');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchResult();
    return () => { cancelled = true; };
  }, [attemptId, refreshVersion]);

  const refreshDeadline = resultData?.contest?.deadlineAt || resultData?.attempt?.quizId?.deadlineAt;
  useEffect(() => {
    if (!resultData?.isChallenge || resultData.deadlinePassed || !refreshDeadline) return;
    const remaining = Date.parse(refreshDeadline) - Date.now();
    if (!Number.isFinite(remaining)) return;
    const wait = Math.min(2147483647, Math.max(3000, remaining + 1000));
    const timer = setTimeout(() => setRefreshVersion(version => version + 1), wait);
    return () => clearTimeout(timer);
  }, [resultData, refreshDeadline]);

  const allReviewItems = useMemo(() => {
    if (!resultData) return [];
    const questionMap = new Map((resultData.questions || []).map((q) => [String(q._id), q]));
    return (resultData.attempt.answers || [])
      .flatMap((answer, index) => {
        const question = questionMap.get(String(answer.questionId));
        if (!question) return [];
        return [{ answer, question, index }];
      });
  }, [resultData]);

  const reviewItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return allReviewItems;
    return allReviewItems.filter(({ question, index }) => {
      const fields = [`Question ${index + 1}`, question.questionText, ...mediaSearchText(question),
        ...(question.options || []).flatMap(option => [option.text, ...mediaSearchText(option)])];
      return fields.some(value => typeof value === 'string' && value.toLowerCase().includes(query));
    });
  }, [allReviewItems, searchQuery]);

  const expandedQuestionIndex = page === 'review' && Number.isInteger(requestedQuestion) &&
    allReviewItems.some(({ index }) => index === requestedQuestion)
    ? requestedQuestion
    : null;

  useEffect(() => {
    setExpandedQ(expandedQuestionIndex);
  }, [attemptId, expandedQuestionIndex]);

  useEffect(() => {
    if (page !== 'review' || expandedQ === null) return undefined;
    const frame = requestAnimationFrame(() => {
      reviewRefs.current[expandedQ]?.scrollIntoView({ behavior: 'auto', block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [page, expandedQ]);

  if (loading || (!resultData && !error)) {
    return <div style={{ display: 'flex', justifyContent: 'center', padding: '72px 0' }}><Spinner size={40} /></div>;
  }
  if (error) {
    return <div style={{ color: 'var(--color-danger)', textAlign: 'center', padding: '48px 16px' }}>{error}</div>;
  }
  if (!resultData) return null;

  const { attempt } = resultData;
  const analytics = attempt.analytics || {};
  const totalTimeMs = Number(attempt.totalTimeMs || 0) || Number(attempt.totalTime || 0) * 1000;
  const tier = getScoreTier(attempt.percentage ?? 0);

  const isChallenge = Boolean(
    resultData?.isChallenge ||
    attempt?.isChallenge ||
    attempt?.quizId?.isChallenge
  );
  const challengeId = attempt?.quizId?._id || attempt?.quizId;
  const deadlinePassed = resultData?.deadlinePassed ?? (
    attempt?.quizId?.deadlineAt ? new Date() >= new Date(attempt.quizId.deadlineAt) : true
  );
  const isQuarantined = isChallenge && (!deadlinePassed || attempt.percentage === null || attempt.score === null);

  const correctCount = attempt.correctCount ?? analytics.correctCount ?? 0;
  const wrongCount = attempt.wrongCount ?? analytics.wrongCount ?? 0;
  const answers = attempt.answers || [];
  const totalQuestions = attempt.totalQuestions ?? answers.length;
  const answeredCount = answers.filter(hasAnswer).length;
  const skippedCount = Math.max(totalQuestions - answeredCount, 0);
  const contest = resultData.contest;
  const deadline = contest?.deadlineAt || attempt.quizId?.deadlineAt;
  const submittedAt = attempt.completedAt;
  const formatDate = (value) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const avgTimeMs = analytics.averageTimePerQuestionMs || (attempt.totalQuestions > 0 ? totalTimeMs / attempt.totalQuestions : 0);

  const retakePath = `/quiz/${attempt.quizId?._id}`;

  const isReviewAllowed = !isQuarantined && (resultData.allowReview ?? (attempt.quizId?.settings?.allowReview !== false));
  const isExplanationAllowed = !isQuarantined && (resultData.showExplanation ?? (attempt.quizId?.settings?.showExplanation !== false));

  return (
    <div className="r-shell">
      <WorkspaceSidebarSection title="Result navigation" order={10}><IconNavigation label="Result navigation" selectedId={page} items={[
        { id: 'overview', to: `/result/${attemptId}`, label: 'Overview', icon: <LayoutDashboard /> },
        { id: 'performance', to: `/result/${attemptId}/performance`, label: 'Performance summary', icon: <Percent /> },
        ...(isReviewAllowed && allReviewItems.length ? [
          { id: 'timeline', to: `/result/${attemptId}/timeline`, label: 'Question timeline', icon: <Timer /> },
          { id: 'review', to: `/result/${attemptId}/review`, label: 'Review answers', icon: <CheckCircle /> },
        ] : []),
      ]} /></WorkspaceSidebarSection>
      <WorkspaceSidebarSection title="This attempt" order={20}><dl className="result-sidebar-summary">
        <div><dt>Score</dt><dd>{isQuarantined ? 'Sealed' : `${attempt.score ?? correctCount}/${attempt.totalMarks ?? totalQuestions}`}</dd></div>
        <div><dt>Accuracy</dt><dd>{isQuarantined ? 'Sealed' : `${attempt.percentage ?? 0}%`}</dd></div>
        <div><dt>Time</dt><dd>{formatDurationMs(totalTimeMs)}</dd></div>
      </dl></WorkspaceSidebarSection>
      <h2 ref={headingRef} tabIndex={-1} className="r-page-title">{RESULT_PAGES[page] || RESULT_PAGES.overview}</h2>
        {/* Sealed Submission Quarantine Banner */}
        {page === 'overview' && isQuarantined && (
          <div
            className="r-quarantine-banner"
            style={{
              background: 'rgba(255, 69, 0, 0.08)',
              border: '1px solid rgba(255, 69, 0, 0.3)',
              borderRadius: 12,
              padding: '16px 20px',
              marginBottom: 20,
              display: 'flex',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: 'rgba(255, 69, 0, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                color: '#FF4500',
              }}
            >
              <Shield size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>
                {attempt.isPractice ? 'Practice submission saved' : 'Contest Submission Sealed'}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#FBBF24', lineHeight: 1.4 }}>
                {attempt.isPractice ? 'Your host practice was recorded. Your results are available after the contest deadline.'
                  : 'Your answers have been submitted. Scores and correct answers are sealed until the contest deadline.'}
              </p>
            </div>
          </div>
        )}

        {/* ── Hero Section ── */}
        {page === 'overview' && <div className="r-hero">
          <div className="r-hero-content">
            {isQuarantined ? (
              <div
                className="score-ring-wrap"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 160,
                  height: 160,
                  borderRadius: '50%',
                  background: 'rgba(255, 69, 0, 0.08)',
                  border: '2px dashed rgba(255, 69, 0, 0.4)',
                }}
              >
                <Lock size={36} color="#FF4500" />
                <span style={{ fontSize: 13, fontWeight: 700, color: '#FF4500', marginTop: 8 }}>
                  SEALED
                </span>
              </div>
            ) : (
              <ScoreRing percentage={attempt.percentage ?? 0} />
            )}
            <div className="r-hero-text">
              <h3 className="r-hero-label">{isQuarantined ? 'Submission Sealed' : tier.label}</h3>
              <p className="r-hero-title">{attempt.quizId?.title || (isChallenge ? 'Competitive Contest' : 'Quiz')}</p>
              {!isQuarantined ? (
                <div className="r-hero-summary">
                  <span className="r-tag r-tag--success">✓ {correctCount} Correct</span>
                  <span className="r-tag r-tag--danger">✗ {wrongCount} Wrong</span>
                  {skippedCount > 0 && <span className="r-tag r-tag--muted">⭘ {skippedCount} Skipped</span>}
                </div>
              ) : (
                <div className="r-hero-summary">
                  <span className="r-tag r-tag--muted">{answeredCount} of {totalQuestions} answered</span>
                  <span className="r-tag r-tag--muted">{skippedCount} skipped</span>
                </div>
              )}
              <div className="r-hero-badges">
                {isChallenge && <Badge variant="warning">Competitive Contest</Badge>}
                {attempt.instantFeedback && <Badge>Instant Feedback</Badge>}
              </div>
            </div>
          </div>
        </div>}

        {/* ── Stats Strip ── */}
        {page === 'performance' && <div className="r-stats-strip">
          <div className="r-stat">
            <span className="r-stat-icon">{isQuarantined ? <Lock size={18} /> : <CheckCircle size={18} />}</span>
            <div><strong>{isQuarantined ? 'Sealed' : `${correctCount}/${attempt.totalQuestions}`}</strong><span>Score</span></div>
          </div>
          <div className="r-stat">
            <span className="r-stat-icon">{isQuarantined ? <Shield size={18} /> : <Percent size={18} />}</span>
            <div><strong>{isQuarantined ? 'Quarantined' : `${attempt.percentage}%`}</strong><span>Accuracy</span></div>
          </div>
          <div className="r-stat">
            <span className="r-stat-icon"><Timer size={18} /></span>
            <div><strong>{formatDurationMs(totalTimeMs)}</strong><span>Total Time</span></div>
          </div>
          <div className="r-stat">
            <span className="r-stat-icon"><Zap size={18} /></span>
            <div><strong>{formatDurationMs(avgTimeMs)}</strong><span>Avg / Question</span></div>
          </div>
        </div>}

        {page === 'performance' && isChallenge && (
          <section className="r-contest-summary" aria-labelledby="contest-submission-heading">
            <h2 id="contest-submission-heading">Submission details</h2>
            <dl>
              {submittedAt && <div><dt>Submitted</dt><dd><time dateTime={submittedAt}>{formatDate(submittedAt)}</time></dd></div>}
              {deadline && <div><dt>{isQuarantined ? 'Scheduled reveal' : 'Contest closed'}</dt><dd><time dateTime={deadline}>{formatDate(deadline)}</time></dd></div>}
              {typeof contest?.submissionCount === 'number' && <div><dt>Ranked submissions</dt><dd>{contest.submissionCount}</dd></div>}
              <div><dt>Your answers</dt><dd>{answeredCount} of {totalQuestions}</dd></div>
            </dl>
          </section>
        )}

        {page === 'timeline' && (
          isReviewAllowed
            ? allReviewItems.length > 0
              ? (
                <div className="r-section">
                  <h3 className="r-section-title">Question timeline</h3>
                  <div className="r-timeline">
                    {allReviewItems.map(({ answer, index: idx }) => {
                      const status = answer.isCorrect ? 'correct' : hasAnswer(answer) ? 'wrong' : 'skipped';
                      return (
                        <div key={answer.questionId || idx} className="r-pill-container">
                          <button
                            className={`r-pill r-pill--${status}`}
                            onClick={() => navigate(`/result/${attemptId}/review?question=${idx + 1}`)}
                            title={`Q${idx + 1}`}
                            aria-label={`Review question ${idx + 1}`}
                          >
                            {idx + 1}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
              : <p className="r-review-empty">No question timeline is available for this attempt.</p>
            : (
              <div className="r-section r-review-restricted" role="status">
                <EyeOff size={36} aria-hidden="true" />
                <h3 className="r-section-title">{isQuarantined ? 'Question review is sealed' : 'Question review is restricted'}</h3>
                <p>{isQuarantined ? 'Review opens after the contest deadline and scoring are complete.' : 'The creator restricted detailed review for this quiz.'}</p>
              </div>
            )
        )}

        {page === 'review' && (isReviewAllowed && reviewItems.length > 0 ? (
          <div className="r-section">
            <h3 className="r-section-title">Review answers</h3>
            <div className="r-review-list">
              {reviewItems.map(({ answer, question, index: idx }) => {
                const isOpen = expandedQ === idx;
                const status = answer.isCorrect ? 'correct' : hasAnswer(answer) ? 'wrong' : 'skipped';
                return (
                  <div key={`${question._id}-${idx}`} ref={(el) => (reviewRefs.current[idx] = el)}
                    className={`r-review ${isOpen ? 'r-review--open' : ''}`}>
                    <button aria-expanded={isOpen} aria-label={["Question " + (idx + 1), status === "wrong" ? "incorrect" : status, question.questionText].filter(Boolean).join(". ")} aria-controls={`review-${question._id}`} className="r-review-header" onClick={() => setExpandedQ(isOpen ? null : idx)}>
                      <div aria-hidden="true" className={`r-review-indicator r-review-indicator--${status}`}>
                        {status === 'correct' ? '✓' : status === 'wrong' ? '×' : '–'}
                      </div>
                      <div className="r-review-info">
                        <span className="r-review-qnum">Question {idx + 1}</span>
                        <span className="r-review-qtext">{question.questionText}</span>
                      </div>
                      <ChevronDown
                        size={18}
                        className={`r-review-chevron ${isOpen ? 'r-review-chevron--open' : ''}`}
                      />
                    </button>

                    {isOpen && (
                      <div className="r-review-body" id={`review-${question._id}`}>
                        <AccessibleMedia clips={question.accessibilityMedia || []} text={question.questionText} attemptId={attemptId} />
                        <div className="r-review-meta">
                          <Badge variant={answer.isCorrect ? 'success' : hasAnswer(answer) ? 'danger' : 'warning'}>
                            {answer.isCorrect ? 'Correct' : hasAnswer(answer) ? 'Incorrect' : 'Skipped'}
                          </Badge>
                          <span className="r-review-time">{formatDurationMs(getAnswerTimeMs(answer))}</span>
                        </div>
                        {question.questionType === 'short_answer' && <div className="r-review-options">
                          <p><strong>Your answer</strong> {answer.selectedAnswer || 'Skipped'}</p>
                          <p><strong>Expected answer</strong> {question.correctAnswer}</p>
                        </div>}
                        <div className="r-review-options">
                          {question.options?.map((option) => {
                            const isCorrectOpt = Array.isArray(question.correctAnswer)
                              ? question.correctAnswer.includes(option.label) : option.label === question.correctAnswer;
                            const isSelected = question.questionType === 'checkboxes'
                              ? (Array.isArray(answer.selectedAnswer) ? answer.selectedAnswer : (answer.selectedAnswer || '').split(',')).includes(option.label) : option.label === answer.selectedAnswer;
                            return (
                              <div key={option.optionId || option._id || option.label}
                                className={`r-opt ${isCorrectOpt ? 'r-opt--correct' : ''} ${isSelected && !answer.isCorrect ? 'r-opt--wrong' : ''}`}>
                                <span className="r-opt-label">{option.label}</span>
                                <span className="r-opt-text">{option.text}</span>
                                <AccessibleMedia clips={option.accessibilityMedia || []} text={option.text} attemptId={attemptId} />
                                {isCorrectOpt && <span className="r-opt-badge">Correct</span>}
                                {isSelected && !answer.isCorrect && <span className="r-opt-badge r-opt-badge--wrong">Your Answer</span>}
                              </div>
                            );
                          })}
                        </div>
                        {isExplanationAllowed && question.explanation ? (
                          <div className="r-explanation">
                            <strong>Explanation</strong>
                            <p>{question.explanation}</p>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : !isReviewAllowed ? (
          <div className="r-section r-review-restricted" role="status">
            <EyeOff size={36} aria-hidden="true" />
            <h3 className="r-section-title">{isQuarantined ? 'Question review is sealed' : 'Question review is restricted'}</h3>
            <p>
              {isQuarantined ? 'Review opens after the contest deadline and scoring are complete.' : 'The creator restricted detailed review for this quiz.'}
            </p>
          </div>
        ) : searchQuery.trim() ? (
          <p className="r-review-empty" role="status">No reviewed questions match your search.</p>
        ) : (
          <p className="r-review-empty">No answers are available to review for this attempt.</p>
        ))}

        {/* ── Actions ── */}
        {page === 'overview' && <div className="r-actions">
          {isChallenge ? (
            <Button variant="primary" onClick={() => navigate(`/challenges/${challengeId}/leaderboard`)}>
                <Trophy size={16} />
                View Contest Standings
              </Button>
          ) : (
            <Button variant="secondary" onClick={() => navigate(retakePath)}>
                <RotateCcw size={16} />
                Retake Quiz
              </Button>
          )}
          <Button variant="secondary" onClick={() => navigate('/dashboard')}>
              <LayoutDashboard size={16} />
              Dashboard
            </Button>
        </div>}
      </div>
  );
}
