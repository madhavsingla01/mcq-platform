import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { MarketplacePurchaseVersionResponse, type MarketplacePurchaseVersion } from '../../../../../contracts/v1/marketplace-version';
import api from '../../api/axios';
import SmallPopup from '../ui/SmallPopup';
import './PurchaseTermsButton.css';

export default function PurchaseTermsButton({ listingId, versionId, title }: { listingId: string; versionId?: string | null; title?: string }) {
  const [open, setOpen] = useState(false), [version, setVersion] = useState<MarketplacePurchaseVersion | null>(null);
  const [error, setError] = useState(''), [loading, setLoading] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    setVersion(null); setError('');
    if (!open || !versionId) return;
    const controller = new AbortController(); setLoading(true);
    void api.get<unknown>(`/marketplace/listings/${encodeURIComponent(listingId)}/purchase-versions/${encodeURIComponent(versionId)}`, { signal: controller.signal, skipAuthRefresh: true })
      .then(response => {
        const value = MarketplacePurchaseVersionResponse.parse(response.data).data.version;
        if (value.versionId !== versionId || value.snapshot.listingId !== listingId) throw new Error('Purchase terms mismatch');
        if (!controller.signal.aborted) setVersion(value);
      }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(isAxiosError(cause) && typeof cause.response?.data?.message === 'string'
        ? cause.response.data.message : 'Purchase terms could not be confirmed. Try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, listingId, versionId, retry]);
  if (!versionId) return null;
  const current = version?.versionId === versionId && version.snapshot.listingId === listingId ? version : null;
  return <><button type="button" className="marketplace-terms-trigger" aria-label={`Purchase terms for ${title || 'this resource'}`} onClick={() => setOpen(true)}>Purchase terms</button>
    <SmallPopup isOpen={open} onClose={() => setOpen(false)} title="Recorded purchase terms" className="marketplace-purchase-terms"
      description="Price and license terms recorded for this acquisition."
      actions={<button type="button" autoFocus onClick={() => setOpen(false)}>Close</button>}>
      {loading ? <p>Loading purchase terms…</p> : error ? <div role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry purchase terms</button></div> : current && <>
        <h3>{current.snapshot.title}</h3><p>{current.snapshot.description}</p><dl>
          <div><dt>Recorded price</dt><dd>{current.snapshot.amountMinor === 0 ? 'Free' : new Intl.NumberFormat(undefined, { style: 'currency', currency: current.snapshot.currency }).format(current.snapshot.amountMinor / 100)}</dd></div>
          <div><dt>License</dt><dd>{current.snapshot.licenseType.replaceAll('_', ' ')}</dd></div>
          <div><dt>Original file downloads</dt><dd>{current.snapshot.allowDownload ? 'Permitted' : 'Not permitted'}</dd></div>
          <div><dt>Reuse</dt><dd>{current.snapshot.allowReuse ? 'Permitted' : 'Not permitted'}</dd></div>
          <div><dt>Included resources</dt><dd>{current.snapshot.contents.length}</dd></div>
          <div><dt>Recorded</dt><dd><time dateTime={current.createdAt}>{new Date(current.createdAt).toLocaleString()}</time></dd></div>
        </dl>
      </>}
    </SmallPopup></>;
}
