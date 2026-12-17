import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Input } from '../../components/ui';
import api from '../../api/axios';
import './Login.css';

export default function PasswordRecovery() {
  const [step, setStep] = useState('request');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const confirming = step === 'confirm';

  async function submit(event) {
    event.preventDefault();
    if (busy || step === 'done') return;
    setError('');
    setBusy(true);
    try {
      const payload = confirming
        ? { email: email.trim(), code: code.trim(), password }
        : { email: email.trim() };
      const { data } = await api.post(`/auth/password-reset/${step}`, payload, { skipAuthRefresh: true });
      setNotice(data.message);
      setCode('');
      setPassword('');
      setStep(confirming ? 'done' : 'confirm');
    } catch (cause) {
      setError(cause.response?.data?.errors?.[0] || cause.response?.data?.message || 'Password recovery is unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-standalone-wrapper">
      <div className="auth-card-container">
        <div className="auth-standalone-card">
          <h1 className="auth-card-title">Reset password</h1>
          {error && <p className="auth-card-error" role="alert">{error}</p>}
          {notice && <p className="auth-recovery-notice" role="status">{notice}</p>}
          {step !== 'done' && (
            <form onSubmit={submit} className="auth-card-form">
              <Input id="recovery-email" name="email" label="Account email" type="email" autoComplete="username"
                className="auth-input" required maxLength={320} value={email} disabled={busy}
                onChange={event => setEmail(event.target.value)} />
              {confirming && <>
                <Input id="recovery-code" name="code" label="Reset code" type="text" autoComplete="one-time-code"
                  className="auth-input" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={80}
                  disabled={busy} value={code} onChange={event => setCode(event.target.value)} />
                <Input id="recovery-password" name="password" label="New password" type="password" autoComplete="new-password"
                  className="auth-input" required minLength={6} maxLength={72} disabled={busy}
                  value={password} onChange={event => setPassword(event.target.value)} />
              </>}
              <Button type="submit" disabled={busy}>{busy ? 'Please wait…' : confirming ? 'Reset password' : 'Send reset code'}</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => {
                setStep(confirming ? 'request' : 'confirm');
                setCode('');
                setPassword('');
                setNotice('');
                setError('');
              }}>{confirming ? 'Request another code' : 'I have a reset code'}</Button>
            </form>
          )}
          <div className="auth-card-footer"><Link className="auth-action-link" to="/login">Back to sign in</Link></div>
        </div>
      </div>
    </div>
  );
}
