import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Link, useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { AdminSessionResponse, type AdminSession } from '../../../../../contracts/v1/admin.js';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';

export const AccessContext = createContext<AdminSession | null>(null);
export function useAdminPermissions() { return useContext(AccessContext)?.permissions || []; }

export default function AdminAccess({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuthStore();
  const identity: unknown = user;
  const actorId = identity && typeof identity === 'object' && '_id' in identity && typeof identity._id === 'string' ? identity._id
    : identity && typeof identity === 'object' && 'id' in identity && typeof identity.id === 'string' ? identity.id : '';
  const location = useLocation();
  const [session, setSession] = useState<AdminSession>();
  const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (isLoading || !isAuthenticated || !actorId) return;
    const controller = new AbortController();
    setState('loading'); setSession(undefined);
    void api.get<unknown>('/admin/session', { signal: controller.signal }).then(response => {
      const result = AdminSessionResponse.parse(response.data).data;
      if (result.actorId !== actorId) throw new Error('Administrative identity mismatch');
      if (!controller.signal.aborted) { setSession(result); setState('ready'); }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState(isAxiosError(error) && [401,403].includes(error.response?.status || 0) ? 'denied' : 'error');
    });
    return () => controller.abort();
  }, [actorId, isAuthenticated, isLoading, retry]);
  if (!isLoading && !isAuthenticated) return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (state === 'denied') {
    return (
      <section className="admin-access-state" style={{ padding: '48px 24px', textAlign: 'center', maxWidth: '520px', margin: '60px auto' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, marginBottom: '16px', color: 'var(--color-text-primary, #ffffff)' }}>Administrative Access Denied</h1>
        <p style={{ color: 'var(--color-text-secondary, #94a3b8)', marginBottom: '24px', lineHeight: '1.6', fontSize: '15px' }}>
          Your current session does not possess active administrative privileges. If your account was recently promoted to administrator, please sign out and sign back in to refresh your administrative credentials.
        </p>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setRetry(v => v + 1)} style={{ padding: '8px 16px', cursor: 'pointer', borderRadius: '4px' }}>
            Retry Access Check
          </button>
          <Link to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} style={{ padding: '8px 16px', textDecoration: 'none', background: '#ff4500', color: '#fff', borderRadius: '4px' }}>
            Sign In with Admin Account
          </Link>
          <Link to="/dashboard" style={{ padding: '8px 16px', color: 'var(--color-text-muted, #64748b)', textDecoration: 'none' }}>
            Return to Dashboard
          </Link>
        </div>
      </section>
    );
  }
  if (!isLoading && !actorId) return <Navigate to="/dashboard" replace />;
  if (state === 'error') return <section className="admin-access-state"><h1>Control Center unavailable</h1>
    <p>Your permissions could not be verified.</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry access check</button>
    <Link to="/dashboard">Return to dashboard</Link></section>;
  if (isLoading || state === 'loading' || !session || session.actorId !== actorId) return <p role="status">Verifying administrative access…</p>;
  const requirements: Record<string, string[]> = { users: ['manage_users'], content: ['manage_content'], reports: ['manage_reports'],
    'audit-logs': ['view_audit_logs'], system: ['system_health'], marketplace: ['manage_content','manage_users','manage_reports','restrict_content','view_audit_logs'],
    'theme-manager': ['manage_settings'], 'seller-applications': ['manage_users'] };
  const allowed = session.permissions.includes('*') || !(requirements[location.pathname.split('/')[2] || ''] || []).length ||
    (requirements[location.pathname.split('/')[2] || ''] || []).some(permission => session.permissions.includes(permission));
  return <AccessContext.Provider value={session}>{allowed ? children : <section className="admin-access-state">
    <h1>Access restricted</h1><p>Your administrative role does not include this area.</p><Link to="/admin">Control Center overview</Link>
  </section>}</AccessContext.Provider>;
}
