import { useEffect, useRef, useState } from 'react';
import type { BankQuestionRecord } from '../../../../../contracts/v1/question-bank.js';
import { BankClientError, type BankQuiz, type QuestionBankClient } from '../../services/question-bank.client';
import SmallPopup from '../ui/SmallPopup';

export default function BankQuizPicker({ client, item, isCurrent, onClose, onComplete, controller }: {
  client: QuestionBankClient; item: BankQuestionRecord | null; isCurrent: () => boolean; onClose: () => void;
  onComplete: (message: string) => void; controller: () => AbortController;
}) {
  const [page, setPage] = useState(1), [pages, setPages] = useState(1), [quizzes, setQuizzes] = useState<BankQuiz[]>([]);
  const [selected, setSelected] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [reload, setReload] = useState(0), [uncertain, setUncertain] = useState(false);
  const [checked, setChecked] = useState(false);
  const working = useRef(false);
  useEffect(() => {
    const request = controller(); setLoading(true); setError(''); setQuizzes([]); setSelected('');
    client.quizzes(page, request.signal).then(result => {
      if (!request.signal.aborted && isCurrent()) { setQuizzes(result.quizzes); setPages(result.pagination.pages); }
    }).catch(cause => {
      if (!request.signal.aborted && isCurrent()) setError(cause instanceof BankClientError ? cause.message : 'Your quizzes could not load. Retry.');
    }).finally(() => { if (!request.signal.aborted && isCurrent()) setLoading(false); });
    return () => request.abort();
  }, [client, page, reload]);
  return <SmallPopup isOpen title={item ? 'Copy saved question into a quiz' : 'Save quiz questions to your bank'}
    description={item ? 'This makes an independent copy of the saved question. Quiz Core checks ownership, attempts, publication and challenge limits.' :
      'Choose an owned quiz. Existing equivalent questions are reused when you repeat an import.'}
    onClose={onClose} busy={busy} className="bank-picker" actions={<button type="button" disabled={busy} onClick={onClose}>Close</button>}>
    <form onSubmit={async event => {
      event.preventDefault(); if (working.current || !selected || !isCurrent() || uncertain && !checked) return;
      working.current = true;
      const request = controller(); setBusy(true); setError('');
      try {
        if (item) {
          await client.copy(item, selected, request.signal);
          if (!request.signal.aborted && isCurrent()) onComplete(`Question copied to ${quizzes.find(quiz => quiz._id === selected)?.title || 'your quiz'}.`);
        } else {
          const counts = await client.importQuiz(selected, request.signal);
          if (!request.signal.aborted && isCurrent()) onComplete(`${counts.addedCount} questions saved; ${counts.duplicateCount} already in your bank.`);
        }
      } catch (cause: unknown) {
        if (!request.signal.aborted && isCurrent()) {
          const unknownOutcome = !(cause instanceof BankClientError) || cause.status === 0 || cause.status >= 500;
          setUncertain(Boolean(item && unknownOutcome)); setChecked(false);
          setError((cause instanceof BankClientError ? cause.message : 'The operation could not be confirmed.') +
            (unknownOutcome ? item ? ' The copy may have completed. Check the target quiz in your library before copying again.' :
              ' Some questions may already be saved. A retry reuses equivalent bank questions.' : ''));
        }
      } finally { if (!request.signal.aborted && isCurrent()) setBusy(false); working.current = false; request.abort(); }
    }}>
      {error && <p role="alert">{error}</p>}
      {loading ? <p>Loading your quizzes…</p> : <>
        <label htmlFor="bank-quiz-selection">{item ? 'Target quiz' : 'Source quiz'}</label>
        <select id="bank-quiz-selection" name="quiz" required value={selected} disabled={busy} onChange={event => setSelected(event.currentTarget.value)}>
          <option value="">Choose a quiz</option>{quizzes.map(quiz => <option key={quiz._id} value={quiz._id}>{quiz.title}{quiz.isChallenge ? ' · Challenge' : ''}</option>)}
        </select>
        {!quizzes.length && <p>No quizzes on this page. Create a quiz first or check the previous page.</p>}
        <nav aria-label="Your quiz pages"><button type="button" disabled={busy || page <= 1} onClick={() => setPage(value => value - 1)}>Previous quiz page</button>
          <span>Page {page} of {pages}</span><button type="button" disabled={busy || page >= pages} onClick={() => setPage(value => value + 1)}>Next quiz page</button></nav>
        {uncertain && <label className="bank-check"><input type="checkbox" checked={checked} onChange={event => setChecked(event.currentTarget.checked)} />I checked the target quiz and still need another copy</label>}
        <button type="submit" className="bank-primary" disabled={busy || !quizzes.length || uncertain && !checked}>{busy ? 'Working…' : item ? 'Copy saved question' : 'Save quiz questions'}</button>
      </>}
      {error && !busy && <button type="button" onClick={() => setReload(value => value + 1)}>Reload your quizzes</button>}
    </form>
  </SmallPopup>;
}
