import { useEffect, useRef, useState, type FormEvent } from 'react';
import { EmailVerificationStatus, type EmailVerificationData } from '../../../../../contracts/v1/email-verification';
import api from '../../api/axios';

export default function AccountEmailVerification() {
  const [status, setStatus] = useState<EmailVerificationData | null>(null);
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [reload, setReload] = useState(0), [notice, setNotice] = useState('');
  const action = useRef<AbortController | null>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController(); setError('');
    void api.get<unknown>('/auth/me/email-verification', { signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setStatus(EmailVerificationStatus.parse(response.data).data);
    }).catch(() => { if (!controller.signal.aborted) setError('Email verification status could not load.'); });
    return () => { controller.abort(); action.current?.abort(); };
  }, [reload]);
  async function send() {
    if (busy) return;
    const controller = new AbortController(); action.current = controller;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.post<unknown>('/auth/me/email-verification', {}, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setStatus(EmailVerificationStatus.parse(response.data).data); setCode('');
        setNotice('Check your account email for a six-digit code. It expires in ten minutes.');
        requestAnimationFrame(() => input.current?.focus());
      }
    } catch { if (!controller.signal.aborted) setError('The code could not be sent. Wait a minute before trying again.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !status?.challengeId) return;
    const controller = new AbortController(); action.current = controller;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.post<unknown>('/auth/me/email-verification/confirm', { challengeId: status.challengeId, code }, { signal: controller.signal });
      if (!controller.signal.aborted) { setStatus(EmailVerificationStatus.parse(response.data).data); setCode(''); setNotice('Account email verified.'); }
    } catch { if (!controller.signal.aborted) { setError('That code is invalid or expired. After five attempts, request a new code.'); input.current?.focus(); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <section className="seller-email-verification" aria-labelledby="seller-email-title"><h3 id="seller-email-title">Account email verification</h3>
    {status?.verified ? <p>Email verified.</p> : <>
      <p>Verify the email address on your QuizFocus account. Your contact email does not replace this proof.</p>
      {status && !status.deliveryConfigured && <p>Email delivery is not available yet. Your draft can still be saved.</p>}
      <button type="button" disabled={busy || !status?.deliveryConfigured} onClick={() => void send()}>{busy ? 'Please wait…' : status?.challengeId ? 'Send a new code' : 'Send verification code'}</button>
      {status?.challengeId && <form method="post" action="/api/v1/auth/me/email-verification/confirm" onSubmit={confirm}>
        <label htmlFor="seller-email-code">Six-digit email code</label>
        <input ref={input} id="seller-email-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" minLength={6} maxLength={6} required spellCheck={false} value={code} onChange={event => { setCode(event.target.value); setError(''); }}
          aria-describedby="seller-email-code-help" disabled={busy} />
        <small id="seller-email-code-help">Keep leading zeros. You can paste the complete code.</small>
        <button type="submit" disabled={busy}>Verify account email</button>
      </form>}
    </>}
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setReload(value => value + 1)}>Refresh verification status</button></div>}
    <p role="status" aria-live="polite">{notice}</p>
  </section>;
}
