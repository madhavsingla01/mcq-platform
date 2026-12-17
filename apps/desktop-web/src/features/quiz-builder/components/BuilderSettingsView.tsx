import React, { useState } from 'react';
import {
  Check,
  Clock,
  Globe,
  Image as ImageIcon,
  Lock,
  Plus,
  Shield,
  Sliders,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import type { BuilderMode, BuilderTimerMode } from '../types';
import { useImeConfirmation } from '../../../hooks/useImeConfirmation';

export interface BuilderSettingsViewProps {
  mode: BuilderMode;
  isLocked: boolean;
  hasAttempts: boolean;
  title: string;
  description: string;
  category: string;
  difficulty: string;
  visibility: string;
  coverImage: string;
  customCoverUrl: string;
  coverUploading: boolean;
  tags: string[];
  timerMode: BuilderTimerMode;
  timeLimit: number;
  instantFeedback: boolean;
  allowReview: boolean;
  showExplanation: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  challengeDuration: number;
  challengeDeadline: string;
  challengeAccessType: string;
  challengeInviteAccessType: string;
  categories: string[];
  difficulties: string[];
  onChangeTitle: (value: string) => void;
  onChangeDescription: (value: string) => void;
  onChangeCategory: (value: string) => void;
  onChangeDifficulty: (value: string) => void;
  onChangeVisibility: (value: 'public' | 'private') => void;
  onOpenCoverUpload: () => void;
  onRemoveCover: () => void;
  onChangeCustomCoverUrl: (value: string) => void;
  onApplyCustomCoverUrl: () => void;
  onChangeTags: (tags: string[]) => void;
  onChangeTimerMode: (value: BuilderTimerMode) => void;
  onChangeTimeLimit: (value: number) => void;
  onChangeInstantFeedback: (value: boolean) => void;
  onChangeAllowReview: (value: boolean) => void;
  onChangeShowExplanation: (value: boolean) => void;
  onChangeShuffleQuestions: (value: boolean) => void;
  onChangeShuffleOptions: (value: boolean) => void;
  onChangeChallengeDuration: (value: number) => void;
  onChangeChallengeDeadline: (value: string) => void;
  onChangeChallengeAccessType: (value: string) => void;
  onChangeChallengeInviteAccessType: (value: string) => void;
  onBackToQuestions: () => void;
}

export const BuilderSettingsView: React.FC<BuilderSettingsViewProps> = ({
  mode,
  isLocked,
  hasAttempts,
  title,
  description,
  category,
  difficulty,
  visibility,
  coverImage,
  customCoverUrl,
  coverUploading,
  tags,
  timerMode,
  timeLimit,
  instantFeedback,
  allowReview,
  showExplanation,
  shuffleQuestions,
  shuffleOptions,
  challengeDuration,
  challengeDeadline,
  challengeAccessType,
  challengeInviteAccessType,
  categories,
  difficulties,
  onChangeTitle,
  onChangeDescription,
  onChangeCategory,
  onChangeDifficulty,
  onChangeVisibility,
  onOpenCoverUpload,
  onRemoveCover,
  onChangeCustomCoverUrl,
  onApplyCustomCoverUrl,
  onChangeTags,
  onChangeTimerMode,
  onChangeTimeLimit,
  onChangeInstantFeedback,
  onChangeAllowReview,
  onChangeShowExplanation,
  onChangeShuffleQuestions,
  onChangeShuffleOptions,
  onChangeChallengeDuration,
  onChangeChallengeDeadline,
  onChangeChallengeAccessType,
  onChangeChallengeInviteAccessType,
  onBackToQuestions,
}) => {
  const [tagDraft, setTagDraft] = useState('');
  const { onCompositionEnd, isImeConfirmation } = useImeConfirmation();
  const isChallenge = mode === 'challenge';

  const handleAddTag = () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    if (!tags.includes(clean)) {
      onChangeTags([...tags, clean]);
    }
    setTagDraft('');
  };

  return (
    <section className="uqb-config-view" aria-label="Quiz overview and configuration">
      <div className="uqb-view-top">
        <div>
          <h2>{isChallenge ? 'Challenge Information & Rules' : 'Quiz Information & Configuration'}</h2>
          <p>
            Configure metadata, cover image, timing rules, grading behavior, and privacy from one clean workspace view.
          </p>
        </div>
        <button type="button" className="uqb-tool-btn" onClick={onBackToQuestions}>
          <Check size={15} aria-hidden="true" />
          <span>Back to Questions</span>
        </button>
      </div>

      {hasAttempts && (
        <div className="uqb-panel-notice">
          Participant attempts already exist. Scoring and competitive timing rules remain locked to protect recorded results.
        </div>
      )}

      <div className="uqb-config-grid">
        <div className="uqb-config-card">
          <div className="uqb-config-card-title">
            <ImageIcon size={16} aria-hidden="true" />
            <h3>General &amp; Cover</h3>
          </div>

          <div className="uqb-field-stack">
            <label htmlFor="uqb-cfg-title">{isChallenge ? 'Challenge Title' : 'Quiz Title'}</label>
            <input
              id="uqb-cfg-title"
              type="text"
              className="uqb-input"
              maxLength={70}
              value={title}
              onChange={(e) => onChangeTitle(e.target.value.slice(0, 70))}
              placeholder="Give your quiz a descriptive title"
            />
          </div>

          <div className="uqb-field-stack">
            <label htmlFor="uqb-cfg-desc">Description &amp; Instructions</label>
            <textarea
              id="uqb-cfg-desc"
              rows={3}
              className="uqb-textarea"
              maxLength={1000}
              value={description}
              onChange={(e) => onChangeDescription(e.target.value)}
              placeholder="Explain the syllabus, rules, or guidelines for learners"
            />
          </div>

          <div className="uqb-two-col">
            <div className="uqb-field-stack">
              <label htmlFor="uqb-cfg-cat">Category</label>
              <select
                id="uqb-cfg-cat"
                className="uqb-select"
                value={category}
                onChange={(e) => onChangeCategory(e.target.value)}
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="uqb-field-stack">
              <label htmlFor="uqb-cfg-diff">Overall Difficulty</label>
              <select
                id="uqb-cfg-diff"
                className="uqb-select"
                value={difficulty}
                onChange={(e) => onChangeDifficulty(e.target.value)}
              >
                {difficulties.map((diff) => (
                  <option key={diff} value={diff}>
                    {diff}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!isChallenge && (
            <div className="uqb-field-stack">
              <label>Visibility</label>
              <div className="uqb-segmented">
                <button
                  type="button"
                  className={`uqb-seg-btn ${visibility === 'private' ? 'is-active' : ''}`}
                  onClick={() => onChangeVisibility('private')}
                >
                  <Lock size={14} aria-hidden="true" />
                  <span>Private Draft / Unlisted</span>
                </button>
                <button
                  type="button"
                  className={`uqb-seg-btn ${visibility === 'public' ? 'is-active' : ''}`}
                  onClick={() => onChangeVisibility('public')}
                >
                  <Globe size={14} aria-hidden="true" />
                  <span>Public Catalog</span>
                </button>
              </div>
            </div>
          )}

          <div className="uqb-field-stack">
            <label htmlFor="uqb-cfg-tag">Tags</label>
            <div className="uqb-inline-input-row">
              <input
                id="uqb-cfg-tag"
                type="text"
                className="uqb-input"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onCompositionEnd={onCompositionEnd}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || isImeConfirmation(e)) return;
                  e.preventDefault();
                  handleAddTag();
                }}
                placeholder="Add topic tag..."
              />
              <button type="button" className="uqb-tool-btn" onClick={handleAddTag}>
                <Plus size={14} aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
            {tags.length > 0 && (
              <div className="uqb-tag-list">
                {tags.map((tag) => (
                  <span key={tag} className="uqb-tag-chip">
                    <span>#{tag}</span>
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      onClick={() => onChangeTags(tags.filter((t) => t !== tag))}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="uqb-field-stack">
            <label>Cover Image</label>
            {coverImage ? (
              <div className="uqb-cover-preview">
                <img src={coverImage} alt="Quiz cover" />
                <div className="uqb-cover-actions">
                  <button type="button" className="uqb-tool-btn" onClick={onOpenCoverUpload}>
                    <Upload size={14} aria-hidden="true" />
                    <span>Replace Cover</span>
                  </button>
                  <button type="button" className="uqb-tool-btn is-danger" onClick={onRemoveCover}>
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="uqb-cover-empty-box">
                <button
                  type="button"
                  className="uqb-tool-btn"
                  onClick={onOpenCoverUpload}
                  disabled={coverUploading}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{coverUploading ? 'Uploading Cover...' : 'Upload Cover Image'}</span>
                </button>
                <div className="uqb-inline-input-row">
                  <input
                    type="url"
                    className="uqb-input"
                    value={customCoverUrl}
                    onChange={(e) => onChangeCustomCoverUrl(e.target.value)}
                    placeholder="Or paste HTTPS image URL..."
                    aria-label="Custom cover image URL"
                  />
                  <button type="button" className="uqb-tool-btn" onClick={onApplyCustomCoverUrl}>
                    Apply URL
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="uqb-config-card">
          <div className="uqb-config-card-title">
            {isChallenge ? <Trophy size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}
            <h3>{isChallenge ? 'Challenge Timing & Access' : 'Timing, Feedback & Behavior'}</h3>
          </div>

          {isChallenge ? (
            <>
              <div className="uqb-field-stack">
                <label htmlFor="uqb-ch-dur">Authoritative Duration (Minutes)</label>
                <input
                  id="uqb-ch-dur"
                  type="number"
                  min={1}
                  max={360}
                  className="uqb-input"
                  value={challengeDuration}
                  disabled={isLocked}
                  onChange={(e) => onChangeChallengeDuration(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>

              <div className="uqb-field-stack">
                <label htmlFor="uqb-ch-deadline">Submission Deadline</label>
                <input
                  id="uqb-ch-deadline"
                  type="datetime-local"
                  className="uqb-input"
                  value={challengeDeadline}
                  disabled={isLocked}
                  onChange={(e) => onChangeChallengeDeadline(e.target.value)}
                />
              </div>

              <div className="uqb-two-col">
                <div className="uqb-field-stack">
                  <label htmlFor="uqb-ch-access">Access Mode</label>
                  <select
                    id="uqb-ch-access"
                    className="uqb-select"
                    value={challengeAccessType}
                    disabled={isLocked}
                    onChange={(e) => onChangeChallengeAccessType(e.target.value)}
                  >
                    <option value="public">Open Public Challenge</option>
                    <option value="invite_only">Private Invite Only</option>
                  </select>
                </div>

                {challengeAccessType === 'invite_only' && (
                  <div className="uqb-field-stack">
                    <label htmlFor="uqb-ch-invite">Approval Flow</label>
                    <select
                      id="uqb-ch-invite"
                      className="uqb-select"
                      value={challengeInviteAccessType}
                      disabled={isLocked}
                      onChange={(e) => onChangeChallengeInviteAccessType(e.target.value)}
                    >
                      <option value="invitation">Direct Invite Code</option>
                      <option value="approval">Host Approval Required</option>
                    </select>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="uqb-two-col">
                <div className="uqb-field-stack">
                  <label htmlFor="uqb-qz-timer">Timer Mode</label>
                  <select
                    id="uqb-qz-timer"
                    className="uqb-select"
                    value={timerMode}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'none' || val === 'soft' || val === 'strict') {
                        onChangeTimerMode(val);
                      }
                    }}
                  >
                    <option value="none">Untimed (Self-paced)</option>
                    <option value="soft">Soft Countdown Indicator</option>
                    <option value="strict">Strict Auto-Submit Timer</option>
                  </select>
                </div>

                {timerMode !== 'none' && (
                  <div className="uqb-field-stack">
                    <label htmlFor="uqb-qz-limit">Time Limit (Minutes)</label>
                    <input
                      id="uqb-qz-limit"
                      type="number"
                      min={1}
                      max={300}
                      className="uqb-input"
                      value={timeLimit}
                      onChange={(e) => onChangeTimeLimit(Math.max(1, Number(e.target.value) || 15))}
                    />
                  </div>
                )}
              </div>

              <div className="uqb-toggle-list">
                <label className="uqb-toggle-row">
                  <input
                    type="checkbox"
                    checked={instantFeedback}
                    onChange={(e) => onChangeInstantFeedback(e.target.checked)}
                  />
                  <div>
                    <strong>Instant Answer Feedback</strong>
                    <span>Reveal correctness immediately as participants answer each question.</span>
                  </div>
                </label>

                <label className="uqb-toggle-row">
                  <input
                    type="checkbox"
                    checked={allowReview}
                    onChange={(e) => onChangeAllowReview(e.target.checked)}
                  />
                  <div>
                    <strong>Allow Post-Submission Review</strong>
                    <span>Let learners inspect their responses and solutions after finishing.</span>
                  </div>
                </label>
              </div>
            </>
          )}

          <div className="uqb-config-card-title uqb-mt-sm">
            <Sliders size={15} aria-hidden="true" />
            <h4>Ordering &amp; Explanations</h4>
          </div>

          <div className="uqb-toggle-list">
            <label className="uqb-toggle-row">
              <input
                type="checkbox"
                checked={showExplanation}
                onChange={(e) => onChangeShowExplanation(e.target.checked)}
              />
              <div>
                <strong>Show Explanations &amp; Explanation Media</strong>
                <span>Display written solutions and explanation attachments during feedback/review.</span>
              </div>
            </label>

            <label className="uqb-toggle-row">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => onChangeShuffleQuestions(e.target.checked)}
              />
              <div>
                <strong>Shuffle Question Order</strong>
                <span>Randomize question sequence per participant attempt.</span>
              </div>
            </label>

            <label className="uqb-toggle-row">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => onChangeShuffleOptions(e.target.checked)}
              />
              <div>
                <strong>Shuffle Answer Choices</strong>
                <span>Randomize option order cleanly while preserving grading keys.</span>
              </div>
            </label>
          </div>

          <div className="uqb-governance-note">
            <Shield size={14} aria-hidden="true" />
            <span>Draft changes save automatically to your private workspace until published.</span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default BuilderSettingsView;
