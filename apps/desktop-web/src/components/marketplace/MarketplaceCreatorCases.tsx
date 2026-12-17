import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { MarketplaceCaseResponse, MarketplaceCasesResponse, type MarketplaceCase } from '../../../../../contracts/v1/marketplace.js';
import api from '../../api/axios';
import SmallPopup from '../ui/SmallPopup';
import './MarketplaceCases.css';

function failure(cause: unknown) { return isAxiosError(cause) && typeof cause.response?.data?.message === 'string' ? cause.response.data.message : 'Moderation cases could not load. Try again.'; }
export default function MarketplaceCreatorCases({ listingId, restrictionVersion }: { listingId: string; restrictionVersion?: number | undefined }) {
  const [items, setItems] = useState<MarketplaceCase[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(1), [hasNext, setHasNext] = useState(false), [selected, setSelected] = useState<MarketplaceCase>();
  const [statement, setStatement] = useState(''), [busy, setBusy] = useState(false), [writeError, setWriteError] = useState(''), [invalid, setInvalid] = useState(false), [notice, setNotice] = useState('');
  const [direct, setDirect] = useState(false);
  const id = useId(), field = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { const controller = new AbortController(); setLoading(true); setError('');
    void api.get<unknown>('/admin/marketplace/reports/owned', { params: { listingId, page }, signal: controller.signal })
      .then(result => { if (controller.signal.aborted) return; const data = MarketplaceCasesResponse.parse(result.data).data; setItems(data.reports); setHasNext(data.pagination.hasNext); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(failure(cause)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [listingId, page, refresh]);
  const appeal = async () => {
    if (!selected && !direct) return;
    if (!statement.trim()) { setInvalid(true); setWriteError('Explain why this decision should be reconsidered.'); field.current?.focus(); return; }
    setBusy(true); setWriteError('');
    try { const result = await api.post<unknown>(direct ? '/admin/marketplace/reports/restriction-appeal' : `/admin/marketplace/reports/${selected?.caseId}/appeal`,
      direct ? { listingId, expectedVersion: restrictionVersion, statement: statement.trim() } : { expectedVersion: selected?.version, statement: statement.trim() });
      MarketplaceCaseResponse.parse(result.data); setSelected(undefined); setDirect(false); setRefresh(value => value + 1); setNotice('Appeal submitted. Existing restrictions remain until an authorized reviewer resolves them.');
    } catch (cause: unknown) { setWriteError(failure(cause)); } finally { setBusy(false); }
  };
  return <section className="marketplace-case-panel" aria-label="Listing moderation cases"><h3>Moderation cases and appeals</h3>
    {notice && <p role="status">{notice}</p>}{loading ? <p role="status">Loading cases…</p> : error ? <div role="alert"><p>{error}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry cases</button></div>
      : !items.length ? <p>No completed moderation cases for this listing.</p> : <ul>{items.map(item => <li key={item.caseId}><h4>{item.category} · {item.status.replaceAll('_', ' ')}</h4>
        <p>{item.reason}</p>{item.description && <p>{item.description}</p>}{item.resolutionNotes && <p>Moderator notes: {item.resolutionNotes}</p>}
        {item.appeals.map((entry, index) => <div key={index}><p>Appeal: {entry.statement}</p><p>Outcome: {entry.outcome}. {entry.notes}</p></div>)}
        {item.status === 'action_taken' && item.appeals.length < 10 && <button type="button" onClick={() => { setDirect(false); setSelected(item); setStatement(''); setWriteError(''); setInvalid(false); }}>Appeal decision</button>}
      </li>)}</ul>}
    {!loading && !error && (page > 1 || hasNext) && <nav aria-label="Moderation case pages"><button type="button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous cases</button>
      <span>Page {page}</span><button type="button" disabled={!hasNext} onClick={() => setPage(value => value + 1)}>More cases</button></nav>}
    {!loading && !error && restrictionVersion !== undefined && items.every(item => item.status === 'closed') && <button type="button" onClick={() => { setDirect(true); setStatement(''); setWriteError(''); setInvalid(false); }}>Appeal listing restriction</button>}
    <SmallPopup isOpen={Boolean(selected) || direct} title="Appeal moderation decision" description="Your appeal is private to you and authorized reviewers. Submitting it does not restore access automatically." className="marketplace-case-dialog"
      busy={busy} onClose={() => { setSelected(undefined); setDirect(false); }} actions={<><button type="button" ref={element => { element?.setAttribute('autofocus', ''); }} disabled={busy} onClick={() => { setSelected(undefined); setDirect(false); }}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void appeal()}>Submit appeal</button></>}>
      <label htmlFor={id + '-statement'}>Appeal statement (required)</label><p id={id + '-hint'}>Explain your rights, corrections or evidence, up to 2000 characters. Do not include passwords or unrelated personal information.</p>
      <textarea id={id + '-statement'} name="statement" ref={field} required maxLength={2000} disabled={busy} value={statement} aria-invalid={invalid}
        aria-describedby={id + '-hint' + (invalid ? ' ' + id + '-error' : '')} onChange={event => { setStatement(event.target.value); setInvalid(false); setWriteError(''); }} />
      {writeError && <p role="alert" id={id + '-error'}>{writeError}</p>}
    </SmallPopup>
  </section>;
}
