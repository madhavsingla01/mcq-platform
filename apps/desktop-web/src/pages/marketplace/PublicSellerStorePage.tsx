import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck } from 'lucide-react';
import { MarketplaceCatalogResponse } from '../../../../../contracts/v1/marketplace';
import type { PublicSellerStoreData } from '../../../../../contracts/v1/seller-store';
import { usePageSearch } from '../../components/search/PageSearchContext';
import MarketplaceCard from '../../components/marketplace/MarketplaceCard';
import { sellerCenterApi, sellerFailure } from '../../services/seller-center.service';
import api from '../../api/axios';
import './SellerCenter.css';

type Product = ReturnType<typeof MarketplaceCatalogResponse.parse>['data']['items'][number];
export default function PublicSellerStorePage() {
  const { slug = '' } = useParams<{ slug: string }>(), { query } = usePageSearch();
  const [store, setStore] = useState<PublicSellerStoreData | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const [featured, setFeatured] = useState<Product[]>([]), [products, setProducts] = useState<Product[]>([]), [page, setPage] = useState(1), [hasNext, setHasNext] = useState(false), [productsLoading, setProductsLoading] = useState(false), [productsError, setProductsError] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setStore(null); setFeatured([]); setPage(1);
    void Promise.all([sellerCenterApi.publicStore(slug, controller.signal), sellerCenterApi.publicFeatured(slug, controller.signal)]).then(([profile, highlights]) => {
      if (!controller.signal.aborted) { setStore(profile); setFeatured(highlights); }
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(sellerFailure(cause)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [slug, refresh]);
  useEffect(() => { setPage(1); }, [query]);
  useEffect(() => {
    if (!store) return;
    const controller = new AbortController(); setProductsLoading(true); setProductsError(''); setProducts([]);
    void api.get<unknown>('/marketplace/catalog', { params: { sellerId: store.sellerId, page, limit: 12, q: query || undefined }, signal: controller.signal, skipAuthRefresh: true }).then(response => {
      if (controller.signal.aborted) return;
      const data = MarketplaceCatalogResponse.parse(response.data).data; setProducts(data.items); setHasNext(data.pagination.hasNext);
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setProductsError(sellerFailure(cause)); }).finally(() => { if (!controller.signal.aborted) setProductsLoading(false); });
    return () => controller.abort();
  }, [store?.sellerId, page, query, refresh]);
  return <main className="seller-workspace seller-public-store" aria-labelledby="public-store-name"><nav aria-label="QuizFocus marketplace"><Link to="/marketplace">Browse marketplace</Link><Link to="/marketplace/library">My library</Link></nav>
    {loading ? <p role="status">Loading store…</p> : error ? <section className="seller-panel" role="alert"><h1 id="public-store-name">Store unavailable</h1><p>{error}</p><button type="button" onClick={() => setRefresh(value => value + 1)}>Try again</button></section> : store && <>
      {store.bannerUrl && <img className="seller-store-banner" src={store.bannerUrl} alt="" />}
      <header className="seller-store-brand">{store.logoUrl && <img src={store.logoUrl} alt="" width={88} height={88} />}<div><p className="seller-eyebrow">QUIZFOCUS STORE</p><h1 id="public-store-name">{store.name}</h1><p className="seller-summary-line"><BadgeCheck size={18} aria-hidden="true" /> Approved seller</p></div></header>
      <p className="seller-store-description">{store.description}</p>{store.categories.length > 0 && <p>{store.categories.join(' · ')}</p>}
      {!query && featured.length > 0 && <section aria-labelledby="store-featured-heading"><h2 id="store-featured-heading">Featured resources</h2><div className="seller-store-products">{featured.map(listing => <MarketplaceCard key={listing.listingId} listing={listing} onClaim={undefined} onClick={undefined} />)}</div></section>}
      <section aria-labelledby="store-products-heading"><h2 id="store-products-heading">{query ? 'Matching resources' : 'All resources'}</h2>
        {productsError ? <p role="alert">{productsError}</p> : productsLoading ? <p role="status">Loading resources…</p> : products.length ? <div className="seller-store-products">{products.map(listing => <MarketplaceCard key={listing.listingId} listing={listing} onClaim={undefined} onClick={undefined} />)}</div> : <p>{query ? 'No resources match your search.' : 'This store has no published resources yet.'}</p>}
        <nav aria-label="Store resource pages"><button type="button" disabled={page === 1 || productsLoading} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page}</span><button type="button" disabled={!hasNext || productsLoading} onClick={() => setPage(value => value + 1)}>Next</button></nav>
      </section>
      <div className="seller-bento-content"><section className="seller-panel"><h2>Store policies</h2>{store.policies.about && <p>{store.policies.about}</p>}<h3>Refunds</h3><p>{store.policies.refunds}</p></section>
        <section className="seller-panel"><h2>Customer support</h2><p>{store.policies.support}</p>{store.supportEmail && <a href={`mailto:${store.supportEmail}`}>{store.supportEmail}</a>}{store.supportUrl && <a href={store.supportUrl} target="_blank" rel="noopener noreferrer nofollow">Support website</a>}</section></div>
    </>}
  </main>;
}
