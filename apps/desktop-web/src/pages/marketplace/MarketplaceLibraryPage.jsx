import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import marketplaceService from '../../services/marketplace.service';
import MarketplaceNavigation from '../../components/marketplace/MarketplaceNavigation.jsx';
import FilterSelect from '../../components/ui/FilterSelect';
import { useAuthStore } from '../../store/authStore';
import PurchaseTermsButton from '../../components/marketplace/PurchaseTermsButton';

export default function MarketplaceLibraryPage() {
  const accountId = useAuthStore(state => state.user?._id ?? state.user?.id ?? null);
  return <MarketplaceLibrary key={accountId ?? 'guest'} />;
}

function MarketplaceLibrary() {
  const [entitlements, setEntitlements] = useState([]);
  const [orders, setOrders] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [receiptError, setReceiptError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalPages: 0, hasNext: false });
  const [refresh, setRefresh] = useState(0);
  const receiptRequest = useRef(null);

  useEffect(() => () => receiptRequest.current?.abort(), []);

  const loadReceipt = async orderId => {
    receiptRequest.current?.abort();
    const controller = new AbortController();
    receiptRequest.current = controller;
    setReceiptError(''); setReceipt(null);
    try {
      const result = await marketplaceService.receipt(orderId, { signal: controller.signal });
      if (!controller.signal.aborted) setReceipt(result);
    } catch {
      if (!controller.signal.aborted) setReceiptError('Receipt is unavailable. Please try again.');
    }
  };

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const loadEntitlements = async () => {
      setIsLoading(true);
      setError('');
      try {
        const res = await marketplaceService.getUserEntitlements({ status: status === 'all' ? undefined : status, page, limit: 20 },
          { signal: controller.signal });
        if (isMounted) {
          setEntitlements(res?.data?.entitlements || []);
          setPagination(res?.data?.pagination || { totalPages: 0, hasNext: false });
        }
      } catch (cause) {
        if (isMounted) setError(cause.message || 'Your library could not load. Try again.');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    loadEntitlements();
    return () => { isMounted = false; controller.abort(); };
  }, [status, page, refresh]);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true); setHistoryError('');
    marketplaceService.purchaseHistory({ signal: controller.signal }).then(history => { if (!controller.signal.aborted) setOrders(history); })
      .catch(() => { if (!controller.signal.aborted) setHistoryError('Purchase history could not load. Try again.'); })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  return (
    <div
      className="marketplace-library-page"
      style={{
        maxWidth: '1200px',
        margin: '0 auto',
        padding: '24px 20px 60px',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      <MarketplaceNavigation />
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-container, 14px)',
              backgroundColor: 'rgba(255, 69, 0, 0.15)',
              color: 'var(--accent-primary, #FF4500)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <BookOpen size={22} strokeWidth={2.2} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: 'var(--color-text)', letterSpacing: '-0.02em' }}>
              Marketplace Library
            </h1>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text-secondary, #a1a1aa)' }}>
              Quizzes, study decks, and bundles you own or claimed
            </p>
          </div>
        </div>

        <Link
          to="/marketplace"
          className="interactive-tap"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            color: 'var(--color-text-secondary)',
            textDecoration: 'none',
            fontSize: '14px',
            touchAction: 'manipulation',
          }}
        >
          <ArrowLeft size={16} />
          Back to Catalog
        </Link>
      </div>

      <WorkspaceSidebarSection title="Access" order={20}><FilterSelect label="Library access" value={status} onChange={value => { setStatus(value); setPage(1); }}
        options={[{ value: 'active', label: 'Active' }, { value: 'all', label: 'All licenses' },
          { value: 'expired', label: 'Expired' }, { value: 'revoked', label: 'Revoked' }]} /></WorkspaceSidebarSection>
      {error && <div><p role="alert">{error}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Try again</button></div>}
      {/* Content */}
      {isLoading ? (
        <div role="status" style={{ color: 'var(--color-text-muted)', padding: '40px 0' }}>Loading your library...</div>
      ) : error ? null : entitlements.length > 0 ? (
        <div
          className="marketplace-library-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
          style={{ gap: '24px' }}
        >
          {entitlements.map((item) => (
            <div
              key={item.entitlementId || item._id}
              style={{
                backgroundColor: 'rgba(18, 18, 20, 0.75)',
                borderRadius: 'var(--radius-card, 20px)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: 'var(--material-card-shadow)',
                backdropFilter: 'var(--material-blur)',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: item.status === 'active' ? '#22c55e' : 'var(--color-text-secondary)', fontSize: '13px', fontWeight: 600 }}>
                <CheckCircle2 size={16} />
                <span>{item.status === 'active' ? 'Active license' : item.status === 'revoked' ? 'Revoked license' : 'Expired license'}</span>
              </div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--color-text)' }}>
                {item.listing?.title || 'Unavailable resource'}
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                License: {item.licenseType || 'single_user'}
              </p>
              <div style={{ marginTop: 'auto', paddingTop: '8px' }}>
                <PurchaseTermsButton listingId={item.listingId} versionId={item.purchaseVersionId} title={item.listing?.title} />
                {item.status === 'active' && item.listing && item.availability !== 'taken_down' ? <Link
                  to={`/marketplace/${item.listingId}`}
                  className="interactive-tap"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: 'var(--accent-primary, #FF4500)',
                    textDecoration: 'none',
                    fontSize: '13px',
                    fontWeight: 600,
                    touchAction: 'manipulation',
                  }}
                >
                  Open resource <ArrowRight size={14} />
                </Link> : <span>{item.availability === 'taken_down' ? 'Resource taken down for review. Your license is retained.' : `Access ${item.status === 'active' ? 'unavailable' : item.status}.`}</span>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          style={{
            padding: '60px 20px',
            textAlign: 'center',
            backgroundColor: 'rgba(18, 18, 20, 0.75)',
            borderRadius: 'var(--radius-card, 20px)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: 'var(--material-card-shadow)',
            backdropFilter: 'var(--material-blur)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-text-muted)',
            }}
          >
            <BookOpen size={24} />
          </div>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--color-text)' }}>
            No resources in this selection
          </h3>
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--color-text-secondary)', maxWidth: '360px' }}>
            {status === 'active' ? 'Claim or purchase a resource to add an active license to your library.' : 'No licenses match this access filter.'}
          </p>
          <Link
            to="/marketplace"
            className="interactive-tap"
            style={{
              marginTop: '8px',
              padding: '10px 18px',
              borderRadius: 'var(--radius-control, 8px)',
              backgroundColor: 'var(--accent-primary, #FF4500)',
              color: 'var(--color-text)',
              fontSize: '13px',
              fontWeight: 600,
              textDecoration: 'none',
              touchAction: 'manipulation',
            }}
          >
            Explore Marketplace
          </Link>
        </div>
      )}
      {!error && pagination.totalPages > 1 && <nav aria-label="Library pages">
        <button type="button" disabled={isLoading || page === 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {page} of {pagination.totalPages}</span>
        <button type="button" disabled={isLoading || !pagination.hasNext} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>}
      <section aria-labelledby="purchase-history-heading">
        <h2 id="purchase-history-heading">Purchase history</h2>
        {historyError && <div><p role="alert">{historyError}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Retry purchase history</button></div>}
        {historyLoading ? <p role="status">Loading purchase history…</p> : historyError ? null : !orders.length ? <p>No paid orders yet.</p> : <ul>{orders.map(order => <li key={order.orderId}>
          <strong>{order.title}</strong> · {order.status} · {order.currency} {(order.amountMinor / 100).toFixed(2)}
          {order.receiptUrl && <button type="button" onClick={() => loadReceipt(order.orderId)}>View receipt</button>}
        </li>)}</ul>}
        {receiptError && <p role="alert">{receiptError}</p>}
        {receipt && <section aria-label="Order receipt" className="marketplace-library-receipt">
          <h3>Receipt {receipt.receiptNumber}</h3>
          <p>{receipt.listing} · {receipt.status}</p>
          <p>Subtotal: {receipt.currency} {(receipt.subtotalMinor / 100).toFixed(2)} · Tax: {receipt.currency} {(receipt.taxMinor / 100).toFixed(2)} · Total: {receipt.currency} {(receipt.totalMinor / 100).toFixed(2)}</p>
          <button type="button" onClick={() => setReceipt(null)}>Close receipt</button>
        </section>}
      </section>
    </div>
  );
}
