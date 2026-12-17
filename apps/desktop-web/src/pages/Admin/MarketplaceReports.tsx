import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { MarketplaceCaseResponse, MarketplaceCasesResponse, type MarketplaceCase } from '../../../../../contracts/v1/marketplace.js';
import api from '../../api/axios';
import SmallPopup from '../../components/ui/SmallPopup';

type Decision = 'investigate' | 'dismiss' | 'resolve' | 'accept_appeal' | 'reject_appeal';
const labels: Record<Decision, string> = { investigate: 'Start investigation', dismiss: 'Dismiss complaint', resolve: 'Record restriction applied', accept_appeal: 'Accept appeal', reject_appeal: 'Reject appeal' };
function failure(cause: unknown) { return isAxiosError(cause) && typeof cause.response?.data?.message === 'string' ? cause.response.data.message : 'The case update could not be completed. Try again.'; }
export default function MarketplaceReports({ onRestrict }: { onRestrict?: ((listingId: string) => void) | undefined }) {
  const [items, setItems] = useState<MarketplaceCase[]>([]), [page, setPage] = useState(1), [hasNext, setHasNext] = useState(false), [status, setStatus] = useState('pending');
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [refresh, setRefresh] = useState(0), [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<MarketplaceCase>(), [notes, setNotes] = useState(''), [busy, setBusy] = useState(false), [invalid, setInvalid] = useState(false), [writeError, setWriteError] = useState('');
  const [pendingNotice, setPendingNotice] = useState<MarketplaceCase>();
  const field = useRef<HTMLTextAreaElement | null>(null), id = useId();
  useEffect(() => { const controller = new AbortController(); setLoading(true); setError('');
    void api.get<unknown>('/admin/marketplace/reports', { params: { status, page }, signal: controller.signal })
      .then(result => { if (controller.signal.aborted) return; const data = MarketplaceCasesResponse.parse(result.data).data; setItems(data.reports); setHasNext(data.pagination.hasNext); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(failure(cause)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [status, page, refresh]);
  const decide = async (decision: Decision) => {
    if (!selected) return;
    if (!notes.trim()) { setInvalid(true); setWriteError('Explain the case decision before continuing.'); field.current?.focus(); return; }
    setBusy(true); setWriteError('');
    try { const result = await api.post<unknown>(`/admin/marketplace/reports/${selected.caseId}/decision`, { decision, notes: notes.trim(), expectedVersion: selected.version });
      const report = MarketplaceCaseResponse.parse(result.data).data.report;
      setNotice(report.notificationPending ? 'Case saved. Creator notification is pending; use Retry creator notification.' : 'Case updated. Any required creator notification has been queued.');
      setPendingNotice(report.notificationPending ? report : undefined);
      setSelected(undefined); setRefresh(value => value + 1);
    } catch (cause: unknown) { setWriteError(failure(cause)); } finally { setBusy(false); }
  };
  const retry = async (report: MarketplaceCase) => {
    setBusy(true); setError('');
    try { const response = await api.post<unknown>(`/admin/marketplace/reports/${report.caseId}/notify`);
      const result = MarketplaceCaseResponse.parse(response.data).data.report; setPendingNotice(result.notificationPending ? result : undefined);
      setNotice(result.notificationPending ? 'Creator notification is still pending. Try again when Marketplace is available.' : 'Creator notification queued.'); setRefresh(value => value + 1);
    } catch (cause: unknown) { setError(failure(cause)); } finally { setBusy(false); }
  };
  return <section aria-label="Marketplace complaints and appeals"><h2>Complaints and appeals</h2>
    <p>Investigate reports before restricting a listing. Recording a restriction checks Marketplace state. Accepting an appeal requires prior reinstatement by a reviewer with restriction permission.</p>
    <nav aria-label="Case status">{[['pending', 'Pending'], ['in_review', 'Investigating'], ['appealed', 'Appeals'], ['action_taken', 'Action taken'], ['all', 'All cases']].map(([value, label]) =>
      <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value || 'pending'); setPage(1); }}>{label}</button>)}</nav>
    {notice && <p role="status">{notice}</p>}
    {pendingNotice && !items.some(item => item.caseId === pendingNotice.caseId && item.notificationPending) && <button type="button" disabled={busy} onClick={() => void retry(pendingNotice)}>Retry creator notification</button>}
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry cases</button></div>}
    {loading ? <p role="status">Loading cases…</p> : !error && (items.length ? <ul>{items.map(report => <li key={report.caseId}><div><h3>{report.title}</h3><p>{report.category} · {report.status.replaceAll('_', ' ')}</p><p>{report.reason}</p></div>
      <button type="button" disabled={busy} onClick={() => { setSelected(report); setNotes(''); setWriteError(''); setInvalid(false); }}>Review case</button>
      {report.notificationPending && <button type="button" disabled={busy} onClick={() => void retry(report)}>Retry creator notification</button>}
    </li>)}</ul> : <p>No cases match this status.</p>)}
    {!loading && !error && <nav aria-label="Case pages"><button type="button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous cases</button>
      <span>Page {page}</span><button type="button" disabled={!hasNext} onClick={() => setPage(value => value + 1)}>More cases</button></nav>}
    <SmallPopup isOpen={Boolean(selected)} title={selected?.title || 'Marketplace case'} description="Case claims and evidence require investigation. Reporting alone does not establish wrongdoing." className="admin-marketplace-review"
      busy={busy} onClose={() => setSelected(undefined)} actions={<><button type="button" ref={element => { element?.setAttribute('autofocus', ''); }} disabled={busy} onClick={() => setSelected(undefined)}>Cancel</button>
        {selected && !selected.notificationPending && (['pending', 'in_review'].includes(selected.status) ? (['investigate', 'dismiss', 'resolve'] as const)
          : selected.status === 'appealed' ? (['accept_appeal', 'reject_appeal'] as const) : []).map(decision => <button key={decision} type="button" disabled={busy} onClick={() => void decide(decision)}>{labels[decision]}</button>)}</>}>
      {selected && <><p>Case {selected.caseId} · {selected.category} · {selected.status.replaceAll('_', ' ')}</p><h3>Complaint</h3><p>{selected.reason}</p><p>{selected.description}</p>
        {selected.resolutionNotes && <p>Latest moderator notes: {selected.resolutionNotes}</p>}
        {selected.appeals.map((appeal, index) => <section key={index} aria-label={`Appeal ${index + 1}`}><h3>Appeal {index + 1}</h3><p>{appeal.statement}</p><p>{appeal.outcome} · {appeal.notes}</p></section>)}
        {onRestrict ? <button type="button" disabled={busy} onClick={() => { const listingId = selected.listingId; setSelected(undefined); onRestrict(listingId); }}>Open listing restrictions</button>
          : <p>Your role can review reports. A reviewer with restrict_content permission must change the listing restriction.</p>}
        {selected.notificationPending && <p>Creator notification is pending. Close this window and retry it before another decision.</p>}
        <label htmlFor={id + '-notes'}>Case decision notes (required)</label><p id={id + '-hint'}>Up to 500 characters. Resolution and appeal outcome notes are shared privately with the creator.</p>
        <textarea id={id + '-notes'} name="notes" ref={field} required maxLength={500} disabled={busy} value={notes} aria-invalid={invalid}
          aria-describedby={id + '-hint' + (invalid ? ' ' + id + '-error' : '')} onChange={event => { setNotes(event.target.value); setInvalid(false); setWriteError(''); }} />
        {writeError && <p role="alert" id={id + '-error'}>{writeError}</p>}
      </>}
    </SmallPopup>
  </section>;
}
