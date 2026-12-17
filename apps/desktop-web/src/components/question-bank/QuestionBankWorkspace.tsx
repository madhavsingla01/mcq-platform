import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BankQuestionFields, type BankQuestionRecord } from '../../../../../contracts/v1/question-bank.js';
import { BankClientError, type BankPage, type QuestionBankClient } from '../../services/question-bank.client';
import { MediaService } from '../../services/media.service';
import SmallPopup from '../ui/SmallPopup';
import BankQuestionForm from './BankQuestionForm';
import BankQuizPicker from './BankQuizPicker';
import { bankFields, blankBankQuestion, difficulties, recoveredBankDraft, typeName } from './bankDraft';
import './QuestionBank.css';

interface Editor { item: BankQuestionRecord | null; fields: BankQuestionFields; dirty: boolean }
export default function QuestionBankWorkspace({ client, isCurrent, mediaService = MediaService, renderControls, search = '', heading = false }: {
  client: QuestionBankClient; isCurrent: () => boolean; mediaService?: typeof MediaService;
  renderControls?: (content: ReactNode) => ReactNode; search?: string; heading?: boolean;
}) {
  const [params, setParams] = useSearchParams(), navigate = useNavigate();
  const routing = useRef({ params, setParams }); routing.current = { params, setParams };
  const page = Math.min(100000, Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1));
  const edit = params.get('edit') || '', q = params.get('q') || '', category = params.get('category') || '', tag = params.get('tag') || '';
  const difficulty = difficulties.find(value => value === params.get('difficulty'));
  const [result, setResult] = useState<BankPage | null>(null), [listError, setListError] = useState(''), [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null), [detailLoading, setDetailLoading] = useState(false), [detailReload, setDetailReload] = useState(0);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<BankQuestionRecord | null>(null), [deleteError, setDeleteError] = useState('');
  const [picker, setPicker] = useState<{ item: BankQuestionRecord | null } | null>(null);
  const [discard, setDiscard] = useState<(() => void) | null>(null), [recovery, setRecovery] = useState(() => recoveredBankDraft(client.ownerId));
  const alive = useRef(true), writes = useRef(new Set<AbortController>()), pending = useRef(false), summary = useRef<HTMLDivElement>(null);
  const restored = useRef<Editor | null>(null), currentSession = useRef(isCurrent); currentSession.current = isCurrent;
  const previousSearch = useRef(search);
  const current = () => alive.current && currentSession.current();
  const controller = () => { const value = new AbortController(); writes.current.add(value);
    value.signal.addEventListener('abort', () => writes.current.delete(value), { once: true }); return value; };
  const storageKey = `quizfocus:bank-draft:${client.ownerId}`;
  const clearDraft = () => { try { sessionStorage.removeItem(storageKey); } catch { /* Optional recovery storage. */ } setRecovery(null); };
  const setRoute = (nextEdit: string) => { const next = new URLSearchParams(params); if (nextEdit) next.set('edit', nextEdit); else next.delete('edit'); setParams(next); };
  const guard = (action: () => void) => { if (pending.current) return; if (editor?.dirty) setDiscard(() => action); else action(); };
  useEffect(() => { alive.current = true; return () => { alive.current = false; writes.current.forEach(value => value.abort()); }; }, []);
  useEffect(() => {
    if (previousSearch.current === search) return; previousSearch.current = search;
    const timer = setTimeout(() => { const next = new URLSearchParams(routing.current.params); if (search) next.set('q', search.slice(0, 200)); else next.delete('q'); next.delete('page'); routing.current.setParams(next, { replace: true }); }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const request = new AbortController(); setResult(null); setListError('');
    client.list({ page, limit: 20, search: q, category, tag, ...(difficulty ? { difficulty } : {}) }, request.signal).then(value => {
      if (!request.signal.aborted && current()) {
        if (page > value.totalPages) { const next = new URLSearchParams(params); next.set('page', String(value.totalPages)); setParams(next, { replace: true }); }
        else setResult(value);
      }
    }).catch(cause => { if (!request.signal.aborted && current()) setListError(cause instanceof BankClientError ? cause.message : 'Questions could not load. Check the filters and retry.'); });
    return () => request.abort();
  }, [client, page, q, category, difficulty, tag, reload]);
  useEffect(() => {
    const request = new AbortController(); setError(''); setEditor(null); setDetailLoading(false);
    if (restored.current) { setEditor(restored.current); restored.current = null; return () => request.abort(); }
    if (!edit) return () => request.abort();
    if (edit === 'new') { setEditor({ item: null, fields: blankBankQuestion(), dirty: false }); return () => request.abort(); }
    setDetailLoading(true);
    client.get(edit, request.signal).then(item => { if (!request.signal.aborted && current()) setEditor({ item, fields: bankFields(item), dirty: false }); })
      .catch(cause => { if (!request.signal.aborted && current()) setError(cause instanceof BankClientError ? cause.message : 'This saved question could not load.'); })
      .finally(() => { if (!request.signal.aborted && current()) setDetailLoading(false); });
    return () => request.abort();
  }, [client, edit, detailReload]);
  useEffect(() => {
    if (!editor?.dirty) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ fields: editor.fields, ...(editor.item ? { item: editor.item } : {}) })); }
    catch { /* Failed local backup never masquerades as a successful server save. */ }
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const click = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof window.Element)) return;
      const link = event.target.closest('a[href]'); if (!(link instanceof window.HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href); if (url.origin !== window.location.origin || url.pathname + url.search === window.location.pathname + window.location.search) return;
      event.preventDefault(); event.stopPropagation(); setDiscard(() => () => navigate(url.pathname + url.search + url.hash));
    };
    window.addEventListener('beforeunload', unload); document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, [editor, storageKey, navigate]);
  useEffect(() => { if (error) summary.current?.focus(); }, [error]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editor || pending.current || !current()) return;
    const fields = BankQuestionFields.safeParse(editor.fields);
    if (!fields.success) { setError(fields.error.issues.map(issue => issue.message).join(' ')); return; }
    pending.current = true; setBusy(true); setError(''); const request = controller();
    try {
      const result = editor.item ? { item: await client.update(editor.item, fields.data, request.signal), duplicate: false } : await client.create(fields.data, request.signal);
      if (request.signal.aborted || !current()) return;
      clearDraft(); setEditor({ item: result.item, fields: bankFields(result.item), dirty: false });
      setNotice(result.duplicate ? 'An equivalent question was already saved. Its existing record is shown; no second record was created.' : 'Question saved to your private bank.');
      setReload(value => value + 1); setRoute(result.item._id);
    } catch (cause: unknown) { if (!request.signal.aborted && current()) setError(cause instanceof BankClientError ? cause.message : 'The save could not be confirmed. Your draft is kept.'); }
    finally { if (current()) { pending.current = false; setBusy(false); } request.abort(); }
  }
  const controls = <div className="bank-controls">
    <button type="button" className="bank-primary" disabled={busy} onClick={() => guard(() => {
      setRoute('new'); if (edit === 'new') setDetailReload(value => value + 1);
    })}>New bank question</button>
    <button type="button" disabled={busy} onClick={() => setPicker({ item: null })}>Save from a quiz</button>
    {edit && <button type="button" disabled={busy} onClick={() => guard(() => setRoute(''))}>Back to bank</button>}
    <form role="search" aria-label="Question bank filters" action="/question-bank" onSubmit={event => {
      event.preventDefault(); const data = new FormData(event.currentTarget), next = new URLSearchParams(params); next.delete('page');
      for (const field of ['q', 'category', 'tag', 'difficulty']) { const value = data.get(field); if (typeof value === 'string' && value.trim()) next.set(field, value.trim()); else next.delete(field); }
      setParams(next);
    }} key={`${q}:${category}:${tag}:${difficulty}`}>
      <label htmlFor="bank-search">Search saved questions</label><input id="bank-search" name="q" type="search" defaultValue={q} maxLength={200} />
      <label htmlFor="bank-category">Category filter</label><input id="bank-category" name="category" defaultValue={category} maxLength={120} />
      <label htmlFor="bank-tag">Tag filter</label><input id="bank-tag" name="tag" defaultValue={tag} maxLength={100} />
      <label htmlFor="bank-difficulty">Difficulty filter</label><select id="bank-difficulty" name="difficulty" defaultValue={difficulty || ''}>
        <option value="">Any difficulty</option>{difficulties.map(value => <option key={value}>{value}</option>)}
      </select><button type="submit">Apply bank filters</button>
    </form>
    <button type="button" onClick={() => { const next = new URLSearchParams(); if (edit) next.set('edit', edit); setParams(next); }}>Clear bank filters</button>
    <Link to="/dashboard">My quiz library</Link>
  </div>;
  const Heading = heading ? 'h1' : 'h2';
  return <section className="question-bank-workspace">
    {renderControls ? renderControls(controls) : <aside className="bank-inline-controls">{controls}</aside>}
    <div className="bank-content"><header><Heading>Question bank</Heading><p>Private reusable questions. Copies in quizzes remain independent.</p></header>
      {notice && <p role="status" className="bank-notice">{notice}</p>}
      {recovery && <div className="bank-recovery"><p>An unsaved bank question is available from this tab.</p>
        <button type="button" onClick={() => guard(() => {
          const next: Editor = { item: recovery.item || null, fields: recovery.fields, dirty: true }, route = recovery.item?._id || 'new';
          if (route === edit) setEditor(next); else { restored.current = next; setRoute(route); } setRecovery(null);
        })}>Restore unsaved question</button><button type="button" onClick={clearDraft}>Discard local draft</button></div>}
      {error && <div role="alert" tabIndex={-1} ref={summary} className="bank-error"><p>{error}</p>
        {edit !== 'new' && <button type="button" disabled={busy} onClick={() => guard(() => setDetailReload(value => value + 1))}>Reload saved question</button>}
      </div>}
      {detailLoading ? <p>Loading saved question…</p> : edit ? editor && <>
        <h3>{editor.item ? 'Edit saved question' : 'New question'}</h3><p>{editor.dirty ? 'Unsaved changes' : 'Saved bank content is private to your account.'}</p>
        <BankQuestionForm key={`${editor.item?._id || 'new'}:${editor.item?.version || 0}`} value={editor.fields} busy={busy} service={mediaService} onSubmit={save}
          onChange={fields => { setEditor({ ...editor, fields, dirty: true }); setError(''); }} />
        {editor.item && <div className="bank-record-actions"><button type="button" disabled={busy || editor.dirty} onClick={() => setPicker({ item: editor.item })}>Copy saved question</button>
          <button type="button" disabled={busy || editor.dirty} onClick={() => { setDeleteError(''); setDeleting(editor.item); }}>Delete bank question</button></div>}
      </> : <>
        {listError ? <div role="alert" className="bank-error"><p>{listError}</p><button type="button" onClick={() => setReload(value => value + 1)}>Retry bank list</button></div> : !result ? <p>Loading your question bank…</p> : <>
          <p>{result.total} saved {result.total === 1 ? 'question' : 'questions'}</p>
          {!result.items.length ? <div className="bank-empty"><h3>{q || category || tag || difficulty ? 'No matching questions' : 'Your question bank is empty'}</h3><p>Create a question or save questions from one of your quizzes.</p></div> :
            <ul className="bank-cards">{result.items.map(item => <li key={item._id}><article>
              <span className="bank-type">{typeName(item.questionType)}</span><h3>{item.questionText}</h3><p>{item.category} · {item.difficulty}</p>
              {item.accessibilityMedia.length > 0 && <p>{item.accessibilityMedia.length} question media attachments</p>}
              <div className="bank-record-actions"><button type="button" aria-label={`Edit ${item.questionText.slice(0, 100)}`} onClick={() => setRoute(item._id)}>Edit question</button>
                <button type="button" aria-label={`Copy ${item.questionText.slice(0, 100)}`} onClick={() => setPicker({ item })}>Copy to quiz</button>
                <button type="button" aria-label={`Delete ${item.questionText.slice(0, 100)}`} onClick={() => { setDeleteError(''); setDeleting(item); }}>Delete</button></div>
            </article></li>)}</ul>}
          <nav aria-label="Bank pages" className="bank-pagination"><button type="button" disabled={page <= 1} onClick={() => { const next = new URLSearchParams(params); next.set('page', String(page - 1)); setParams(next); }}>Previous bank page</button>
            <span>Page {page} of {result.totalPages}</span><button type="button" disabled={page >= result.totalPages} onClick={() => { const next = new URLSearchParams(params); next.set('page', String(page + 1)); setParams(next); }}>Next bank page</button></nav>
        </>}
      </>}
    </div>
    {picker && <BankQuizPicker client={client} item={picker.item} isCurrent={current} controller={controller} onClose={() => setPicker(null)}
      onComplete={message => { setNotice(message); setPicker(null); setReload(value => value + 1); }} />}
    {deleting && <SmallPopup isOpen destructive title="Delete bank question?" description={deleting.questionText.slice(0, 200)}
      busy={busy} onClose={() => { setDeleting(null); setDeleteError(''); }} actions={<>
      <button type="button" autoFocus disabled={busy} onClick={() => setDeleting(null)}>Cancel deletion</button>
      <button type="button" className="bank-danger" disabled={busy} onClick={async () => {
        if (pending.current || !current()) return; const request = controller(); pending.current = true; setBusy(true); setDeleteError('');
        try { await client.remove(deleting, request.signal); if (!request.signal.aborted && current()) {
          setDeleting(null);
          if (recoveredBankDraft(client.ownerId)?.item?._id === deleting._id) clearDraft();
          setNotice('Question removed from your bank. Quiz copies are unchanged.'); setRoute(''); setReload(value => value + 1);
        } }
        catch (cause: unknown) { if (!request.signal.aborted && current()) setDeleteError(cause instanceof BankClientError ? cause.message : 'Deletion could not be confirmed. Reload before trying again.'); }
        finally { if (current()) { pending.current = false; setBusy(false); } request.abort(); }
      }}>{busy ? 'Deleting…' : 'Delete bank question'}</button></>}>
      <p>Only this reusable bank record is removed. Questions already copied into quizzes stay unchanged.</p>
      {deleteError && <div role="alert"><p>{deleteError}</p><button type="button" disabled={busy} onClick={() => { setDeleting(null); setRoute(deleting._id); setDetailReload(value => value + 1); }}>Review current question</button></div>}
    </SmallPopup>}
    <SmallPopup isOpen={Boolean(discard)} title="Discard unsaved bank changes?" description="Your edits have not been saved to the server." onClose={() => setDiscard(null)}
      actions={<><button type="button" autoFocus onClick={() => setDiscard(null)}>Keep editing</button><button type="button" onClick={() => { const action = discard; clearDraft(); setDiscard(null); action?.(); }}>Discard changes</button></>}>
      <p>Continue only if you no longer need this draft.</p>
    </SmallPopup>
  </section>;
}
