import { useId, useState, type FormEvent } from 'react';
import { BankQuestionFields } from '../../../../../contracts/v1/question-bank.js';
import { MediaService } from '../../services/media.service';
import MediaEditor from '../media/MediaEditor';
import type { ParticipantClip } from '../media/AccessibleMedia';
import ExpectedAnswerEditor from './ExpectedAnswerEditor';
import { bankTypes, difficulties } from './bankDraft';

function participantClip(value: unknown): value is ParticipantClip {
  if (!value || typeof value !== 'object' || !('kind' in value) || !['audio', 'video', 'image'].includes(String(value.kind))) return false;
  const strings = ['label', 'transcript', 'language', 'captionLanguage', 'purpose', 'signedLanguage'];
  const assets = ['assetId', 'captionAssetId', 'describedAssetId', 'describedCaptionAssetId'];
  return strings.every(key => !(key in value) || Reflect.get(value, key) === undefined || typeof Reflect.get(value, key) === 'string') &&
    assets.every(key => !(key in value) || Reflect.get(value, key) == null || typeof Reflect.get(value, key) === 'string');
}

function AttachmentEditor({ clips, onChange, label, text, service }: { clips: unknown[]; onChange: (value: unknown[]) => void;
  label: string; text: string; service: typeof MediaService }) {
  const [open, setOpen] = useState(false);
  const knownClips = clips.filter(participantClip), known = knownClips.length === clips.length;
  return <details className="bank-attachments" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}{clips.length ? ` · ${clips.length} attached` : ' · Optional'}</summary>
    {open && (known ? <MediaEditor clips={knownClips} onChange={(next: unknown) => { if (Array.isArray(next)) onChange(next); }}
      contextLabel={label} text={text} service={service} /> : <p>These saved attachments need review in the quiz builder before replacing them.</p>)}
  </details>;
}

export default function BankQuestionForm({ value, onChange, onSubmit, busy, service }: {
  value: BankQuestionFields; onChange: (value: BankQuestionFields) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean; service: typeof MediaService;
}) {
  const id = useId(), [tags, setTags] = useState(value.tags.join(', '));
  function patch(patch: Partial<BankQuestionFields>) { onChange({ ...value, ...patch }); }
  function optionsChanged(options: BankQuestionFields['options'], updateAnswer = false) {
    const selected = options.filter(option => option.isCorrect).map(option => option.label || '');
    const objective = ['multiple_choice', 'checkboxes', 'dropdown'].includes(value.questionType);
    patch({ options, ...(updateAnswer && objective ? { correctAnswer: value.questionType === 'checkboxes' ? selected : selected[0] ?? null } : {}) });
  }
  return <form action="/api/v1/quiz/bank" method="post" className="bank-editor" onSubmit={onSubmit}
    onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }}>
    <fieldset disabled={busy}><legend>Question details</legend>
      <label htmlFor={id + '-prompt'}>Question text <span>(required)</span></label>
      <textarea id={id + '-prompt'} name="questionText" required maxLength={20000} rows={4} value={value.questionText}
        onChange={event => patch({ questionText: event.currentTarget.value })} />
      <label htmlFor={id + '-type'}>Question type</label>
      <select id={id + '-type'} name="questionType" value={value.questionType} onChange={event => {
        const type = bankTypes.find(([type]) => type === event.currentTarget.value)?.[0]; if (type) patch({ questionType: type });
      }}>{bankTypes.map(([type, name]) => <option key={type} value={type}>{name}</option>)}</select>
      <p className="bank-help">Changing the type keeps your saved choices, expected answer and attachments. Quiz Core checks scored types and answers before publication.</p>
      <AttachmentEditor label="Question media" clips={value.accessibilityMedia} text={value.questionText} service={service}
        onChange={accessibilityMedia => patch({ accessibilityMedia })} />
      <fieldset className="bank-choices"><legend>Answer choices <span>(optional for bank drafts)</span></legend>
        {value.options.map((option, index) => <div key={option.optionId || index} className="bank-option">
          <label htmlFor={`${id}-label-${index}`}>Choice {index + 1} label</label>
          <input id={`${id}-label-${index}`} name={`label-${index}`} maxLength={40} required value={option.label || ''}
            onChange={event => optionsChanged(value.options.map((item, current) => current === index ? { ...item, label: event.currentTarget.value } : item), option.isCorrect)} />
          <label htmlFor={`${id}-text-${index}`}>Choice {index + 1} text</label>
          <textarea id={`${id}-text-${index}`} name={`option-${index}`} maxLength={20000} rows={2} value={option.text}
            onChange={event => optionsChanged(value.options.map((item, current) => current === index ? { ...item, text: event.currentTarget.value } : item))} />
          <label className="bank-check"><input type="checkbox" checked={option.isCorrect} onChange={event => {
            const checked = event.currentTarget.checked, single = ['multiple_choice', 'dropdown'].includes(value.questionType);
            optionsChanged(value.options.map((item, current) => ({ ...item, isCorrect: current === index ? checked : single && checked ? false : item.isCorrect })), true);
          }} />Correct choice {index + 1}</label>
          <AttachmentEditor label={`Choice ${index + 1} media`} clips={option.accessibilityMedia} text={option.text} service={service}
            onChange={accessibilityMedia => optionsChanged(value.options.map((item, current) => current === index ? { ...item, accessibilityMedia } : item))} />
          <button type="button" onClick={() => optionsChanged(value.options.filter((_, current) => current !== index), true)}>Remove choice {index + 1}</button>
        </div>)}
        <button type="button" disabled={value.options.length >= 100} onClick={() => optionsChanged([...value.options,
          { optionId: crypto.randomUUID(), label: value.options.length < 26 ? String.fromCharCode(65 + value.options.length) : String(value.options.length + 1),
            text: '', isCorrect: false, accessibilityMedia: [] }])}>Add choice</button>
      </fieldset>
      <details className="bank-answer-disclosure" open={!['multiple_choice', 'checkboxes', 'dropdown'].includes(value.questionType)}>
        <summary>Expected answer</summary>
        <ExpectedAnswerEditor value={value.correctAnswer} touched={() => onChange({ ...value })} onChange={correctAnswer => {
          const next = { ...value }; if (correctAnswer === undefined) delete next.correctAnswer; else next.correctAnswer = correctAnswer;
          onChange(next);
        }} />
      </details>
      <label htmlFor={id + '-explanation'}>Explanation <span>(optional)</span></label>
      <textarea id={id + '-explanation'} name="explanation" rows={3} maxLength={32000} value={value.explanation} onChange={event => patch({ explanation: event.currentTarget.value })} />
      <div className="bank-form-grid"><div><label htmlFor={id + '-category'}>Category</label>
        <input id={id + '-category'} name="category" maxLength={120} value={value.category} onChange={event => patch({ category: event.currentTarget.value })} /></div>
        <div><label htmlFor={id + '-difficulty'}>Difficulty</label>
          <select id={id + '-difficulty'} name="difficulty" value={value.difficulty} onChange={event => {
            const difficulty = difficulties.find(value => value === event.currentTarget.value); if (difficulty) patch({ difficulty });
          }}>{difficulties.map(value => <option key={value}>{value}</option>)}</select></div></div>
      <label htmlFor={id + '-tags'}>Tags <span>(optional, separated by commas)</span></label>
      <input id={id + '-tags'} name="tags" value={tags} maxLength={5050} onChange={event => {
        const text = event.currentTarget.value; setTags(text); patch({ tags: text.split(',').map(tag => tag.trim()).filter(Boolean) });
      }} />
      <button type="submit" className="bank-primary">{busy ? 'Saving question…' : 'Save question'}</button>
    </fieldset>
  </form>;
}
