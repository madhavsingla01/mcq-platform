import { useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { Button, Input } from '../../components/ui';
import { useAuthStore } from '../../store/authStore';
import { authRedirect } from '../../utils/authRedirect';
import './Login.css';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, sessionNotice } = useAuthStore();

  const redirectTo = authRedirect(searchParams.get('redirect'));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password) return setError('Please enter both email and password');
    setError('');
    setLoading(true);
    try {
      const result = await login(email, password);
      if (result.data?.data?.user?.accountStatus === 'pending_verification') {
        navigate(`/verify-email?redirect=${encodeURIComponent(redirectTo)}`, { replace: true });
      } else {
        navigate(redirectTo);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-standalone-wrapper">
      <div className="auth-card-container">
        <div className="auth-standalone-card">
          {(error || sessionNotice) && <div className="auth-card-error" role="alert">{error || sessionNotice}</div>}

          <form onSubmit={handleSubmit} className="auth-card-form">
            <Input
              label="Email Address or Username"
              name="username"
              type="text"
              className="auth-input"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
            />

            <Input
              label="Password"
              name="password"
              type="password"
              className="auth-input"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />

            <Button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                marginTop: 6,
                padding: '13px 18px',
                fontSize: '15px',
                fontWeight: 650,
                borderRadius: '12px',
                cornerShape: 'squircle',
              }}
            >
              {loading ? 'Signing in...' : 'Log in'}
            </Button>
          </form>

          <div className="auth-card-footer">
            <Link to="/password-recovery" className="auth-action-link">Forgot password?</Link>
            <Link to="/register" className="auth-action-link">
              Create account
            </Link>
          </div>
        </div>
      </div>

    </div>
  );
}
