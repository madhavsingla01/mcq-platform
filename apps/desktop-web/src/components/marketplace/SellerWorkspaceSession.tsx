import { Fragment, type ReactNode } from 'react';
import { useAuthStore } from '../../store/authStore';

/** Discard private form, upload and report state when the authenticated account changes. */
export default function SellerWorkspaceSession({ children }: { children: ReactNode }) {
  const { user, isLoading, isAuthenticated } = useAuthStore();
  const identity: unknown = user;
  const actorId = identity && typeof identity === 'object' && '_id' in identity && typeof identity._id === 'string' ? identity._id
    : identity && typeof identity === 'object' && 'id' in identity && typeof identity.id === 'string' ? identity.id : '';
  if (isLoading || !isAuthenticated || !actorId) return <p role="status">Verifying your seller session…</p>;
  return <Fragment key={actorId}>{children}</Fragment>;
}
