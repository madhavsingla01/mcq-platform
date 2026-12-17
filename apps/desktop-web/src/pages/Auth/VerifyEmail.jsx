import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Input } from '../../components/ui';
import { AuthService } from '../../services/auth.service';
import { useAuthStore } from '../../store/authStore';
import { authRedirect } from '../../utils/authRedirect';
import './Register.css';

export default function VerifyEmail() {
  const [status, setStatus] = useState(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [, setClock] = useState(Date.now());
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isAuthenticated, isLoading: authLoading, checkAuth } = useAuthStore();
  const redirectTo = useMemo(() => authRedirect(searchParams.get('redirect')), [searchParams]);
  const resendAt = Date.parse(status?.resendAfter || '');
  const cooldownRemaining = Number.isFinite(resendAt) ? Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)) : 0;

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (isAuthenticated && user?.accountStatus !== 'pending_verification') {
      navigate(redirectTo, { replace: true });
      return;
    }

    let active = true;
    setLoading(true);
    const getStatus = isAuthenticated
      ? AuthService.getEmailVerificationStatus
      : AuthService.getRegistrationVerificationStatus;
    getStatus()
      .then(result => {
        if (!active) return;
        setStatus(result);
        if (result.verified) {
          void checkAuth().then(() => navigate(redirectTo, { replace: true }));
        }
      })
      .catch(() => {
        if (active) setError('Your verification session may have expired. Sign in again or create a new account to continue.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, isAuthenticated, user?.accountStatus, checkAuth, navigate, redirectTo]);

  async function sendCode() {
    if (busy || !status?.deliveryConfigured || cooldownRemaining > 0) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = isAuthenticated
        ? await AuthService.sendEmailVerification()
        : await AuthService.resendRegistrationVerification();
      setStatus(result);
      setCode('');
      setNotice('Check your email for a six-digit code. It expires in ten minutes.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'The verification code could not be sent. Please try again later.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(event) {
    event.preventDefault();
    if (busy || !status?.challengeId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = isAuthenticated
        ? await AuthService.confirmEmailVerification(status.challengeId, code)
        : await AuthService.confirmRegistrationEmail(status.challengeId, code);
      setStatus(result);
      if (result.verified) {
        setNotice('Email verified. Your account is now active.');
        await checkAuth();
        navigate(redirectTo, { replace: true });
      } else {
        setCode('');
        setNotice('Email verification status updated.');
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'That code is invalid or expired. Request a new code and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-standalone-wrapper registration-wrapper">
      <div className="auth-card-container verification-card-container">
        <section className="auth-standalone-card registration-card verification-card" aria-labelledby="verify-email-title">
          <div className="registration-brand">QuizFocus</div>
          <p className="registration-eyebrow">Step 3 of 3 · Verify email</p>
          <h1 className="auth-card-title" id="verify-email-title">Confirm your email.</h1>
          <p className="registration-subtitle">
            We sent a six-digit code to the email address you entered. Verify ownership to activate your account.
          </p>

          {error && <div className="auth-card-error" role="alert">{error}</div>}
          {loading && <p className="verification-muted" role="status">Loading verification status…</p>}

          {!loading && status && (
            <>
              {!status.deliveryConfigured && (
                <p className="verification-warning" role="status">
                  Email delivery is not configured. Your account is saved, but verification is currently unavailable.
                </p>
              )}
              {status.challengeId ? (
                <form onSubmit={confirmCode} className="auth-card-form">
                  <Input
                    label="Verification code"
                    name="code"
                    type="text"
                    className="auth-input"
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    minLength={6}
                    maxLength={6}
                    value={code}
                    onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    required
                    disabled={busy}
                    aria-describedby="verification-code-help"
                  />
                  <small id="verification-code-help" className="verification-muted">
                    Keep leading zeros. The code expires after ten minutes.
                  </small>
                  <Button type="submit" disabled={busy || code.length !== 6}>
                    {busy ? 'Verifying…' : 'Verify email'}
                  </Button>
                </form>
              ) : (
                <p className="verification-muted">
                  {status.deliveryConfigured
                    ? 'Request a code to continue. Expired codes do not remove your account.'
                    : 'You can request a new code after email delivery is available.'}
                </p>
              )}

              {status.verified && <p className="verification-success" role="status">Your email is verified.</p>}

              {!status.verified && (
                <Button
                  type="button"
                  className="verification-resend"
                  disabled={busy || !status.deliveryConfigured || cooldownRemaining > 0}
                  onClick={() => void sendCode()}
                >
                  {busy ? 'Please wait…' : cooldownRemaining > 0 ? `Request another in ${cooldownRemaining}s` : status.challengeId ? 'Send a new code' : 'Send verification code'}
                </Button>
              )}
            </>
          )}

          <p className="verification-notice" role="status" aria-live="polite">{notice}</p>
          <div className="auth-card-footer">
            <Link to="/login" className="auth-action-link">Sign in with another account</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
