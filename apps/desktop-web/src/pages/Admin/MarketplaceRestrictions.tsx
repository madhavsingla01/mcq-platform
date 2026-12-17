import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { MarketplaceRestrictionResponse, MarketplaceRestrictionsResponse, type MarketplaceRestrictionItem } from '../../../../../contracts/v1/marketplace.js';
import api from '../../api/axios';
import SmallPopup from '../../components/ui/SmallPopup';

type Action = 'suspend' | 'takedown' | 'reinstate';
const titles: Record<Action, string> = { suspend: 'Suspend sales', takedown: 'Take down resource', reinstate: 'Reinstate listing' };
function failure(error: unknown) {
  return isAxiosError(error) && typeof error.response?.data?.message === 'string' ? error.response.data.message : 'Marketplace restrictions could not load. Try again.';
}
export default function MarketplaceRestrictions({ initialQuery = '' }: { initialQuery?: string }) {
  const [items, setItems] = useState<MarketplaceRestrictionItem[]>([]), [page, setPage] = useState(1), [hasNext, setHasNext] = useState(false);
  const [query, setQuery] = useState(initialQuery), [search, setSearch] = useState(initialQuery), [restrictedOnly, setRestrictedOnly] = useState(!initialQuery);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [refresh, setRefresh] = useState(0), [notice, setNotice] = useState('');
  const [selection, setSelection] = useState<{ listing: MarketplaceRestrictionItem; action: Action }>();
  const [reason, setReason] = useState(''), [category, setCategory] = useState<'policy' | 'copyright' | 'security'>('policy');
  const [busy, setBusy] = useState(false), [decisionError, setDecisionError] = useState(''), [reasonError, setReasonError] = useState(false);
  const field = useRef<HTMLTextAreaElement | null>(null), id = useId();
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    void api.get<unknown>('/marketplace/moderation/listings', { params: { page, q: search, state: restrictedOnly ? 'restricted' : 'all' }, signal: controller.signal })
      .then(result => { if (controller.signal.aborted) return; const data = MarketplaceRestrictionsResponse.parse(result.data).data;
        setItems(data.items); setHasNext(data.pagination.hasNext); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(failure(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, search, restrictedOnly, refresh]);
  const open = (listing: MarketplaceRestrictionItem, action: Action) => {
    setSelection({ listing, action }); setReason(''); setCategory('policy'); setDecisionError(''); setReasonError(false);
  };
  const decide = async () => {
    if (!selection) return;
    if (!reason.trim()) { setReasonError(true); setDecisionError('Explain the decision before continuing.'); field.current?.focus(); return; }
    setBusy(true); setDecisionError('');
    try {
      const result = await api.post<unknown>(`/marketplace/moderation/listings/${selection.listing.listingId}`, {
        action: selection.action, reason: reason.trim(), category, expectedVersion: selection.listing.version,
      });
      MarketplaceRestrictionResponse.parse(result.data);
      setNotice(selection.action === 'suspend' ? 'Sales suspended. Existing buyers retain access.' : selection.action === 'takedown'
        ? 'Resource taken down. Buyer access is blocked; licenses and source content are retained.' : 'Restriction lifted. Existing license and publication rules still apply.');
      setSelection(undefined); setRefresh(value => value + 1);
    } catch (cause: unknown) { setDecisionError(failure(cause)); }
    finally { setBusy(false); }
  };
  return <section aria-label="Marketplace restrictions">
    <h2>Suspensions and takedowns</h2>
    <p>Suspension stops discovery and new acquisitions. A takedown also blocks licensed resource access. Reinstatement preserves publication state and never restores refunded, expired, or revoked licenses.</p>
    <form className="admin-marketplace-search" aria-label="Find listings to moderate" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); setPage(1); }}>
      <label htmlFor={id + '-search'}>Listing title or ID</label><input id={id + '-search'} name="q" type="search" maxLength={200} value={query} onChange={event => setQuery(event.target.value)} />
      <label><input type="checkbox" checked={restrictedOnly} onChange={event => { setRestrictedOnly(event.target.checked); setPage(1); }} /> Restricted only</label>
      <button type="submit">Find listings</button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry restrictions</button></div>}
    {loading ? <p role="status">Loading restrictions…</p> : !error && <>
      {items.length ? <ul>{items.map(listing => <li key={listing.listingId}><div><h3>{listing.title}</h3>
        <p>{listing.status.replaceAll('_', ' ')} · {listing.restriction?.state.replaceAll('_', ' ') || 'Unrestricted'}</p>
        {listing.restriction && <p>{listing.restriction.reason}</p>}</div>
        <div className="admin-marketplace-restriction-actions">
          {(!listing.restriction || listing.restriction.state === 'none') && <button type="button" onClick={() => open(listing, 'suspend')}>Suspend sales</button>}
          {listing.restriction?.state !== 'taken_down' && <button type="button" onClick={() => open(listing, 'takedown')}>Take down resource</button>}
          {listing.restriction && listing.restriction.state !== 'none' && <button type="button" onClick={() => open(listing, 'reinstate')}>Reinstate listing</button>}
        </div></li>)}</ul> : <p>No listings match these filters.</p>}
      <nav aria-label="Restriction pages"><button type="button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {page}</span><button type="button" disabled={!hasNext} onClick={() => setPage(value => value + 1)}>Next</button></nav>
    </>}
    <SmallPopup isOpen={Boolean(selection)} title={selection ? titles[selection.action] : 'Marketplace restriction'}
      description={selection?.listing.title || ''} busy={busy} onClose={() => setSelection(undefined)} className="admin-marketplace-review"
      actions={<><button type="button" ref={element => { element?.setAttribute('autofocus', ''); }} disabled={busy} onClick={() => setSelection(undefined)}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void decide()}>{selection ? titles[selection.action] : 'Confirm'}</button></>}>
      <p>{selection?.action === 'suspend' ? 'New purchases and claims stop. Existing buyers keep access.' : selection?.action === 'takedown'
        ? 'Existing buyers will also lose access until this restriction is lifted. Source files, quizzes, orders and licenses are preserved.'
        : 'This lifts the administrative restriction. It does not publish a draft or reactivate revoked, expired or refunded licenses.'}</p>
      <fieldset disabled={busy}><legend>Decision category</legend>{(['policy', 'copyright', 'security'] as const).map(value => <label key={value}>
        <input type="radio" name={id + '-category'} value={value} checked={category === value} onChange={() => setCategory(value)} /> {value === 'policy' ? 'Policy' : value === 'copyright' ? 'Copyright' : 'Security'}
      </label>)}</fieldset>
      <label htmlFor={id + '-reason'}>Reason (required)</label><p id={id + '-hint'}>Sent privately to the creator and retained in the audit log. Up to 500 characters.</p>
      <textarea id={id + '-reason'} name="reason" required maxLength={500} ref={field} value={reason} disabled={busy} aria-invalid={reasonError}
        aria-describedby={id + '-hint' + (reasonError ? ' ' + id + '-error' : '')} onChange={event => { setReason(event.target.value); setReasonError(false); setDecisionError(''); }} />
      {decisionError && <p role="alert" id={id + '-error'}>{decisionError}</p>}
    </SmallPopup>
  </section>;
}
