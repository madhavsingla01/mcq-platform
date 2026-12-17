import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Store, ArrowUpRight, Package, ShoppingBag, Users, ShieldCheck } from 'lucide-react';
import { isAxiosError } from 'axios';
import type { SellerCenterData } from '../../../../../contracts/v1/seller-store';
import MarketplaceNavigation from '../../components/marketplace/MarketplaceNavigation';
import SellerWorkspaceSession from '../../components/marketplace/SellerWorkspaceSession';
import SellerApprovalGate from '../../components/marketplace/SellerApprovalGate';
import { sellerCenterApi, sellerFailure } from '../../services/seller-center.service';
import './SellerCenter.css';

const actionCopy: Record<SellerCenterData['requiredActions'][number], { label: string; path: string }> = {
  ACCOUNT_RESTRICTED: { label: 'Review your account feedback', path: '/marketplace/seller/register' },
  ORGANIZATION_VERIFICATION_REQUIRED: { label: 'Complete organization verification', path: '/marketplace/manage' },
  CREATE_STORE: { label: 'Create your store', path: '/marketplace/seller/store' }, STORE_UNPUBLISHED: { label: 'Finish your store profile', path: '/marketplace/seller/store' },
  LISTINGS_NEED_CHANGES: { label: 'Review listings that need changes', path: '/marketplace/manage' },
  PAYOUT_CONNECTION_REQUIRED: { label: 'Review verification and payout requirements', path: '/marketplace/seller/register' },
};
function money(minor: number, currency: string) { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100); }
export default function SellerCenterPage() {
  return <SellerWorkspaceSession><SellerApprovalGate><SellerCenter /></SellerApprovalGate></SellerWorkspaceSession>;
}
function SellerCenter() {
  const [data, setData] = useState<SellerCenterData | null>(null), [days, setDays] = useState(28), [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [approvalRequired, setApprovalRequired] = useState(false);
  useEffect(() => {
    const controller = new AbortController(), end = new Date(), start = new Date(end);
    start.setUTCDate(start.getUTCDate() - days + 1); setLoading(true); setError(''); setApprovalRequired(false);
    void sellerCenterApi.overview(start.toISOString().slice(0, 10), end.toISOString().slice(0, 10), controller.signal).then(value => {
      if (!controller.signal.aborted) setData(value);
    }).catch((cause: unknown) => { if (!controller.signal.aborted) { setError(sellerFailure(cause)); setApprovalRequired(isAxiosError(cause) && cause.response?.status === 403); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [days, refresh]);
  return <div className="seller-workspace"><MarketplaceNavigation />
    <header className="seller-workspace-header"><div><p className="seller-eyebrow">SELLER CENTER</p><h1>{data?.store?.name || 'Your seller workspace'}</h1><p>Manage your store, products and performance.</p></div>
      <Link className="seller-primary-link" to={data?.canSell ? '/marketplace/manage/new' : '/marketplace/seller/register'}>{data?.canSell ? 'List product' : 'Review seller requirements'} <ArrowUpRight size={18} aria-hidden="true" /></Link></header>
    <div className="seller-workspace-tools"><label htmlFor="seller-center-period">Reporting period</label><select id="seller-center-period" name="period" value={days} onChange={event => setDays(Number(event.target.value))}>
      <option value={7}>Last 7 days</option><option value={28}>Last 28 days</option><option value={90}>Last 90 days</option></select>
      <button type="button" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button></div>
    {error && <section className="seller-panel" role="alert"><h2>{approvalRequired ? 'Seller approval required' : 'Workspace unavailable'}</h2><p>{error}</p>
      {approvalRequired && <Link to="/marketplace/seller/register">Continue seller registration</Link>}</section>}
    {loading ? <p role="status">Loading seller performance…</p> : !error && data && <>
      <p className="seller-summary-line"><ShieldCheck size={16} aria-hidden="true" /> Seller account: {data.accountState.toLowerCase()} · {data.range.from} to {data.range.to} (UTC)</p>
      <div className="seller-bento-metrics">
        <article className="seller-panel"><Package aria-hidden="true" /><h2>Published products</h2><strong>{data.listings.published}</strong><p>All current listings</p></article>
        <article className="seller-panel"><ShoppingBag aria-hidden="true" /><h2>Orders</h2><strong>{data.orders.total}</strong><p>Created during this period</p></article>
        <article className="seller-panel"><Users aria-hidden="true" /><h2>Resource visits</h2><strong>{data.conversion.visits}</strong><p>{data.conversion.converted} attributed acquisitions</p></article>
        <article className="seller-panel"><Store aria-hidden="true" /><h2>Product conversion</h2><strong>{data.conversion.visits ? (100 * data.conversion.converted / data.conversion.visits).toFixed(1) : '0'}%</strong><p>Free claims and verified test purchases</p></article>
      </div>
      <div className="seller-bento-content"><section className="seller-panel seller-actions"><h2>Next actions</h2><ul>{data.requiredActions.map(action => <li key={action}><Link to={actionCopy[action].path}>{actionCopy[action].label}<ArrowUpRight size={16} aria-hidden="true" /></Link></li>)}</ul></section>
        <section className="seller-panel"><h2>Your store</h2><p>{data.store?.isPublished ? 'Your store is published. Public access follows your account and privacy status.' : 'Prepare your storefront and public policies before publishing.'}</p>
          <Link to="/marketplace/seller/store">Edit store profile</Link>{data.store?.isPublished && <Link to={`/marketplace/stores/${data.store.slug}`}>Open storefront</Link>}</section>
        <section className="seller-panel"><h2>Product pipeline</h2><dl className="seller-definition-list">{Object.entries(data.listings).map(([status, count]) => <div key={status}><dt>{status.replaceAll('_', ' ')}</dt><dd>{count}</dd></div>)}</dl><Link to="/marketplace/manage">Manage listings</Link></section>
        <section className="seller-panel"><h2>Sales and refunds</h2><p>Verified sandbox activity. These figures are not a bank or payout balance.</p>
          {data.finance.currencies.length ? data.finance.currencies.map(row => <dl className="seller-definition-list" key={row.currency}><div><dt>{row.currency} gross sales</dt><dd>{money(row.grossSalesMinor, row.currency)}</dd></div><div><dt>Confirmed full refunds</dt><dd>{money(row.fullRefundsMinor, row.currency)}</dd></div></dl>) : <p>No verified test sales in this period.</p>}
          <p>Net earnings and pending payouts are unavailable until accounting and provider settlement are connected.</p></section>
        <section className="seller-panel"><h2>Customer experience</h2><dl className="seller-definition-list"><div><dt>Refunded orders</dt><dd>{data.orders.refunded}</dd></div><div><dt>Disputed orders</dt><dd>{data.orders.disputed}</dd></div><div><dt>Chargebacks</dt><dd>{data.orders.chargeback}</dd></div></dl><p>Verified customer ratings will appear when the review system is available.</p></section>
      </div>
    </>}
  </div>;
}
