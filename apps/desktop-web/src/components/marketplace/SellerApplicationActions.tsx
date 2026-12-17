import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { SellerApplicationResponse, SellerRequirementsResponse, type SellerApplicationData, type SellerRequirementsData } from '../../../../../contracts/v1/seller';
import api from '../../api/axios';
import SmallPopup from '../ui/SmallPopup';

const blockerLabels: Record<string, string> = {
  COUNTRY_OR_SELLER_TYPE_UNSUPPORTED: 'Registration is not yet available for this country or seller type.',
  EMAIL_VERIFICATION_REQUIRED: 'Verify your QuizFocus account email.', AUTHENTICATION_REVIEW_REQUIRED: 'Sign in again before submitting your application.',
  IDENTITY_VERIFICATION_REQUIRED: 'Complete the required provider identity verification.', TAX_VERIFICATION_REQUIRED: 'Complete the tax verification required by your regional policy.',
  CURRENT_AGREEMENT_REQUIRED: 'Review and accept the current seller agreement.',
};
export default function SellerApplicationActions({ application, dirty, onUpdated, registrationAvailable }: {
  application: SellerApplicationData | null; dirty: boolean; onUpdated: (application: SellerApplicationData) => void; registrationAvailable: boolean;
}) {
  const [requirements, setRequirements] = useState<SellerRequirementsData | null>(null), [reload, setReload] = useState(0);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [accepted, setAccepted] = useState(false), [withdraw, setWithdraw] = useState(false);
  const [appealReason, setAppealReason] = useState('');
  const action = useRef<AbortController | null>(null);
  const editable = application && ['DRAFT', 'ACTION_REQUIRED'].includes(application.state);
  useEffect(() => {
    const controller = new AbortController(); setRequirements(null); setAccepted(false); setError('');
    if (application && editable && registrationAvailable) void api.get<unknown>('/marketplace/seller/application/requirements', { signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setRequirements(SellerRequirementsResponse.parse(response.data).data);
    }).catch(() => { if (!controller.signal.aborted) setError('Submission checks are unavailable. Your saved draft is retained.'); });
    return () => { controller.abort(); action.current?.abort(); };
  }, [application?.applicationId, application?.version, editable, reload, registrationAvailable]);
  async function perform(path: 'submit' | 'withdraw' | 'restart' | 'appeal') {
    if (!application || busy || path === 'submit' && (!registrationAvailable || dirty || !accepted || !requirements?.eligible)) return;
    if (path === 'appeal' && !appealReason.trim()) return;
    const controller = new AbortController(); action.current = controller; setBusy(true); setError('');
    try {
      const response = await api.post<unknown>(`/marketplace/seller/application/${path}`, path === 'submit' && requirements
        ? { expectedVersion: application.version, policyVersion: requirements.policyVersion, agreementVersion: requirements.agreementVersion, agreementAccepted: accepted }
        : { expectedVersion: application.version, ...(path === 'appeal' ? { reason: appealReason.trim() } : {}) }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const updated = SellerApplicationResponse.parse(response.data).data.application;
      if (!updated) throw new Error('Missing application');
      setWithdraw(false); setAppealReason(''); onUpdated(updated);
    } catch (cause: unknown) { if (!controller.signal.aborted) setError(isAxiosError(cause) && typeof cause.response?.data?.message === 'string' ? cause.response.data.message : 'The application action failed. Refresh its status and try again.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void perform('submit'); }
  if (!application) return <section><h3>Review submission</h3><p>Save your registration draft to check what remains.</p></section>;
  return <section className="seller-email-verification" aria-labelledby="seller-submit-heading"><h3 id="seller-submit-heading">Application status</h3>
    <p role="status">{application.state.replaceAll('_', ' ')}</p>
    {application.decisionReason && <p>Review feedback: {application.decisionReason}</p>}
    {application.appeal && <div><p>{application.appeal.resolvedAt ? 'Previous appeal' : 'Appeal awaiting independent review'}</p><p>{application.appeal.reason}</p></div>}
    {editable && <>
      {dirty && <p>Save your latest changes before submitting.</p>}
      {!registrationAvailable && <p>Review submission is unavailable while regional registration is being configured. Your saved draft is retained.</p>}
      {registrationAvailable && requirements && <><ul>{requirements.missingFields.map(field => <li key={field}>Complete {field.replace(/([A-Z])/g, ' $1').toLowerCase()}.</li>)}
        {requirements.blockers.map(blocker => <li key={blocker}>{blockerLabels[blocker] || 'Additional verification is required.'}</li>)}</ul>
        <form action="/api/v1/marketplace/seller/application/submit" method="post" onSubmit={submit}>
          <label className="seller-agreement-check"><input name="agreementAccepted" type="checkbox" required checked={accepted}
            disabled={busy || dirty || !requirements.eligible} onChange={event => setAccepted(event.target.checked)} />
            <span>I accept the <a href={requirements.agreementUrl} target="_blank" rel="noopener noreferrer">seller agreement</a> ({requirements.agreementVersion}).</span></label>
          <button type="submit" disabled={busy || dirty || !requirements.eligible}>Submit seller application</button>
        </form></>}
      {registrationAvailable && <button type="button" disabled={busy} onClick={() => setReload(value => value + 1)}>Refresh submission checks</button>}
    </>}
    {['DRAFT', 'ACTION_REQUIRED', 'SUBMITTED', 'UNDER_REVIEW'].includes(application.state) && <button type="button" disabled={busy} onClick={() => setWithdraw(true)}>Withdraw application</button>}
    {['REJECTED', 'WITHDRAWN'].includes(application.state) && <button type="button" disabled={busy} onClick={() => void perform('restart')}>Revise and restart application</button>}
    {application.state === 'REJECTED' && <form action="/api/v1/marketplace/seller/application/appeal" method="post" onSubmit={event => { event.preventDefault(); void perform('appeal'); }}>
      <label htmlFor="seller-appeal-reason">Request an independent appeal</label>
      <textarea id="seller-appeal-reason" name="reason" required maxLength={1000} value={appealReason} disabled={busy}
        aria-describedby="seller-appeal-help" onChange={event => setAppealReason(event.target.value)} />
      <small id="seller-appeal-help">Explain why the decision should be reconsidered. Do not include identity documents, bank details or tax identifiers.</small>
      <button type="submit" disabled={busy || !appealReason.trim()}>Submit appeal</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    <SmallPopup isOpen={withdraw} title="Withdraw this application?" description="Review will stop. Your saved details and previous submission remain, and you can restart later."
      busy={busy} onClose={() => setWithdraw(false)} actions={<><button type="button" disabled={busy} onClick={() => setWithdraw(false)}>Keep application</button>
        <button type="button" disabled={busy} onClick={() => void perform('withdraw')}>Withdraw application</button></>}><p>Existing purchases and ordinary QuizFocus access are unaffected.</p></SmallPopup>
  </section>;
}
