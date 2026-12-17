import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { SellerApplicationState, SellerApplicationField, SellerApplicationResponse, SellerReviewQueueResponse,
  type ApplicationState, type SellerApplicationData, type SellerField } from '../../../../../contracts/v1/seller';
import api from '../../api/axios';
import { useAdminPermissions } from './AdminAccess';
import SellerAccountStatus from '../../components/marketplace/SellerAccountStatus';
import './AdminSellerApplications.css';

type Queue = ReturnType<typeof SellerReviewQueueResponse.parse>['data'];
type Decision = 'UNDER_REVIEW' | 'APPROVED' | 'ACTION_REQUIRED' | 'REJECTED';
function failure(error: unknown) { return isAxiosError(error) && typeof error.response?.data?.message === 'string'
  ? error.response.data.message : 'Seller review is unavailable. Try again.'; }
export default function AdminSellerApplications() {
  const permissions = useAdminPermissions(), allowed = permissions.includes('*') || permissions.includes('manage_users');
  const [state, setState] = useState<ApplicationState>('SUBMITTED'), [page, setPage] = useState(1), [refresh, setRefresh] = useState(0);
  const [queue, setQueue] = useState<Queue>({ items: [], hasNext: false }), [loading, setLoading] = useState(true);
  const [review, setReview] = useState<SellerApplicationData | null>(null), [opening, setOpening] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<Decision>('UNDER_REVIEW'), [reason, setReason] = useState(''), [missing, setMissing] = useState<SellerField[]>([]);
  const detailRequest = useRef<AbortController | null>(null), action = useRef<AbortController | null>(null), title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!allowed) { setLoading(false); return; }
    const controller = new AbortController(); setLoading(true); setError('');
    void api.get<unknown>('/marketplace/review/seller-applications', { params: { state, page }, signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setQueue(SellerReviewQueueResponse.parse(response.data).data);
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(failure(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [allowed, state, page, refresh]);
  useEffect(() => () => { detailRequest.current?.abort(); action.current?.abort(); }, []);
  async function open(id: string) {
    detailRequest.current?.abort(); const controller = new AbortController(); detailRequest.current = controller;
    setOpening(id); setError(''); setNotice(''); setReview(null);
    try {
      const response = await api.get<unknown>(`/marketplace/review/seller-applications/${id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const application = SellerApplicationResponse.parse(response.data).data.application;
      setReview(application); setDecision(application?.state === 'UNDER_REVIEW' ? 'APPROVED' : 'UNDER_REVIEW'); setReason(''); setMissing([]);
      requestAnimationFrame(() => title.current?.focus());
    } catch (cause: unknown) { if (!controller.signal.aborted) setError(failure(cause)); }
    finally { if (!controller.signal.aborted) setOpening(''); }
  }
  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!review || busy) return;
    if (decision === 'ACTION_REQUIRED' && missing.length === 0) { setError('Choose the information the applicant needs to complete.'); return; }
    const controller = new AbortController(); action.current = controller; setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.post<unknown>(`/marketplace/review/seller-applications/${review.applicationId}`, {
        expectedVersion: review.version, decision, reason, missingFields: decision === 'ACTION_REQUIRED' ? missing : [],
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const updated = SellerApplicationResponse.parse(response.data).data.application;
      setReview(updated); setDecision(updated?.state === 'UNDER_REVIEW' ? 'APPROVED' : 'UNDER_REVIEW'); setReason(''); setMissing([]); setRefresh(value => value + 1);
      setNotice(decision === 'APPROVED' ? 'Seller application approved. Payout activation remains separate.' : 'Review decision recorded.');
    } catch (cause: unknown) { if (!controller.signal.aborted) setError(failure(cause)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  if (!allowed) return <section><h1>Seller application access restricted</h1><p>Seller review requires permission to manage users.</p></section>;
  const canReview = review && ['SUBMITTED', 'UNDER_REVIEW'].includes(review.state);
  return <section className="admin-seller-applications"><header><h1>Seller applications</h1><p>Review registrations independently. Provider onboarding never grants seller approval by itself.</p></header>
    <div className="admin-seller-tools"><label htmlFor="seller-queue-state">Application state</label>
      <select id="seller-queue-state" value={state} onChange={event => { detailRequest.current?.abort(); setOpening(''); setState(SellerApplicationState.parse(event.target.value)); setPage(1); setReview(null); }}>
        {SellerApplicationState.options.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
      </select><button type="button" onClick={() => setRefresh(value => value + 1)}>Refresh queue</button></div>
    {error && <p role="alert">{error}</p>}<p role="status" aria-live="polite">{notice}</p>
    <div className="admin-seller-columns"><section aria-label="Application queue">
      {loading ? <p role="status">Loading applications…</p> : queue.items.length ? <ul>{queue.items.map(item => <li key={item.applicationId}>
        <p>Applicant {item.applicantId}</p><p>{item.state.replaceAll('_', ' ')} · {item.submittedAt ? new Date(item.submittedAt).toLocaleDateString() : 'Draft'}</p>
        <button type="button" disabled={Boolean(opening) || busy} onClick={() => void open(item.applicationId)}>{opening === item.applicationId ? 'Opening…' : 'Review application'}</button></li>)}</ul>
        : <p>No applications in this state.</p>}
      <nav aria-label="Seller application pages"><button type="button" disabled={page === 1 || loading} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {page}</span><button type="button" disabled={!queue.hasNext || loading} onClick={() => setPage(value => value + 1)}>Next</button></nav>
    </section><section aria-labelledby="seller-review-title"><h2 id="seller-review-title" ref={title} tabIndex={-1}>Registration review</h2>
      {review ? <><p>{review.state.replaceAll('_', ' ')} · Revision {review.version}</p><dl>{Object.entries(review.fields).map(([key, value]) => <div key={key}>
        <dt>{key.replace(/([A-Z])/g, ' $1')}</dt><dd>{value}</dd></div>)}</dl>
        {review.decisionReason && <p>Recorded feedback: {review.decisionReason}</p>}
        {review.appeal && <section><h3>{review.appeal.resolvedAt ? 'Previous appeal' : 'Open appeal'}</h3><p>{review.appeal.reason}</p>
          <p>Appeals require a reviewer other than the administrator who rejected the application.</p></section>}
        {canReview && <form action={`/api/v1/marketplace/review/seller-applications/${review.applicationId}`} method="post" onSubmit={decide}>
          <label htmlFor="seller-review-decision">Decision</label><select id="seller-review-decision" name="decision" value={decision} disabled={busy}
            onChange={event => { const value = event.target.value; if (value === 'UNDER_REVIEW' || value === 'APPROVED' || value === 'ACTION_REQUIRED' || value === 'REJECTED') setDecision(value); }}>
            {review.state === 'SUBMITTED' ? <option value="UNDER_REVIEW">Start independent review</option> : <><option value="APPROVED">Approve seller</option><option value="REJECTED">Reject with reason</option></>}
            <option value="ACTION_REQUIRED">Request more information</option>
          </select>
          {decision === 'ACTION_REQUIRED' && <fieldset><legend>Information required</legend>{SellerApplicationField.options.map(field => <label key={field} className="admin-seller-checkbox">
            <input type="checkbox" name="missingFields" value={field} disabled={busy} checked={missing.includes(field)} onChange={event => setMissing(values => event.target.checked ? [...values, field] : values.filter(value => value !== field))} />
            <span>{field.replace(/([A-Z])/g, ' $1')}</span></label>)}</fieldset>}
          <label htmlFor="seller-review-reason">Reason for the applicant</label><textarea id="seller-review-reason" name="reason" required minLength={1} maxLength={1000} disabled={busy}
            value={reason} onChange={event => setReason(event.target.value)} aria-describedby="seller-review-privacy" />
          <small id="seller-review-privacy">Explain the decision. Keep internal fraud signals and unnecessary identity details out of applicant feedback.</small>
          <button type="submit" disabled={busy}>{busy ? 'Recording…' : 'Record decision'}</button>
        </form>}
        {review.state === 'APPROVED' && <SellerAccountStatus key={review.applicationId} applicationId={review.applicationId} />}
      </> : <p>Choose an application. Access to its private registration details is audited.</p>}
    </section></div>
  </section>;
}
