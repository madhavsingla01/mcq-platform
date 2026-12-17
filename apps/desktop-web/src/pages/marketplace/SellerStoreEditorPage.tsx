import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { SellerStoreFields, type SellerStoreData, type StoreFields } from '../../../../../contracts/v1/seller-store';
import MarketplaceNavigation from '../../components/marketplace/MarketplaceNavigation';
import SellerWorkspaceSession from '../../components/marketplace/SellerWorkspaceSession';
import SellerApprovalGate from '../../components/marketplace/SellerApprovalGate';
import FileUploadPopup from '../../components/upload/FileUploadPopup';
import { MediaService } from '../../services/media.service';
import { sellerCenterApi, sellerFailure } from '../../services/seller-center.service';
import './SellerCenter.css';

const empty: StoreFields = { name: '', description: '', logoAssetId: null, bannerAssetId: null, categories: [], featuredListingIds: [],
  supportEmail: null, supportUrl: null, policies: { about: '', refunds: '', support: '' }, isPublished: false };
export default function SellerStoreEditorPage() {
  return <SellerWorkspaceSession><SellerApprovalGate><SellerStoreEditor /></SellerApprovalGate></SellerWorkspaceSession>;
}
function SellerStoreEditor() {
  const [saved, setSaved] = useState<SellerStoreData | null>(null), [fields, setFields] = useState<StoreFields>(empty), [categories, setCategories] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [refresh, setRefresh] = useState(0);
  const [options, setOptions] = useState<{ listingId: string; title: string }[]>([]), [page, setPage] = useState(1), [hasNext, setHasNext] = useState(false), [optionsLoading, setOptionsLoading] = useState(false);
  const action = useRef<AbortController | null>(null), mounted = useRef(true), errors = useRef<HTMLDivElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; action.current?.abort(); }; }, []);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    void sellerCenterApi.store(controller.signal).then(data => { if (!controller.signal.aborted) {
      setSaved(data); const value = data.store?.fields || { ...empty, name: data.reservation.name }; setFields(value); setCategories(value.categories.join(', '));
    } }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(sellerFailure(cause)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => {
    if (!saved) return;
    const controller = new AbortController(); setOptionsLoading(true);
    void sellerCenterApi.featuredOptions(page, controller.signal).then(data => { if (!controller.signal.aborted) { setOptions(data.items); setHasNext(data.hasNext); } })
      .catch(() => { if (!controller.signal.aborted) setError('Featured products could not load. Your current selections are retained.'); })
      .finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [Boolean(saved), page]);
  function change<K extends keyof StoreFields>(key: K, value: StoreFields[K]) { setFields(current => ({ ...current, [key]: value })); setNotice(''); setError(''); }
  async function upload(file: File, target: 'logoAssetId' | 'bannerAssetId') {
    if (busy) return; const controller = new AbortController(); action.current = controller; setBusy(true); setError('');
    try { const asset = await MediaService.uploadImage(file, 'marketplace-cover', undefined, controller.signal); if (mounted.current && !controller.signal.aborted) { change(target, asset.id); setNotice('Image uploaded. Save your store to attach it.'); } }
    catch (cause: unknown) { if (mounted.current && !controller.signal.aborted) setError(sellerFailure(cause)); }
    finally { if (mounted.current && !controller.signal.aborted) setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!saved || busy || !saved.canManage) return;
    const result = SellerStoreFields.safeParse({ ...fields, categories: categories.split(',').map(value => value.trim()).filter(Boolean) });
    if (!result.success) { setError(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('. ')); requestAnimationFrame(() => errors.current?.focus()); return; }
    const controller = new AbortController(); action.current = controller; setBusy(true); setError(''); setNotice('');
    try {
      const data = await sellerCenterApi.saveStore(saved.store?.version ?? 0, result.data, controller.signal);
      if (controller.signal.aborted) return; setSaved(data); if (data.store) { setFields(data.store.fields); setCategories(data.store.fields.categories.join(', ')); }
      setNotice('Store profile saved.');
    } catch (cause: unknown) { if (!controller.signal.aborted) { setError(sellerFailure(cause)); requestAnimationFrame(() => errors.current?.focus()); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <div className="seller-workspace"><MarketplaceNavigation /><header className="seller-workspace-header"><div><p className="seller-eyebrow">STORE MANAGEMENT</p><h1>Your storefront</h1><p>These details are public when your store is published. Keep identity and banking information in verification.</p></div><Link to="/marketplace/seller">Seller Center</Link></header>
    <div ref={errors} tabIndex={-1} role={error ? 'alert' : undefined} hidden={!error} className="seller-panel"><p>{error}</p><button type="button" disabled={busy} onClick={() => setRefresh(value => value + 1)}>Reload saved store</button><Link to="/marketplace/seller/register">Seller registration</Link></div>
    {loading ? <p role="status">Loading store profile…</p> : saved && <form action="/api/v1/marketplace/seller/store" method="post" onSubmit={save} aria-labelledby="store-profile-heading" className="seller-store-form">
      <section className="seller-panel"><h2 id="store-profile-heading">Store identity</h2><p>Reserved store URL: /marketplace/stores/{saved.reservation.slug}</p>
        {!saved.canManage && <p>Store editing is unavailable while your account is {saved.accountState.toLowerCase()}. You can still review your saved information.</p>}
        <fieldset disabled={busy || !saved.canManage}><legend>Public profile</legend><label htmlFor="store-name">Store name (required)</label><input id="store-name" name="name" required minLength={2} maxLength={80} value={fields.name} onChange={event => change('name', event.target.value)} />
          <label htmlFor="store-description">Description (required to publish)</label><textarea id="store-description" name="description" required={fields.isPublished} maxLength={2000} value={fields.description} onChange={event => change('description', event.target.value)} />
          <label htmlFor="store-categories">Categories (optional, separated by commas)</label><input id="store-categories" name="categories" maxLength={510} value={categories} onChange={event => { setCategories(event.target.value); setError(''); }} />
          {(['logoAssetId', 'bannerAssetId'] as const).map(key => <div key={key} className="seller-store-image"><span>{key === 'logoAssetId' ? 'Store logo' : 'Store banner'} (optional)</span>
            {fields[key] && <><img src={`/api/v1/media/assets/${fields[key]}/thumbnail`} alt={key === 'logoAssetId' ? 'Current store logo' : 'Current store banner'} /><button type="button" onClick={() => change(key, null)}>Remove image</button></>}
            <FileUploadPopup title={`Upload store ${key === 'logoAssetId' ? 'logo' : 'banner'}`}
              description="Choose a PNG, JPEG, or WebP image." accept="image/png,image/jpeg,image/webp" disabled={busy || !saved.canManage}
              onFilesSelected={(files: File[]) => { const file = files[0]; if (file) void upload(file, key); }}>
              {({ open }: { open: () => void }) => <button type="button" onClick={open} disabled={busy || !saved.canManage}>
                Upload {key === 'logoAssetId' ? 'logo' : 'banner'}
              </button>}
            </FileUploadPopup>
          </div>)}
        </fieldset>
      </section>
      <section className="seller-panel"><h2>Contact and policies</h2><fieldset disabled={busy || !saved.canManage}><legend>Public customer information</legend>
        <label htmlFor="store-support-email">Public support email (optional)</label><input id="store-support-email" name="supportEmail" type="email" maxLength={254} value={fields.supportEmail || ''} onChange={event => change('supportEmail', event.target.value || null)} />
        <label htmlFor="store-support-url">HTTPS support website (optional)</label><input id="store-support-url" name="supportUrl" type="url" maxLength={500} value={fields.supportUrl || ''} onChange={event => change('supportUrl', event.target.value || null)} />
        {(['about', 'refunds', 'support'] as const).map(key => <div key={key}><label htmlFor={`store-policy-${key}`}>{key === 'about' ? 'General store policy' : key === 'refunds' ? 'Refund policy' : 'Support policy'}</label>
          <textarea id={`store-policy-${key}`} name={`policy-${key}`} required={fields.isPublished && key !== 'about'} maxLength={2000} value={fields.policies[key]} onChange={event => change('policies', { ...fields.policies, [key]: event.target.value })} /></div>)}
        <p>Publishing requires a description, refund policy and support policy. Your policies remain subject to the marketplace agreement and applicable requirements.</p>
      </fieldset></section>
      <section className="seller-panel"><h2>Featured products</h2><p>Choose up to 12 of your published products. Draft, restricted and other sellers’ products cannot be featured.</p>
        <fieldset disabled={busy || !saved.canManage}><legend>Product selections</legend>{fields.featuredListingIds.filter(id => !options.some(option => option.listingId === id)).map(id => <label className="seller-checkbox" key={id}><input type="checkbox" name="featuredListingIds" checked onChange={() => change('featuredListingIds', fields.featuredListingIds.filter(value => value !== id))} /><span>Selected product {id}</span></label>)}
          {optionsLoading ? <p role="status">Loading products…</p> : options.length ? options.map(option => <label className="seller-checkbox" key={option.listingId}><input type="checkbox" name="featuredListingIds" value={option.listingId} checked={fields.featuredListingIds.includes(option.listingId)}
            onChange={event => change('featuredListingIds', event.target.checked ? [...fields.featuredListingIds, option.listingId] : fields.featuredListingIds.filter(value => value !== option.listingId))} /><span>{option.title}</span></label>) : <p>No published products on this page.</p>}
        </fieldset><nav aria-label="Featured product pages"><button type="button" disabled={page === 1 || optionsLoading || busy} onClick={() => setPage(value => value - 1)}>Previous products</button><button type="button" disabled={!hasNext || optionsLoading || busy} onClick={() => setPage(value => value + 1)}>Next products</button></nav>
      </section>
      <section className="seller-panel"><h2>Publish your store</h2><label className="seller-checkbox"><input type="checkbox" name="isPublished" checked={fields.isPublished} disabled={busy || !saved.canManage} onChange={event => change('isPublished', event.target.checked)} /><span>Make this store public</span></label>
        <p>Public access also follows account approval, restrictions and your profile privacy settings. Hiding your store does not remove past purchases.</p><button className="seller-primary-button" type="submit" disabled={busy || !saved.canManage}>{busy ? 'Saving…' : 'Save store profile'}</button>
        {saved.store?.fields.isPublished && <Link to={`/marketplace/stores/${saved.reservation.slug}`}>Open storefront</Link>}<p role="status" aria-live="polite">{notice}</p>
      </section>
    </form>}
  </div>;
}
