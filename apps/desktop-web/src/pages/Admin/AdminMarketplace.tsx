import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { MarketplaceReviewQueueResponse, MarketplaceReviewDetailsResponse, MarketplaceReviewDecisionResponse,
  MarketplaceVerificationQueueResponse, MarketplaceVerificationDecisionResponse, type MarketplaceReview, type MarketplaceReviewListing as Listing } from '../../../../../contracts/v1/marketplace.js';
import api from '../../api/axios';
import SmallPopup from '../../components/ui/SmallPopup';
import MarketplaceDocumentViewer from '../../components/marketplace/MarketplaceDocumentViewer';
import { useAdminPermissions } from './AdminAccess';
import './AdminMarketplace.css';
import MarketplaceRestrictions from './MarketplaceRestrictions';
import MarketplaceReports from './MarketplaceReports';

type Organization = { userId: string; displayName: string; organizationName: string; status: 'pending'; version: number };
function failure(error: unknown): string {
  return isAxiosError(error) && typeof error.response?.data?.message === 'string' ? error.response.data.message
    : 'The moderation request could not be completed. Try again.';
}

export default function AdminMarketplace() {
  const permissions = useAdminPermissions();
  const can = (permission: string) => permissions.includes('*') || permissions.includes(permission);
  const canReview = can('manage_content'), canVerify = can('manage_users'), canRestrict = can('restrict_content'), canReport = can('manage_reports');
  const [section, setSection] = useState<'listings' | 'organizations' | 'restrictions' | 'reports'>(canReport && new URLSearchParams(window.location.search).get('tab') === 'reports' ? 'reports'
    : canReview ? 'listings' : canVerify ? 'organizations' : canRestrict ? 'restrictions' : 'reports');
  const [restrictionQuery, setRestrictionQuery] = useState('');
  const [items, setItems] = useState<Listing[]>([]), [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const [review, setReview] = useState<MarketplaceReview>(), [organization, setOrganization] = useState<Organization>();
  const [busy, setBusy] = useState(false), [opening, setOpening] = useState(''), [notes, setNotes] = useState('');
  const [decisionError, setDecisionError] = useState(''), [notice, setNotice] = useState('');
  const [notesError, setNotesError] = useState(false);
  const notesField = useRef<HTMLTextAreaElement | null>(null);
  const detailRequest = useRef<AbortController | undefined>(undefined);
  const notesId = useId();
  useEffect(() => () => detailRequest.current?.abort(), []);
  useEffect(() => {
    if (section === 'reports' || section === 'restrictions' || section === 'listings' && !canReview || section === 'organizations' && !canVerify) { setLoading(false); setError(''); return; }
    const controller = new AbortController();
    setLoading(true); setError(''); setItems([]); setOrganizations([]);
    void api.get<unknown>(section === 'listings' ? '/marketplace/review/queue' : '/marketplace/review/sellers', { signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        if (section === 'listings') setItems(MarketplaceReviewQueueResponse.parse(response.data).data.items);
        else setOrganizations(MarketplaceVerificationQueueResponse.parse(response.data).data.profiles);
      }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(failure(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [section, refresh, canReview, canVerify]);
  const openReview = async (id: string) => {
    detailRequest.current?.abort();
    const controller = new AbortController(); detailRequest.current = controller;
    setOpening(id); setError(''); setNotes(''); setDecisionError(''); setNotesError(false);
    try {
      const result = await api.get<unknown>(`/marketplace/review/${id}`, { signal: controller.signal });
      if (!controller.signal.aborted) setReview(MarketplaceReviewDetailsResponse.parse(result.data).data.listing);
    } catch (cause: unknown) { if (!controller.signal.aborted) setError(failure(cause)); }
    finally { if (!controller.signal.aborted) setOpening(''); }
  };
  const decide = async (decision: 'approve' | 'reject' | 'verify' | 'request_verification') => {
    if (!review && !organization) return;
    if (decision === 'request_verification' && !notes.trim()) {
      setNotesError(true); setDecisionError('Explain which verification the creator needs to provide.'); notesField.current?.focus(); return;
    }
    setBusy(true); setDecisionError(''); setNotice('');
    try {
      if (review) {
        const result = await api.post<unknown>(`/marketplace/review/${review.listingId}`, { decision, notes, expectedVersion: review.version });
        MarketplaceReviewDecisionResponse.parse(result.data);
        setNotice(decision === 'approve' ? 'Listing approved and published.' : decision === 'request_verification'
          ? 'Verification requested. The listing is back in the creator’s drafts.' : 'Listing rejected. The creator can revise it.');
      } else if (organization) {
        const result = await api.post<unknown>(`/marketplace/review/sellers/${organization.userId}`, { decision, notes, expectedVersion: organization.version });
        MarketplaceVerificationDecisionResponse.parse(result.data);
        setNotice(decision === 'verify' ? 'Organization verified.' : 'Organization verification rejected.');
      }
      setReview(undefined); setOrganization(undefined); setRefresh(value => value + 1);
    } catch (cause: unknown) { setDecisionError(failure(cause)); }
    finally { setBusy(false); }
  };
  if (!canReview && !canVerify && !canRestrict && !canReport) return <section className="admin-marketplace"><h1>Marketplace moderation</h1>
    <p>Your role does not include listing review or seller verification.</p></section>;
  return <section className="admin-marketplace">
    <header><div><h1>Marketplace moderation</h1><p>Review submitted resources and verify organizations.</p></div>
      <button type="button" disabled={loading || busy} onClick={() => setRefresh(value => value + 1)}>Refresh queue</button></header>
    <nav aria-label="Marketplace moderation queues">
      {canReview && <button type="button" aria-pressed={section === 'listings'} onClick={() => setSection('listings')}>Listing review</button>}
      {canVerify && <button type="button" aria-pressed={section === 'organizations'} onClick={() => setSection('organizations')}>Organization verification</button>}
      {canRestrict && <button type="button" aria-pressed={section === 'restrictions'} onClick={() => setSection('restrictions')}>Suspensions and takedowns</button>}
      {canReport && <button type="button" aria-pressed={section === 'reports'} onClick={() => setSection('reports')}>Complaints and appeals</button>}
    </nav>
    {notice && <p role="status">{notice}</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry queue</button></div>}
    {section === 'reports' && canReport ? <MarketplaceReports key={refresh} onRestrict={canRestrict ? listingId => { setRestrictionQuery(listingId); setSection('restrictions'); } : undefined} />
      : section === 'restrictions' && canRestrict ? <MarketplaceRestrictions key={refresh} initialQuery={restrictionQuery} /> : loading ? <p role="status">Loading moderation queue…</p> : !error && (section === 'listings' ? <>
      <p>Oldest submissions first. Up to 50 at a time; review a submission to bring the next into the queue.</p>
      {items.length ? <ul>{items.map(item => <li key={item.listingId}><div><h2>{item.title}</h2>
        <p>{item.category || 'General'} · {item.contents.length} {item.contents.length === 1 ? 'resource' : 'resources'} · {item.currency} {item.price.toFixed(2)} · Revision {item.currentRevision || 0}</p></div>
        <button type="button" disabled={Boolean(opening)} onClick={() => void openReview(item.listingId)}>{opening === item.listingId ? 'Opening…' : 'Review listing'}</button>
      </li>)}</ul> : <p>No listings awaiting review.</p>}
    </> : <>
      <p>Oldest requests first. Up to 100 organizations at a time.</p>
      {organizations.length ? <ul>{organizations.map(item => <li key={item.userId}><div><h2>{item.organizationName}</h2><p>{item.displayName}</p></div>
        <button type="button" onClick={() => { setOrganization(item); setNotes(''); setDecisionError(''); setNotesError(false); }}>Review organization</button></li>)}</ul>
        : <p>No organizations awaiting verification.</p>}
    </>)}
    <SmallPopup isOpen={Boolean(review || organization)} title={review?.title || organization?.organizationName || 'Review'}
      description={review ? 'Review the submitted metadata and public samples. Approval publishes this revision.' : 'Verify the organization using your approved review process before accepting this request.'}
      busy={busy} onClose={() => { setReview(undefined); setOrganization(undefined); }} className="admin-marketplace-review"
      actions={<><button type="button" ref={element => { element?.setAttribute('autofocus', ''); }} disabled={busy} onClick={() => { setReview(undefined); setOrganization(undefined); }}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void decide('reject')}>Reject</button>
        {review && <button type="button" disabled={busy} onClick={() => void decide('request_verification')}>Request verification</button>}
        <button type="button" disabled={busy} onClick={() => void decide(review ? 'approve' : 'verify')}>{review ? 'Approve and publish' : 'Verify organization'}</button></>}>
      {review && <><p>{review.description}</p><dl><dt>Price</dt><dd>{review.currency} {review.price.toFixed(2)}</dd>
        <dt>License</dt><dd>{review.licenseType || 'single_user'}</dd><dt>Downloads</dt><dd>{review.allowDownload ? 'Permitted' : 'Disabled'}</dd>
        <dt>Reuse</dt><dd>{review.allowReuse ? 'Permitted' : 'Disabled'}</dd></dl>
        {review.verificationResponse && <section aria-label="Creator verification response"><h3>Creator verification response</h3><p>{review.verificationResponse}</p></section>}
        <h3>Public previews</h3>{review.previews.length ? review.previews.map((item, index) => <MarketplaceDocumentViewer key={index} item={item} label={`Resource ${index + 1} preview`} />)
          : <p>No public samples supplied.</p>}</>}
      {organization && <p>Submitted by {organization.displayName}. Verification is a reviewer decision; this screen does not automatically verify identity documents.</p>}
      <label htmlFor={notesId}>Review notes (optional)</label><p id={notesId + '-hint'}>Notes are sent privately to the creator. Required when requesting verification: explain what they need to provide.</p>
      <textarea id={notesId} ref={notesField} maxLength={500} value={notes} disabled={busy} aria-invalid={notesError}
        aria-describedby={notesId + '-hint' + (notesError ? ' ' + notesId + '-error' : '')}
        onChange={event => { setNotes(event.target.value); if (notesError) { setNotesError(false); setDecisionError(''); } }} />
      {decisionError && <p id={notesId + '-error'} role="alert">{decisionError}</p>}
    </SmallPopup>
  </section>;
}
