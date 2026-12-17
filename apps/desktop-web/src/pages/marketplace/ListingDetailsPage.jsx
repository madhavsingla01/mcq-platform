import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Star, ShieldCheck, HelpCircle, Share2 } from 'lucide-react';
import marketplaceService from '../../services/marketplace.service';
import MarketplaceCard from '../../components/marketplace/MarketplaceCard';
import MarketplaceDocumentViewer from '../../components/marketplace/MarketplaceDocumentViewer';
import LicensedSpreadsheetViewer from '../../components/marketplace/LicensedSpreadsheetViewer';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import './ListingDetailsPage.css';
import MarketplaceComplaint from '../../components/marketplace/MarketplaceComplaint';
import ShareModal from '../../components/social/ShareModal';
import PurchaseTermsButton from '../../components/marketplace/PurchaseTermsButton';

export default function ListingDetailsPage() {
  const { listingId } = useParams();
  const accountId = useAuthStore(state => state.user?._id ?? state.user?.id ?? null);
  return <ListingDetails key={`${accountId ?? 'guest'}:${listingId}`} listingId={listingId} signedIn={Boolean(accountId)} />;
}

function ListingDetails({ listingId, signedIn }) {
  const [searchParams] = useSearchParams();
  const [listing, setListing] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [related, setRelated] = useState([]);
  const [access, setAccess] = useState({ state: 'signed_out', canView: false, canDownload: false });
  const [resources, setResources] = useState([]);
  const [personalized, setPersonalized] = useState(null);
  const [notice, setNotice] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [documentUrl, setDocumentUrl] = useState('');
  const [spreadsheet, setSpreadsheet] = useState('');
  const [textDocument, setTextDocument] = useState(null);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [paymentFinished, setPaymentFinished] = useState(false);
  const checkoutReturned = searchParams.get('checkout') === 'success';
  const checkoutOrder = searchParams.get('order');
  const manualPayment = useRef(null);
  const activeAction = useRef(null);
  const previewHeading = useRef(null);
  useEffect(() => () => activeAction.current?.abort(), []);

  const beginAction = () => {
    activeAction.current?.abort();
    const controller = new AbortController();
    activeAction.current = controller;
    setActionBusy(true); setNotice('');
    return controller.signal;
  };

  const verifyPayment = useCallback(async (signal) => {
    let orderId = checkoutOrder;
    if (!orderId || !/^[a-f\d]{24}$/i.test(orderId)) {
      const history = await marketplaceService.purchaseHistory({ signal });
      orderId = history.find(order => order.listingId === listingId && ['checkout_open', 'processing', 'completed', 'refund_pending'].includes(order.status))?.orderId;
    }
    if (!orderId) throw new Error('No matching checkout was found. Check My Library for your purchase history.');
    const order = await marketplaceService.reconcileMyOrder(orderId, listingId, { signal });
    if (signal.aborted) return true;
    const complete = ['completed', 'cancelled', 'refunded', 'disputed', 'chargeback'].includes(order.status);
    setNotice(order.status === 'completed' ? 'Payment verified. Checking your current license.' :
      complete ? `Order is ${order.status}. Access follows your current license.` : 'Payment is still pending server verification.');
    if (complete) { setPaymentFinished(true); setRefresh(value => value + 1); }
    return complete;
  }, [checkoutOrder, listingId]);

  useEffect(() => {
    setPaymentFinished(false);
    return () => manualPayment.current?.abort();
  }, [listingId, checkoutOrder]);

  useEffect(() => {
    if (!checkoutReturned || !signedIn || paymentFinished) return;
    const controller = new AbortController();
    let timer, attempts = 0;
    const check = async () => {
      try {
        if (await verifyPayment(controller.signal)) return;
      } catch (cause) {
        if (controller.signal.aborted) return;
        setNotice(cause.response?.data?.message || cause.message || 'Payment status could not be checked. Try again.');
        if (cause.response?.status === 404) { setPaymentFinished(true); return; }
      }
      if (!controller.signal.aborted && ++attempts < 6) timer = setTimeout(check, 10000);
    };
    timer = setTimeout(check, 1000);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [checkoutReturned, signedIn, verifyPayment, paymentFinished]);

  const checkPayment = async () => {
    const controller = new AbortController();
    manualPayment.current?.abort(); manualPayment.current = controller;
    setActionBusy(true); setNotice('');
    try { await verifyPayment(controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setNotice(cause.response?.data?.message || cause.message || 'Payment verification is unavailable. Try again.'); }
    finally { if (!controller.signal.aborted) setActionBusy(false); }
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const fetchDetails = async () => {
      activeAction.current?.abort();
      setActionBusy(false);
      setIsLoading(true);
      setError(null);
      setPreviewError('');
      setPersonalized(null);
      setShareOpen(false);
      setDocumentUrl(''); setSpreadsheet(''); setTextDocument(null); setResources([]);
      setAccess({ state: 'checking', canView: false, canDownload: false });
      try {
        const [config, data] = await Promise.all([
          marketplaceService.commerceConfig({ signal }).catch(() => null), marketplaceService.getListingDetails(listingId, { signal }),
        ]);
        if (signal.aborted) return;
        setCheckoutAvailable(config?.checkoutAvailable === true);
        setListing(data?.data?.listing || data?.listing || data?.data || data);
        try {
          const grant = await marketplaceService.getListingAccess(listingId, { signal });
          if (signal.aborted) return;
          setAccess(grant.access); setResources(grant.contents || []);
          setIsLoading(false);
          if (grant.access?.canView) {
            try {
              const previews = await marketplaceService.personalizedPreview(listingId, { signal });
              if (!signal.aborted) setPersonalized(previews);
            } catch (cause) {
              if (signal.aborted) return;
              if ([401, 403, 404].includes(cause.response?.status ?? cause.status)) {
                setAccess({ state: 'unavailable', canView: false, canDownload: false }); setResources([]);
              } else setPreviewError('The preview could not load. You can still open your licensed content.');
            }
          }
        } catch (cause) { if (!signal.aborted) setAccess({ state: cause.response?.status === 401 ? 'signed_out' : 'unavailable', canView: false, canDownload: false }); }
        if (signal.aborted) return;
        setIsLoading(false);
        const suggestions = await marketplaceService.getRelatedListings(listingId, { signal }).catch(() => []);
        if (!signal.aborted) setRelated(suggestions);
      } catch (err) {
        if (!signal.aborted) setError({ status: err.response?.status ?? err.status, message: err.message || 'Failed to load listing details' });
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    };

    if (listingId) {
      fetchDetails();
    }
    return () => controller.abort();
  }, [listingId, refresh]);

  useEffect(() => () => { if (documentUrl) URL.revokeObjectURL(documentUrl); }, [documentUrl]);
  const hasPreview = (personalized || listing?.previews)?.length > 0;
  useEffect(() => {
    const heading = previewHeading.current;
    if (!signedIn || isLoading || !hasPreview || listing?.listingId !== listingId ||
        !heading || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void marketplaceService.recordPreviewOpened(listingId).catch(() => {});
    });
    observer.observe(heading);
    return () => observer.disconnect();
  }, [hasPreview, isLoading, listing?.listingId, listingId, signedIn]);

  const claimFree = async () => {
    const signal = beginAction();
    try {
      const result = await marketplaceService.claimFreeListing(listingId, { signal });
      if (signal.aborted) return;
      setAccess(result.access);
      const grant = await marketplaceService.getListingAccess(listingId, { signal });
      if (signal.aborted) return;
      setResources(grant.contents || []);
      setNotice('Added to your library.'); setRefresh(value => value + 1);
    } catch (cause) { if (!signal.aborted) setNotice(cause.response?.data?.message || cause.message || 'Claim failed'); }
    finally { if (!signal.aborted) setActionBusy(false); }
  };

  const startPaidCheckout = async () => {
    const signal = beginAction();
    try {
      const checkout = await marketplaceService.startCheckout(listingId, { signal });
      if (signal.aborted) return;
      if (!/^https:\/\/checkout\.stripe\.com\//.test(checkout.checkoutUrl)) throw new Error('Invalid checkout destination');
      window.location.assign(checkout.checkoutUrl);
    } catch (cause) { if (!signal.aborted) { setNotice(cause.response?.data?.message || cause.message || 'Checkout could not start'); setActionBusy(false); } }
  };

  const openDocument = async (assetId, download = false, kind = 'pdf') => {
    const signal = beginAction();
    try {
      const grant = await marketplaceService.assetAccess(assetId, download, listingId, { signal });
      if (signal.aborted) return;
      const destination = new URL(grant.accessUrl, window.location.origin);
      if (destination.origin !== window.location.origin || destination.pathname !== `/api/v1/media/assets/${assetId}/content`) {
        throw new Error('Invalid resource access destination');
      }
      const response = await api.get(destination.pathname.replace(/^\/api\/v1/, '') + destination.search, { responseType: 'blob', signal });
      if (signal.aborted) return;
      if (!download && kind === 'json') {
        const text = await response.data.text();
        if (!signal.aborted) setTextDocument({ text, page: 0 });
        return;
      }
      const blobUrl = URL.createObjectURL(response.data);
      if (download) {
        const anchor = document.createElement('a'); anchor.href = blobUrl;
        anchor.download = 'quizfocus-resource'; anchor.click(); URL.revokeObjectURL(blobUrl);
      } else { setDocumentUrl(blobUrl); }
    } catch (cause) { if (!signal.aborted) setNotice(cause.response?.data?.message || cause.message || 'Resource unavailable'); }
    finally { if (!signal.aborted) setActionBusy(false); }
  };

  const isFree = listing?.isFree || listing?.price === 0 || listing?.price === '0.00' || listing?.price === '0';
  let displayPrice = 'Free';
  if (!isFree) try { displayPrice = new Intl.NumberFormat(undefined, { style: 'currency', currency: listing?.currency || 'USD' }).format(Number(listing?.price || 0)); }
  catch { displayPrice = `${listing?.currency || 'USD'} ${Number(listing?.price || 0).toFixed(2)}`; }

  if (isLoading) {
    return (
      <div
        style={{
          maxWidth: '900px',
          margin: '40px auto',
          padding: '0 20px',
          color: 'var(--color-text-secondary, #a1a1aa)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div
          style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            border: '2px solid rgba(255, 255, 255, 0.1)',
            borderTopColor: 'var(--accent-primary, #FF4500)',
            animation: 'spin 0.8s linear infinite',
          }}
        />
        <span>Loading listing details...</span>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div
        className="marketplace-detail-error"
        style={{
          maxWidth: '800px',
          margin: '40px auto',
          padding: '40px 24px',
          backgroundColor: 'rgba(18, 18, 20, 0.75)',
          borderRadius: 'var(--radius-card, 20px)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: 'var(--material-card-shadow)',
          backdropFilter: 'var(--material-blur)',
          textAlign: 'center',
        }}
      >
        <h2 style={{ color: '#f4f4f5', fontSize: '20px', marginBottom: '8px' }}>
          {error?.status === 404 || !error ? 'Listing Not Found' : 'Listing could not load'}
        </h2>
        <p role="alert" style={{ color: '#a1a1aa', fontSize: '14px', marginBottom: '20px' }}>
          {error?.message || 'The requested marketplace listing does not exist or has been removed.'}
        </p>
        {error && error.status !== 404 && <button type="button" onClick={() => setRefresh(value => value + 1)}>Try again</button>}
        <Link
          to="/marketplace"
          className="interactive-tap"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: 'var(--radius-control, 8px)',
            backgroundColor: 'var(--accent-primary, #FF4500)',
            color: '#ffffff',
            textDecoration: 'none',
            fontWeight: 600,
            fontSize: '14px',
            touchAction: 'manipulation',
          }}
        >
          <ArrowLeft size={16} />
          Back to Marketplace
        </Link>
      </div>
    );
  }

  return (
    <div
      className="listing-details-page"
      style={{
        maxWidth: '960px',
        margin: '0 auto',
        padding: '24px 20px 60px',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      {/* Back button */}
      <div>
        <Link
          to="/marketplace"
          className="interactive-tap"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            color: '#a1a1aa',
            textDecoration: 'none',
            fontSize: '14px',
            touchAction: 'manipulation',
          }}
        >
          <ArrowLeft size={16} />
          Back to Catalog
        </Link>
      </div>

      {/* Main card */}
      <div
        style={{
          backgroundColor: 'rgba(18, 18, 20, 0.75)',
          borderRadius: 'var(--radius-card, 20px)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: 'var(--material-card-shadow)',
          backdropFilter: 'var(--material-blur)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ padding: '32px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
            <div>
              <span
                style={{
                  display: 'inline-block',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  fontSize: '12px',
                  fontWeight: 600,
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  color: '#a1a1aa',
                  marginBottom: '10px',
                }}
              >
                {listing.category || 'Quiz'}
              </span>
              <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700, color: '#ffffff', letterSpacing: '-0.02em' }}>
                {listing.title}
              </h1>
            </div>

            <div
              style={{
                padding: '8px 18px',
                borderRadius: '9999px',
                fontSize: '18px',
                fontWeight: 700,
                backgroundColor: isFree ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255, 69, 0, 0.15)',
                color: isFree ? '#22c55e' : '#ff4500',
                border: isFree ? '1px solid rgba(34, 197, 94, 0.3)' : '1px solid rgba(255, 69, 0, 0.3)',
              }}
            >
              {displayPrice}
            </div>
          </div>

          <p style={{ margin: 0, fontSize: '15px', color: '#d4d4d8', lineHeight: '1.6' }}>
            {listing.description || 'No description provided for this listing.'}
          </p>

          {/* Metadata Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '20px',
              borderTop: '1px solid rgba(255, 255, 255, 0.06)',
              paddingTop: '16px',
            }}
          >
            <span style={{ fontSize: '14px', color: '#a1a1aa' }}>
              Creator: <strong style={{ color: '#f4f4f5' }}>{listing.author?.displayName || listing.authorName || 'Anonymous'}</strong>
            </span>

            {listing.rating !== undefined && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '14px', color: '#ffd60a' }}>
                <Star size={16} fill="#ffd60a" color="#ffd60a" />
                <span>{Number(listing.rating ?? 0).toFixed(1)}</span>
              </div>
            )}

            {listing.licenseType && (
              <span style={{ fontSize: '13px', color: '#a1a1aa' }}>
                License: <span style={{ textTransform: 'capitalize', color: '#f4f4f5' }}>{listing.licenseType.replace('_', ' ')}</span>
              </span>
            )}

            {listing.previewQuestionsCount !== undefined && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '13px', color: '#0a84ff' }}>
                <HelpCircle size={14} />
                <span>{listing.previewQuestionsCount} Preview Questions</span>
              </span>
            )}
          </div>

          <div className="marketplace-access-panel">
            <div className="marketplace-access-heading"><ShieldCheck size={18} aria-hidden="true" /> Access: {access.state.replaceAll('_', ' ')}</div>
            <p>{access.canView ? `Your ${access.licenseType || listing.licenseType || 'single_user'} license allows viewing${access.canDownload ? ' and downloading' : ''}.` :
              isFree ? 'Claim this free listing to open its content.' : 'Purchase this listing to open its content.'}</p>
            {access.state === 'claimable' && <button type="button" disabled={actionBusy} onClick={claimFree}>Claim free access</button>}
            {access.state === 'signed_out' && <Link to={`/login?redirect=${encodeURIComponent('/marketplace/' + listingId)}`}>Sign in to access</Link>}
            {access.state === 'unavailable' && <><p>Access could not be verified.</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry access check</button></>}
            {access.state === 'taken_down' && <p>This resource has been taken down for review. Existing licenses are retained; access remains blocked until reinstatement.</p>}
            {access.state === 'suspended' && <p>New claims and purchases are temporarily suspended.</p>}
            {access.state === 'purchase_required' && <button type="button" disabled={!checkoutAvailable || actionBusy} onClick={startPaidCheckout}>
              {checkoutAvailable ? 'Continue to Stripe test checkout' : 'Checkout needs Stripe test configuration'}</button>}
            {access.state === 'payment_pending' && <p>Payment is pending verification. Access appears after Stripe confirms it.</p>}
            {(access.state === 'payment_pending' || checkoutReturned && !access.canView) && <button type="button" disabled={actionBusy} onClick={checkPayment}>Check payment status</button>}
            {searchParams.get('checkout') === 'success' && !access.canView && <p>Checkout returned. Waiting for verified payment confirmation.</p>}
            {['revoked', 'expired'].includes(access.state) && <p>Access is {access.state}. Contact support if this seems incorrect.</p>}
            {notice && <p role="status">{notice}</p>}
          </div>
        </div>
      </div>
      <section className="marketplace-content-section" aria-labelledby="marketplace-contents-heading">
        <h2 id="marketplace-contents-heading">What is included</h2>
        <ul>{(listing.contents || []).map((item, index) => <li key={index}>
          <strong>{item.title || item.contentType}</strong>
          <span>{item.kind?.toUpperCase() || (item.contentType === 'quiz' ? 'MCQ' : 'Resource')}
            {item.pageCount ? ` · ${item.pageCount} pages` : ''}{item.sheetCount ? ` · ${item.sheetCount} sheets` : ''}
            {item.rowCount ? ` · ${item.rowCount} rows` : ''}{item.questionCount ? ` · ${item.questionCount} questions` : ''}
            {item.availableMedia ? ` · ${item.availableMedia} media items` : ''}</span>
        </li>)}</ul>
      </section>
      {previewError && <div role="alert"><p>{previewError}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry preview</button></div>}
      {hasPreview && <section className="marketplace-content-section" aria-labelledby="marketplace-preview-heading">
        <h2 ref={previewHeading} id="marketplace-preview-heading">Limited previews</h2>
        {(personalized || listing.previews).map((item, index) => <MarketplaceDocumentViewer key={index} item={item} label={`Resource ${index + 1} preview`} />)}
      </section>}
      <div className="marketplace-listing-actions">
        <PurchaseTermsButton listingId={listingId} versionId={access.purchaseVersionId} title={listing.title} />
        {listing.shareable === true && <button type="button" className="interactive-tap" onClick={() => setShareOpen(true)}>
          <Share2 size={16} />Share listing
        </button>}
        {signedIn && <MarketplaceComplaint listingId={listingId} title={listing.title} />}
      </div>
      {listing.shareable === true && <ShareModal isOpen={shareOpen} onClose={() => setShareOpen(false)} listing={listing} />}
      {access.canView && <section className="marketplace-content-section" aria-labelledby="marketplace-open-heading">
        <h2 id="marketplace-open-heading">Your content</h2>
        <ul>{resources.map((resource, index) => <li key={`${resource.contentType}:${resource.contentId}`}>
          <span>{listing.contents?.[index]?.title || `Resource ${index + 1}`}</span>
          {resource.contentType === 'quiz' ? <Link to={`/quiz/${resource.contentId}`}>Open quiz runner</Link> : <>
            {listing.contents?.[index]?.kind === 'pdf' && <button type="button" disabled={actionBusy} onClick={() => openDocument(resource.contentId)}>Open PDF</button>}
            {['xlsx', 'csv'].includes(listing.contents?.[index]?.kind) && <button type="button" disabled={actionBusy} onClick={() => setSpreadsheet(resource.contentId)}>Open spreadsheet</button>}
            {listing.contents?.[index]?.kind === 'json' && <button type="button" disabled={actionBusy} onClick={() => openDocument(resource.contentId, false, 'json')}>Open JSON document</button>}
            {access.canDownload && <button type="button" disabled={actionBusy} onClick={() => openDocument(resource.contentId, true)}>Download</button>}
          </>}
        </li>)}</ul>
        {actionBusy && <p role="status">Loading resource…</p>}
        {documentUrl && <div className="marketplace-full-document"><button type="button" onClick={() => setDocumentUrl('')}>Close document</button>
          <iframe title="Licensed document" src={documentUrl} loading="lazy" /></div>}
        {spreadsheet && <LicensedSpreadsheetViewer key={spreadsheet} assetId={spreadsheet} listingId={listingId} onClose={() => setSpreadsheet('')} />}
        {textDocument && <article className="marketplace-full-document" aria-label="Licensed JSON document">
          <h3>JSON document</h3><button type="button" onClick={() => setTextDocument(null)}>Close JSON document</button>
          <pre tabIndex={0} aria-label="Document text">{textDocument.text.slice(textDocument.page * 10000, (textDocument.page + 1) * 10000)}</pre>
          <nav aria-label="Document pages"><button type="button" disabled={textDocument.page === 0}
            onClick={() => setTextDocument(value => ({ ...value, page: value.page - 1 }))}>Previous text page</button>
            <span>Page {textDocument.page + 1} of {Math.max(1, Math.ceil(textDocument.text.length / 10000))}</span>
            <button type="button" disabled={(textDocument.page + 1) * 10000 >= textDocument.text.length}
              onClick={() => setTextDocument(value => ({ ...value, page: value.page + 1 }))}>Next text page</button></nav>
        </article>}
      </section>}
      {related.length > 0 && <section aria-label="Related listings"><h2>Related content</h2><div style={{ display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:16 }}>
        {related.map(item => <MarketplaceCard key={item.listingId} listing={item} />)}</div></section>}
    </div>
  );
}
