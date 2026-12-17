import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSellerCapabilities } from './useSellerCapabilities';
import MarketplaceNavigation from './MarketplaceNavigation';

/** Only mount private reports/forms after approval is known; the API remains authoritative. */
export default function SellerApprovalGate({ children }: { children: ReactNode }) {
  const { capabilities, loading, error, reload } = useSellerCapabilities();
  if (!loading && !error && capabilities?.approved) return children;
  return <div className="seller-workspace"><MarketplaceNavigation />
    {loading ? <p role="status">Checking seller access…</p> : <section className="seller-panel">
      <h1>{error ? 'Seller access unavailable' : 'Complete your seller registration'}</h1>
      <p role={error ? 'alert' : undefined}>{error || 'Your Seller Center and storefront become available after independent approval. You can save and continue your registration now.'}</p>
      <Link to="/marketplace/seller/register">Continue seller registration</Link>
      <button type="button" onClick={reload}>Check seller access again</button>
    </section>}
  </div>;
}
