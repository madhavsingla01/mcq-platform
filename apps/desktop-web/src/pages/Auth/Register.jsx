import { useEffect, useMemo, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { Button, Input } from '../../components/ui';
import { AuthService } from '../../services/auth.service';
import { useAuthStore } from '../../store/authStore';
import { authRedirect } from '../../utils/authRedirect';
import './Register.css';

const USERNAME_PATTERN = /^[a-z0-9_.]{3,30}$/;

export default function Register() {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [policy, setPolicy] = useState(null);
  const [policyError, setPolicyError] = useState('');
  const [usernameStatus, setUsernameStatus] = useState({ kind: 'idle', message: '' });
  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { register } = useAuthStore();
  const redirectTo = useMemo(() => authRedirect(searchParams.get('redirect')), [searchParams]);
  const normalizedUsername = username.trim().toLowerCase();
  const usernameFormatValid = USERNAME_PATTERN.test(normalizedUsername);

  useEffect(() => {
    let active = true;
    AuthService.getRegistrationPolicy()
      .then(result => {
        if (!active) return;
        setPolicy(result);
        if (!result.available) setPolicyError('Registration is temporarily unavailable. Please try again later.');
      })
      .catch(() => {
        if (active) setPolicyError('Registration requirements could not be loaded. Please try again.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!normalizedUsername) {
      setUsernameStatus({ kind: 'idle', message: '' });
      return undefined;
    }
    if (!usernameFormatValid) {
      setUsernameStatus({ kind: 'invalid', message: 'Use 3–30 lowercase letters, numbers, underscores, or dots.' });
      return undefined;
    }

    const controller = new AbortController();
    setUsernameStatus({ kind: 'checking', message: 'Checking username availability…' });
    const timer = window.setTimeout(() => {
      AuthService.checkUsername(normalizedUsername, controller.signal)
        .then(result => {
          if (!controller.signal.aborted) {
            setUsernameStatus(result.available
              ? { kind: 'available', message: 'Username is available.' }
              : { kind: 'taken', message: result.message || 'Choose a different username.' });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setUsernameStatus({ kind: 'error', message: 'Username availability could not be checked. Try again.' });
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [normalizedUsername, usernameFormatValid]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (step === 1) {
      if (!name.trim() || !email.trim()) return setError('Please complete your personal details.');
      if (usernameStatus.kind !== 'available') return setError('Choose a username that is confirmed as available.');
      setStep(2);
      return;
    }

    if (password.length < 6) return setError('Password must be at least 6 characters.');
    if (new TextEncoder().encode(password).length > 72) return setError('Password must be at most 72 UTF-8 bytes.');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!termsAccepted || !privacyAccepted) return setError('Accept both agreements to continue.');

    setLoading(true);
    try {
      await register({
        name: name.trim(),
        username: normalizedUsername,
        email: email.trim(),
        password,
        termsAccepted,
        privacyAccepted,
      });
      navigate(`/verify-email?redirect=${encodeURIComponent(redirectTo)}`, { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed. Please review your details and try again.');
      if (err.response?.status === 409) setStep(1);
    } finally {
      setLoading(false);
    }
  };

  const policyUnavailable = !policy || !policy.available || Boolean(policyError);

  return (
    <div className="auth-standalone-wrapper registration-wrapper">
      <div className="auth-card-container registration-card-container">
        <div className="auth-standalone-card registration-card">
          <div className="registration-brand">QuizFocus</div>
          <p className="registration-eyebrow">Account registration</p>
          <h1 className="auth-card-title">Start your journey.</h1>
          <p className="registration-subtitle">One account. Every learning experience.</p>

          <ol className="registration-steps" aria-label="Registration steps">
            <li className={step === 1 ? 'is-current' : 'is-complete'}>
              <span>01</span><strong>Personal details</strong><small>Create your identity</small>
            </li>
            <li className={step === 2 ? 'is-current' : ''}>
              <span>02</span><strong>Secure account</strong><small>Set your credentials</small>
            </li>
            <li>
              <span>03</span><strong>Verify email</strong><small>Confirm ownership</small>
            </li>
          </ol>

          <div className="registration-form-heading">
            <div>
              <span className="registration-eyebrow">Secure account onboarding</span>
              <h2>{step === 1 ? 'Personal details' : 'Secure account'}</h2>
            </div>
            <span className="registration-step-count">Step {step} of 3</span>
          </div>

          {policyError && <div className="auth-card-error" role="alert">{policyError}</div>}
          {error && <div className="auth-card-error" role="alert">{error}</div>}

          <form onSubmit={handleSubmit} className="auth-card-form">
            {step === 1 ? (
              <>
                <Input
                  label="Display name"
                  name="name"
                  type="text"
                  className="auth-input"
                  autoComplete="name"
                  maxLength={50}
                  value={name}
                  onChange={event => setName(event.target.value)}
                  placeholder="Alex Johnson"
                  required
                />
                <div className="registration-username-field">
                  <Input
                    label="Username"
                    name="username"
                    type="text"
                    className="auth-input"
                    autoComplete="username"
                    minLength={3}
                    maxLength={30}
                    value={username}
                    onChange={event => setUsername(event.target.value)}
                    placeholder="alex_johnson"
                    required
                    aria-describedby="registration-username-status"
                  />
                  <p
                    id="registration-username-status"
                    className={`registration-field-status status-${usernameStatus.kind}`}
                    role="status"
                  >
                    {usernameStatus.message || 'Valid format · Server availability check required'}
                  </p>
                </div>
                <Input
                  label="Email address"
                  name="email"
                  type="email"
                  className="auth-input"
                  autoComplete="email"
                  maxLength={320}
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  placeholder="alex@example.com"
                  required
                />
              </>
            ) : (
              <>
                <Input
                  label="Password"
                  name="password"
                  type="password"
                  className="auth-input"
                  autoComplete="new-password"
                  minLength={6}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  placeholder="At least 6 characters"
                  required
                />
                <Input
                  label="Confirm password"
                  name="confirmPassword"
                  type="password"
                  className="auth-input"
                  autoComplete="new-password"
                  minLength={6}
                  value={confirmPassword}
                  onChange={event => setConfirmPassword(event.target.value)}
                  placeholder="Enter your password again"
                  required
                />
                <p className="registration-password-help">Passwords are securely hashed. Keep your password private.</p>
                <label className="registration-consent">
                  <input type="checkbox" checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)} />
                  <span>I agree to the <a href={policy?.terms?.url} target="_blank" rel="noreferrer">Terms of Service</a> ({policy?.terms?.version}).</span>
                </label>
                <label className="registration-consent">
                  <input type="checkbox" checked={privacyAccepted} onChange={event => setPrivacyAccepted(event.target.checked)} />
                  <span>I acknowledge the <a href={policy?.privacy?.url} target="_blank" rel="noreferrer">Privacy Policy</a> ({policy?.privacy?.version}).</span>
                </label>
              </>
            )}

            <div className="registration-actions">
              {step === 2 && (
                <Button type="button" className="registration-back-button" disabled={loading} onClick={() => setStep(1)}>
                  Back
                </Button>
              )}
              <Button
                type="submit"
                disabled={loading || policyUnavailable || (step === 1 && usernameStatus.kind !== 'available')}
                style={{
                  width: step === 1 ? '100%' : undefined,
                  flex: step === 2 ? 1 : undefined,
                  marginTop: 6,
                  padding: '13px 18px',
                  fontSize: '15px',
                  fontWeight: 650,
                  borderRadius: '12px',
                  cornerShape: 'squircle',
                }}
              >
                {loading ? 'Creating account…' : step === 1 ? 'Continue →' : 'Create account'}
              </Button>
            </div>
          </form>

          <div className="auth-card-footer">
            Already have an account?{' '}
            <Link to={`/login?redirect=${encodeURIComponent(redirectTo)}`} className="auth-action-link">Sign in</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
