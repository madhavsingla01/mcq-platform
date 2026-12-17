import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import SmallPopup from '../ui/SmallPopup';
import { listingActions } from '../../services/listing-actions.service';
import './ListingOperations.css';

interface Listing { listingId: string; title: string; version: number; status: string; restriction?: { state: string } | null }
function failure(error: unknown) { return isAxiosError(error) && typeof error.response?.data?.message === 'string'
  ? error.response.data.message : 'The result could not be confirmed. Refresh the listings before trying again.'; }

export function DuplicateListingButton({ listing, disabled, onCreated, onBusy }: {
  listing: Listing; disabled: boolean; onCreated: (id: string) => void; onBusy: (value: boolean) => void;
}) {
  const [error, setError] = useState(''), [pending, setPending] = useState(false);
  const action = useRef<AbortController | null>(null), operation = useRef<{ revision: string; key: string } | null>(null);
  useEffect(() => () => action.current?.abort(), []);
  async function copy() {
    if (pending || disabled) return;
    const revision = `${listing.listingId}:${listing.version}`;
    if (operation.current?.revision !== revision) operation.current = { revision, key: crypto.randomUUID() };
    const controller = new AbortController(); action.current = controller; setPending(true); setError(''); onBusy(true);
    try {
      const result = await listingActions.duplicate(listing.listingId, listing.version, operation.current.key, controller.signal);
      if (!controller.signal.aborted) onCreated(result.listingId);
    } catch (cause: unknown) { if (!controller.signal.aborted) setError(failure(cause)); }
    finally { if (!controller.signal.aborted) { setPending(false); onBusy(false); } }
  }
  return <div className="marketplace-listing-operation"><button type="button" disabled={disabled || pending || !Number.isSafeInteger(listing.version)} onClick={() => void copy()}>
    {pending ? 'Duplicating…' : 'Duplicate draft'}</button>{error && <p role="alert">{error}</p>}</div>;
}

export function BatchArchiveListings({ listings, disabled, onComplete, onBusy }: {
  listings: readonly Listing[]; disabled: boolean; onComplete: () => void; onBusy: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false), [rows, setRows] = useState<readonly Listing[]>([]), [selected, setSelected] = useState<readonly string[]>([]);
  const [pending, setPending] = useState(false), [results, setResults] = useState<{ id: string; title: string; message: string }[]>([]);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);
  const eligible = listings.filter(row => row.status === 'published' && Number.isSafeInteger(row.version) && !['suspended', 'taken_down'].includes(row.restriction?.state || '')).slice(0, 25);
  function show() { setRows(eligible); setSelected([]); setResults([]); setOpen(true); }
  async function archive() {
    if (pending || !selected.length || results.length) return;
    const controller = new AbortController(); action.current = controller; setPending(true); onBusy(true);
    const outcomes: typeof results = []; let sessionLost = false;
    for (const row of rows.filter(value => selected.includes(value.listingId))) {
      if (controller.signal.aborted) return;
      let message = 'Not attempted because your session changed. Sign in and refresh your listings.';
      if (!sessionLost) {
        try { await listingActions.archive(row.listingId, row.version, controller.signal); message = 'Archived. Existing buyers retain access.'; }
        catch (cause: unknown) { if (controller.signal.aborted) return; message = failure(cause); sessionLost = isAxiosError(cause) && cause.response?.status === 401; }
      }
      if (controller.signal.aborted) return;
      outcomes.push({ id: row.listingId, title: row.title, message }); setResults([...outcomes]);
    }
    if (!controller.signal.aborted) { setPending(false); onBusy(false); onComplete(); }
  }
  return <><button type="button" disabled={disabled || !eligible.length} onClick={show}>Archive multiple</button>
    <SmallPopup isOpen={open} onClose={() => setOpen(false)} busy={pending} title="Archive published listings"
      description="Choose products from this page. Archiving stops new sales and preserves existing purchases."
      actions={<><button type="button" autoFocus disabled={pending} onClick={() => setOpen(false)}>{results.length ? 'Done' : 'Cancel'}</button>
        <button type="button" disabled={pending || !selected.length || results.length > 0} onClick={() => void archive()}>{pending ? 'Archiving…' : `Archive selected (${selected.length})`}</button></>}>
      {results.length ? <div role="status" aria-live="polite"><p>{pending ? 'Processing selected listings…' : 'Batch finished. Review each result before starting another batch.'}</p>
        <ul>{results.map(row => <li key={row.id}><strong>{row.title}</strong><p>{row.message}</p></li>)}</ul></div> :
        <fieldset className="marketplace-batch-options" disabled={pending}><legend>Published products on this page (up to 25)</legend>
          {rows.map(row => <label key={row.listingId}><input type="checkbox" name="archiveListingIds" value={row.listingId} checked={selected.includes(row.listingId)}
            onChange={event => setSelected(current => event.target.checked ? [...current, row.listingId] : current.filter(id => id !== row.listingId))} /><span>{row.title}</span></label>)}
        </fieldset>}
      <p>Each listing uses its displayed version and is updated separately. Failed or uncertain results are not retried automatically.</p>
    </SmallPopup></>;
}
