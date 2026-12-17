import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { SellerAccountResponse, SellerAccountState, type SellerAccountData, type AccountState } from '../../../../../contracts/v1/seller';
import api from '../../api/axios';
import SmallPopup from '../ui/SmallPopup';

function failure(error: unknown) { return isAxiosError(error) && typeof error.response?.data?.message === 'string'
  ? error.response.data.message : 'Seller account status is unavailable. Refresh and try again.'; }
export default function SellerAccountStatus({ applicationId }: { applicationId?: string }) {
  const [account, setAccount] = useState<SellerAccountData | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<AccountState>('RESTRICTED'), [reason, setReason] = useState(''), [confirm, setConfirm] = useState(false);
  const action = useRef<AbortController | null>(null), id = useId();
  const path = applicationId ? `/marketplace/review/seller-applications/${applicationId}/account` : '/marketplace/seller/account';
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setAccount(null); setError(''); setNotice(''); setReason(''); setConfirm(false);
    void api.get<unknown>(path, { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      const value = SellerAccountResponse.parse(response.data).data.account;
      setAccount(value); setState(value?.state === 'ACTIVE' ? 'RESTRICTED' : 'ACTIVE');
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(failure(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); action.current?.abort(); };
  }, [path, refresh]);
  async function apply() {
    if (!account || !applicationId || busy || !reason.trim()) return;
    const controller = new AbortController(); action.current = controller; setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.post<unknown>(path, { expectedVersion: account.version, state, reason: reason.trim() }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const updated = SellerAccountResponse.parse(response.data).data.account;
      setAccount(updated); setState(updated?.state === 'ACTIVE' ? 'RESTRICTED' : 'ACTIVE'); setConfirm(false); setReason('');
      setNotice('Seller account change recorded. Existing purchase history and entitlements are retained.');
    } catch (cause: unknown) { if (!controller.signal.aborted) setError(failure(cause)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!busy && reason.trim()) setConfirm(true); }
  return <section className="seller-email-verification" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>Seller account</h3>
    {loading ? <p role="status">Loading account status…</p> : account ? <>
      <p>State: {account.state.replaceAll('_', ' ')}</p>{account.reason && <p>Account feedback: {account.reason}</p>}
      <p>Payment and payout eligibility are checked separately.</p>
      {applicationId && account.state !== 'CLOSED' && <form action={`/api/v1${path}`} method="post" onSubmit={submit}>
        <label htmlFor={`${id}-state`}>Account action</label>
        <select id={`${id}-state`} name="state" value={state} disabled={busy} onChange={event => setState(SellerAccountState.parse(event.target.value))}>
          {SellerAccountState.options.filter(value => value !== account.state).map(value => <option key={value} value={value}>{value === 'ACTIVE' ? 'Reactivate after current verification checks' : value.replaceAll('_', ' ')}</option>)}
        </select>
        <label htmlFor={`${id}-reason`}>Reason shared with the seller</label>
        <textarea id={`${id}-reason`} name="reason" required maxLength={1000} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} />
        <button type="submit" disabled={busy || !reason.trim() || state === account.state}>Review account change</button>
      </form>}
    </> : <p>No approved seller account is active. Registration approval is required first.</p>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <button type="button" disabled={busy || loading} onClick={() => setRefresh(value => value + 1)}>Refresh account status</button>
    <SmallPopup isOpen={confirm} title={`Set seller account to ${state.toLowerCase()}?`} description="This records a reasoned administrative change to the seller account." busy={busy} onClose={() => setConfirm(false)}
      actions={<><button type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button><button type="button" disabled={busy} onClick={() => void apply()}>Record account change</button></>}>
      <p>{state === 'CLOSED' ? 'Closure is final through this workflow.' : state === 'ACTIVE' ? 'Current registration, email and required provider verification will be rechecked.' : 'New selling capabilities will be restricted according to this state.'}</p>
      <p>Existing orders and customer entitlements remain recorded.</p>
    </SmallPopup>
  </section>;
}
