import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Store } from 'lucide-react';
import marketplace from '../../services/marketplace.service';
import MarketplaceCard from './MarketplaceCard';
import './CreatorShop.css';

export default function CreatorShop({ sellerId, isOwner }) {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => { setPage(1); }, [sellerId]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    marketplace.fetchCatalog({ sellerId, page, limit: 12 }, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setItems(result.data.items);
        setPagination(result.data.pagination);
      }).catch(cause => {
        if (!controller.signal.aborted) setError(cause.message || 'This shop could not load.');
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [sellerId, page, refresh]);

  return <section className="creator-shop" aria-labelledby="creator-shop-title">
    <div className="creator-shop-heading"><h2 id="creator-shop-title"><Store size={19} aria-hidden="true" /> {isOwner ? 'My Shop' : 'Shop'}</h2>
      {isOwner && <div><Link to="/marketplace/manage">Manage listings</Link>
        <Link to="/marketplace/manage/new" className="creator-shop-add"><Plus size={15} aria-hidden="true" /> Add Product</Link></div>}
    </div>
    {loading ? <p role="status">Loading shop…</p> : error ? <div role="alert"><p>{error}</p>
      <button type="button" onClick={() => setRefresh(value => value + 1)}>Try again</button></div>
      : items.length ? <div className="creator-shop-grid">{items.map(item => <MarketplaceCard key={item.listingId} listing={item} />)}</div>
        : <p className="creator-shop-empty">{isOwner ? 'Your published products will appear here. Add a product to get started.' : 'No published products yet.'}</p>}
    {!loading && !error && pagination?.totalPages > 1 && <nav aria-label="Shop pages">
      <button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
      <span>Page {page} of {pagination.totalPages}</span>
      <button type="button" disabled={!pagination.hasNext} onClick={() => setPage(value => value + 1)}>Next</button>
    </nav>}
  </section>;
}
