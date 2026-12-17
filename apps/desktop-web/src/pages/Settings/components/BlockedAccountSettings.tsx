import { useEffect, useRef, useState } from 'react';
import { ShieldOff } from 'lucide-react';
import { Button } from '../../../components/ui';
import { SocialService } from '../../../services/social.service';
import { SettingsRow, SettingsSection } from './SettingsSection';

interface BlockedAccount {
  _id: string;
  username: string;
  name: string;
}

function isBlockedAccount(value: unknown): value is BlockedAccount {
  return typeof value === 'object' && value !== null
    && '_id' in value && typeof value._id === 'string' && /^[\da-f]{24}$/i.test(value._id)
    && 'username' in value && typeof value.username === 'string'
    && 'name' in value && typeof value.name === 'string';
}

export function BlockedAccountSettings() {
  const [accounts, setAccounts] = useState<BlockedAccount[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [unblocking, setUnblocking] = useState<string>();
  const action = useRef<AbortController | null>(null);
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => () => action.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setLoading(true);
      setLoadError(false);
      try {
        const result: unknown = await SocialService.getBlockedUsers({ page }, { signal });
        if (signal.aborted) return;
        if (typeof result !== 'object' || result === null
          || !('users' in result) || !Array.isArray(result.users) || !result.users.every(isBlockedAccount)
          || !('pagination' in result) || typeof result.pagination !== 'object' || result.pagination === null
          || !('pages' in result.pagination) || typeof result.pagination.pages !== 'number'
          || !Number.isSafeInteger(result.pagination.pages) || result.pagination.pages < 1) {
          throw new Error('Invalid blocked account list');
        }
        if (page > result.pagination.pages) {
          setPage(result.pagination.pages);
          return;
        }
        setAccounts(result.users);
        setPages(result.pagination.pages);
        setLoading(false);
      } catch {
        if (signal.aborted) return;
        setLoadError(true);
        setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [page, reload]);

  async function unblock(account: BlockedAccount, button: HTMLButtonElement) {
    if (action.current || loading || loadError) return;
    const controller = new AbortController();
    action.current = controller;
    setUnblocking(account._id);
    setMessage('');
    setError('');
    try {
      await SocialService.unblockUser(account._id, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (document.activeElement === button) status.current?.focus();
      setMessage(`Unblocked @${account.username}.`);
      setAccounts(current => current.filter(entry => entry._id !== account._id));
      setLoading(true);
      setReload(current => current + 1);
    } catch {
      if (!controller.signal.aborted) setError(`Could not unblock @${account.username}. Try again.`);
    } finally {
      if (!controller.signal.aborted) {
        action.current = null;
        setUnblocking(undefined);
      }
    }
  }

  const busy = loading || Boolean(unblocking);
  function changePage(nextPage: number) {
    if (busy || loadError || nextPage < 1 || nextPage > pages) return;
    setLoading(true);
    setPage(nextPage);
  }

  return (
    <SettingsSection title="Blocked accounts" icon={ShieldOff}>
      <p ref={status} tabIndex={-1} role="status" className="settings-blocked-status">
        {message || (loading ? 'Loading blocked accounts…' : !loadError && accounts.length === 0 ? 'No blocked accounts.' : '')}
      </p>
      {(error || loadError) && <p role="alert" className="settings-blocked-status">
        {loadError ? 'Could not load blocked accounts.' : error}
      </p>}
      {loadError && <Button variant="secondary" size="sm" onClick={() => {
        status.current?.focus();
        setReload(current => current + 1);
      }}>Retry</Button>}
      {accounts.length > 0 && <ul role="list" className="settings-blocked-list">
        {accounts.map(account => <li key={account._id}>
          <SettingsRow title={account.name} description={`@${account.username}`}>
            <Button variant="secondary" size="sm" aria-label={`Unblock @${account.username}`}
              aria-disabled={busy || loadError} onClick={event => void unblock(account, event.currentTarget)}>
              {unblocking === account._id ? 'Unblocking…' : 'Unblock'}
            </Button>
          </SettingsRow>
        </li>)}
      </ul>}
      {pages > 1 && <div className="settings-blocked-pagination">
        <Button variant="secondary" size="sm" aria-disabled={busy || loadError || page === 1}
          onClick={() => changePage(page - 1)}>Previous</Button>
        <span>Page {page} of {pages}</span>
        <Button variant="secondary" size="sm" aria-disabled={busy || loadError || page === pages}
          onClick={() => changePage(page + 1)}>Next</Button>
      </div>}
    </SettingsSection>
  );
}
