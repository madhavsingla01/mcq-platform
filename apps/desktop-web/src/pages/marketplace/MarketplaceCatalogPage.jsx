import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Store, PackageOpen, Plus } from 'lucide-react';
import MarketplaceCard from '../../components/marketplace/MarketplaceCard';
import MarketplaceNavigation from '../../components/marketplace/MarketplaceNavigation.jsx';
import CategoryTabs from '../../components/marketplace/CategoryTabs';
import MarketplaceFilter from '../../components/marketplace/MarketplaceFilter';
import MarketplaceSkeleton from '../../components/marketplace/MarketplaceSkeleton';
import marketplace from '../../services/marketplace.service';
import './MarketplaceCatalogPage.css';

export default function MarketplaceCatalogPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('latest');
  const [contentType, setContentType] = useState('');
  const [priceType, setPriceType] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [subject, setSubject] = useState('');
  const [debouncedSubject, setDebouncedSubject] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setDebouncedSubject(subject);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm, subject]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    marketplace.fetchCatalog({ q: debouncedSearch || undefined, sortBy, contentType,
      priceType, difficulty, subject: debouncedSubject, page }, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setListings(result?.data?.items || []);
        setPagination(result?.data?.pagination || null);
      }).catch(cause => {
        if (!controller.signal.aborted) setError(cause.message || 'The marketplace could not load. Try again.');
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [debouncedSearch, sortBy, contentType, priceType, difficulty, debouncedSubject, page, refresh]);

  const hasFilters = Boolean(searchTerm || contentType || priceType || difficulty || subject);
  const reset = () => {
    setSearchTerm(''); setContentType(''); setPriceType(''); setDifficulty(''); setSubject(''); setPage(1);
  };
  const update = setter => value => { setter(value); setPage(1); };

  return <div className="marketplace-catalog-page">
    <aside className="marketplace-catalog-rail" aria-label="Marketplace controls">
      <MarketplaceNavigation />
      <CategoryTabs selectedCategory={contentType} onSelectCategory={update(setContentType)} />
    </aside>
    <div className="marketplace-catalog-content">
    <header className="marketplace-catalog-header">
      <div className="marketplace-catalog-brand">
        <div className="marketplace-catalog-icon"><Store size={23} aria-hidden="true" /></div>
        <div><h1>Study resources</h1><p>Find quizzes, documents and resources for your next study session.</p></div>
      </div>
    </header>
    <div className="marketplace-catalog-controls">
      <MarketplaceFilter searchTerm={searchTerm} onSearchChange={update(setSearchTerm)}
        sortBy={sortBy} onSortChange={update(setSortBy)} priceType={priceType} onPriceTypeChange={update(setPriceType)}
        difficulty={difficulty} onDifficultyChange={update(setDifficulty)} subject={subject} onSubjectChange={update(setSubject)} />
    </div>
    <section className="marketplace-catalog-results" aria-labelledby="marketplace-resources-title" aria-busy={loading}>
      <div className="marketplace-catalog-results-heading"><h2 id="marketplace-resources-title">Resources</h2>
        {hasFilters && <button type="button" onClick={reset}>Clear filters</button>}
      </div>
      {error ? <div className="marketplace-catalog-error" role="alert"><p>{error}</p>
        <button type="button" onClick={() => setRefresh(value => value + 1)}>Try again</button></div>
        : loading ? <><span role="status" className="marketplace-catalog-sr-only">Loading resources…</span><MarketplaceSkeleton count={8} /></>
          : listings.length ? <div className="marketplace-catalog-grid">{listings.map(listing =>
            <MarketplaceCard key={listing.listingId || listing._id || listing.id} listing={listing} />)}</div>
            : <div className="marketplace-catalog-empty">
              <div><PackageOpen size={27} aria-hidden="true" /></div>
              <h3>{hasFilters ? 'No matching resources' : 'No listings yet'}</h3>
              <p>{hasFilters ? 'Try another search or clear your filters.' : 'Published marketplace resources will appear here.'}</p>
              {hasFilters ? <button type="button" onClick={reset}>Clear filters</button> :
                <Link to="/marketplace/manage/new"><Plus size={16} aria-hidden="true" /> Create first listing</Link>}
            </div>}
      {!loading && !error && pagination && pagination.totalPages > 1 && <nav className="marketplace-catalog-pagination" aria-label="Marketplace pages">
        <button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span role="status">Page {page} of {pagination.totalPages}</span>
        <button type="button" disabled={!pagination.hasNext} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>}
    </section>
    </div>
  </div>;
}
