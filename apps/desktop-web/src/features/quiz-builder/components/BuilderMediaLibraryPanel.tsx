import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  Film,
  Image as ImageIcon,
  Layers,
} from 'lucide-react';
import MediaEditor from '../../../components/media/MediaEditor';
import type { ParticipantClip } from '../../../components/media/AccessibleMedia';
import type { BuilderMediaClip } from '../types';
import { firstMediaIssue } from '../../../utils/builderMediaState';

function toEditorClips(clips: BuilderMediaClip[]): ParticipantClip[] {
  return clips.map((clip) => {
    const rawKind = clip.kind ?? clip.type;
    const kind: 'audio' | 'video' | 'image' =
      rawKind === 'audio' ? 'audio' : rawKind === 'video' ? 'video' : 'image';
    return {
      ...clip,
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
    };
  });
}

function fromEditorClips(clips: ParticipantClip[]): BuilderMediaClip[] {
  return clips.map((clip) => ({
    ...clip,
  }));
}

export interface MediaSlotItem {
  key: string;
  questionId: string;
  questionIndex: number;
  optionId: string | null;
  targetRole: 'question' | 'option' | 'explanation';
  title: string;
  label: string;
  text: string;
  clips: BuilderMediaClip[];
}

export interface BuilderMediaLibraryPanelProps {
  items: MediaSlotItem[];
  activeKey: string | null;
  onSelectSlot: (key: string) => void;
  onUpdateSlotClips: (
    questionId: string,
    optionId: string | null,
    targetRole: 'question' | 'option' | 'explanation',
    clips: BuilderMediaClip[]
  ) => void;
  onJumpToQuestion: (questionId: string) => void;
  onBackToQuestions: () => void;
}

export const BuilderMediaLibraryPanel: React.FC<BuilderMediaLibraryPanelProps> = ({
  items,
  activeKey,
  onSelectSlot,
  onUpdateSlotClips,
  onJumpToQuestion,
  onBackToQuestions,
}) => {
  const [filterMode, setFilterMode] = useState<'attached' | 'all' | 'issues'>('attached');

  const filteredItems = useMemo(() => {
    if (filterMode === 'attached') {
      return items.filter((item) => item.clips.length > 0);
    }
    if (filterMode === 'issues') {
      return items.filter((item) => item.clips.length > 0 && Boolean(firstMediaIssue(item.clips, item.text)));
    }
    return items;
  }, [items, filterMode]);

  const activeItem =
    items.find((item) => item.key === activeKey) ?? filteredItems[0] ?? items[0] ?? null;

  const attachedCount = items.filter((item) => item.clips.length > 0).length;
  const issueCount = items.filter(
    (item) => item.clips.length > 0 && Boolean(firstMediaIssue(item.clips, item.text))
  ).length;

  return (
    <section className="uqb-media-library-view" aria-label="Quiz Media Library">
      <div className="uqb-view-top">
        <div>
          <h2>Media Library &amp; Accessibility Inspector</h2>
          <p>
            Manage images, audio, and video across questions, options, and explanations with captions, transcripts, and alt text.
          </p>
        </div>
        <button type="button" className="uqb-tool-btn" onClick={onBackToQuestions}>
          <Layers size={15} aria-hidden="true" />
          <span>Back to Editor</span>
        </button>
      </div>

      <div className="uqb-filter-strip" role="group" aria-label="Media slot filters">
        <button
          type="button"
          className={`uqb-chip-btn ${filterMode === 'attached' ? 'is-active' : ''}`}
          onClick={() => setFilterMode('attached')}
        >
          Attached ({attachedCount})
        </button>
        <button
          type="button"
          className={`uqb-chip-btn ${filterMode === 'issues' ? 'is-active' : ''}`}
          onClick={() => setFilterMode('issues')}
        >
          Needs Accessibility Review ({issueCount})
        </button>
        <button
          type="button"
          className={`uqb-chip-btn ${filterMode === 'all' ? 'is-active' : ''}`}
          onClick={() => setFilterMode('all')}
        >
          All Question Slots ({items.length})
        </button>
      </div>

      <div className="uqb-media-split">
        <div className="uqb-media-slot-list" role="list">
          {filteredItems.length === 0 ? (
            <div className="uqb-panel-empty">
              No media slots matched this filter. Switch to "All Question Slots" or add media inside any question card.
            </div>
          ) : (
            filteredItems.map((item) => {
              const issue = item.clips.length > 0 ? firstMediaIssue(item.clips, item.text) : '';
              const isSelected = activeItem?.key === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="listitem"
                  className={`uqb-media-slot-card ${isSelected ? 'is-active' : ''}`}
                  onClick={() => onSelectSlot(item.key)}
                >
                  <div className="uqb-media-slot-top">
                    <span className="uqb-tag-pill">
                      {item.targetRole === 'question'
                        ? 'Prompt'
                        : item.targetRole === 'explanation'
                          ? 'Explanation'
                          : 'Option'}
                    </span>
                    <strong>{item.label}</strong>
                    {item.clips.length > 0 && (
                      <span className={`uqb-slot-status ${issue ? 'is-error' : 'is-ready'}`}>
                        {issue ? (
                          <AlertCircle size={13} aria-label="Needs review" />
                        ) : (
                          <CheckCircle2 size={13} aria-label="Accessible" />
                        )}
                      </span>
                    )}
                  </div>
                  <p className="uqb-media-slot-text">
                    {item.text.trim() || `Attach ${item.title.toLowerCase()}...`}
                  </p>
                  <div className="uqb-media-slot-clips">
                    {item.clips.length === 0 ? (
                      <span>No attachments yet</span>
                    ) : (
                      item.clips.map((clip, idx) => {
                        const clipLabel =
                          typeof clip['label'] === 'string' && clip['label']
                            ? clip['label']
                            : typeof clip.kind === 'string' && clip.kind
                              ? clip.kind
                              : 'Clip';
                        return (
                          <span key={`${item.key}-${idx}`} className="uqb-tag-pill">
                            {clip.kind === 'video' ? (
                              <Film size={12} aria-hidden="true" />
                            ) : clip.kind === 'audio' ? (
                              <FileAudio size={12} aria-hidden="true" />
                            ) : (
                              <ImageIcon size={12} aria-hidden="true" />
                            )}
                            <span>{clipLabel}</span>
                          </span>
                        );
                      })
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="uqb-media-editor-pane">
          {activeItem ? (
            <div className="uqb-media-editor-wrap">
              <div className="uqb-media-editor-head">
                <div>
                  <h3>{activeItem.title}</h3>
                  <p>{activeItem.label}</p>
                </div>
                <button
                  type="button"
                  className="uqb-chip-btn"
                  onClick={() => onJumpToQuestion(activeItem.questionId)}
                >
                  Open Q{activeItem.questionIndex + 1}
                </button>
              </div>
              <MediaEditor
                active
                clips={toEditorClips(activeItem.clips)}
                contextLabel={activeItem.label}
                text={activeItem.text}
                onChange={(nextClips: ParticipantClip[]) =>
                  onUpdateSlotClips(
                    activeItem.questionId,
                    activeItem.optionId,
                    activeItem.targetRole,
                    fromEditorClips(nextClips)
                  )
                }
              />
            </div>
          ) : (
            <div className="uqb-panel-empty">Select a question, option, or explanation slot to attach media.</div>
          )}
        </div>
      </div>
    </section>
  );
};

export default BuilderMediaLibraryPanel;
