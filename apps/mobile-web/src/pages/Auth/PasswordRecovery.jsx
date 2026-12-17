import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useAuthStore } from '../../store/authStore';
import './PasswordRecovery.css';

export default function PasswordRecovery() {
  const [step, setStep] = useState('request');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const confirming = step === 'confirm';

  async function submit(event) {
    event.preventDefault();
    if (busy || step === 'done') return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const payload = confirming
        ? { email: email.trim(), code: String(fields.get('code')).trim(), password: fields.get('password') }
        : { email: email.trim() };
      const { data } = await api.post(`/auth/password-reset/${step}`, payload);
      if (confirming && useAuthStore.getState().isAuthenticated) await useAuthStore.getState().checkAuth();
      setNotice(data.message);
      setStep(confirming ? 'done' : 'confirm');
    } catch (cause) {
      setError(cause?.errors?.[0] || cause?.message || 'Password recovery is unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mobile-password-recovery">
      <h1>Reset password</h1>
      {error && <p className="mobile-password-recovery-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {step !== 'done' && (
        <form onSubmit={submit}>
          <label>
            Account email
            <input type="email" name="email" autoComplete="username" required maxLength={320} disabled={busy}
              enterKeyHint={confirming ? 'next' : 'send'}
              value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          {confirming && <>
            <label>
              Reset code
              <input type="text" name="code" autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off"
                spellCheck={false} enterKeyHint="next" required maxLength={80} disabled={busy} />
            </label>
            <label>
              New password
              <input type="password" name="password" autoComplete="new-password" enterKeyHint="done" required
                minLength={6} maxLength={72} disabled={busy} />
            </label>
          </>}
          <button className="interactive-tap" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : confirming ? 'Reset password' : 'Send reset code'}
          </button>
          <button className="interactive-tap" type="button" disabled={busy} onClick={() => {
            setStep(confirming ? 'request' : 'confirm');
            setNotice('');
            setError('');
          }}>{confirming ? 'Request another code' : 'I have a reset code'}</button>
        </form>
      )}
      <Link to="/login">Back to sign in</Link>
    </main>
  );
}
