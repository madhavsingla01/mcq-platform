import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import IconNavigation from '../../components/ui/IconNavigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Store, ArrowUpRight, ImagePlus, Eye, CheckCircle2, Circle, Layers, FileText, Plus,
  CreditCard, Info, UploadCloud, X, ChevronDown, Save, Send, Archive, Clock } from 'lucide-react';
import api from '../../api/axios';
import FileDropzone from '../../components/upload/FileDropzone';
import FileUploadPopup from '../../components/upload/FileUploadPopup';
import { MediaService } from '../../services/media.service';
import marketplace from '../../services/marketplace.service';
import MarketplaceNavigation from '../../components/marketplace/MarketplaceNavigation.jsx';
import { listingViews, listingViewForPath, listingPageFromSearch, editListingPath, listingManagementPath } from '../../components/marketplace/marketplaceManageRoutes';
import SmallPopup from '../../components/ui/SmallPopup';
import MarketplaceCreatorCases from '../../components/marketplace/MarketplaceCreatorCases';
import { useAuthStore } from '../../store/authStore';
import { useSellerCapabilities } from '../../components/marketplace/useSellerCapabilities';
import { BatchArchiveListings, DuplicateListingButton } from '../../components/marketplace/ListingOperations';
import './MarketplaceManagePage.css';

const empty = { title: '', description: '', category: 'General', subject: '', difficulty: 'All Levels',
  tags: '', price: '0', currency: 'USD', coverAssetId: '', licenseType: 'single_user',
  allowDownload: false, allowReuse: false, previewText: {}, verificationResponse: '' };
const keyOf = ref => `${ref.contentType}:${ref.contentId}`;
const licenseNames = { single_user: 'Single user', team: 'Team', institutional: 'Institutional' };
const formatPrice = (price, currency) => {
  const amount = Number(price);
  if (!Number.isFinite(amount) || amount <= 0) return 'Free';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount); }
  catch { return `${currency} ${amount.toFixed(2)}`; }
};

export default function MarketplaceManagePage() {
  const accountId = useAuthStore(state => state.user?._id ?? state.user?.id ?? null);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const editMatch = location.pathname.match(/^\/marketplace\/manage\/([^/]+)\/edit\/?$/);
  const isNew = /\/manage\/new\/?$/.test(location.pathname);
  // Keep notification and quiz-entry links from older releases working.
  if (!isNew && !editMatch && params.get('listingId')) return <Navigate replace to={editListingPath(params.get('listingId'))} />;
  if (!isNew && !editMatch && params.get('quizId')) return <Navigate replace to={`/marketplace/manage/new?${new URLSearchParams({ quizId: params.get('quizId') })}`} />;
  const listingId = editMatch ? editMatch[1] : null;
  const editor = isNew || Boolean(editMatch);
  return <CreatorListings key={`${accountId ?? 'guest'}:${editor ? listingId || 'new' : 'list'}`}
    editor={editor} listingId={listingId} view={listingViewForPath(location.pathname)} />;
}

function CreatorListings({ editor, listingId, view }) {
  const sellerPermission = useSellerCapabilities();
  const canCreateListing = sellerPermission.capabilities?.canCreateListing === true;
  const canSubmitListing = sellerPermission.capabilities?.canSubmitListing === true;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [listings, setListings] = useState([]);
  const listingFilter = view.status;
  const listingPage = listingPageFromSearch(searchParams);
  const setListingPage = page => {
    const next = new URLSearchParams(searchParams);
    if (page > 1) next.set('page', String(page)); else next.delete('page');
    setSearchParams(next);
  };
  const [listingPagination, setListingPagination] = useState({ totalPages: 1, hasNext: false });
  const [deleting, setDeleting] = useState(null);
  const [removingAsset, setRemovingAsset] = useState(null);
  const [lastRemovedAsset, setLastRemovedAsset] = useState(null);
  const [assets, setAssets] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [quizPagination, setQuizPagination] = useState({ page: 1, pages: 1 });
  const [earnings, setEarnings] = useState(null);
  const [payouts, setPayouts] = useState([]);
  const [form, setForm] = useState(empty);
  const [selected, setSelected] = useState([]);
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(typeof location.state?.listingError === 'string' ? location.state.listingError : '');
  const [notice, setNotice] = useState(typeof location.state?.listingNotice === 'string' ? location.state.listingNotice : '');
  useEffect(() => {
    setNotice(typeof location.state?.listingNotice === 'string' ? location.state.listingNotice : '');
  }, [location.key, location.state]);
  const [editorReady, setEditorReady] = useState(!listingId);
  const pageTitle = editor ? listingId ? 'Edit listing' : 'List product' : view.title;
  const pageHeading = useRef(null);
  const previousView = useRef(view.status);
  useEffect(() => {
    const before = document.title;
    document.title = `${pageTitle} | QuizFocus`;
    return () => { document.title = before; };
  }, [pageTitle]);
  useEffect(() => {
    if (!editor && previousView.current !== view.status) pageHeading.current?.focus();
    previousView.current = view.status;
  }, [editor, view.status]);
  const [verificationError, setVerificationError] = useState(false);
  const verificationField = useRef(null);
  const appliedListing = useRef('');
  const [progress, setProgress] = useState(0);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [sellerIdentity, setSellerIdentity] = useState(null);
  const [identityForm, setIdentityForm] = useState({ accountType: 'creator', organizationName: '' });
  const uploadAbort = useRef(null);
  const contentsField = useRef(null);
  const appliedQuiz = useRef('');
  const editingBase = useRef(null);
  const refreshGeneration = useRef(0);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; refreshGeneration.current++; uploadAbort.current?.abort(); };
  }, []);

  const refresh = useCallback(async () => {
    if (!active.current) return;
    const generation = ++refreshGeneration.current;
    try {
      const [mine, resources, ownQuizzes, identity] = await Promise.all([
        editor ? Promise.resolve({ items: [], pagination: {} }) : marketplace.myListingsPage({ status: listingFilter, page: listingPage, limit: 20 }),
        editor ? marketplace.myAssets() : Promise.resolve([]), editor ? api.get('/quiz/my', { params: { limit: 100 } }) : Promise.resolve({ data: {} }), marketplace.sellerIdentity(),
      ]);
      if (generation !== refreshGeneration.current) return;
      if (!editor && Number.isInteger(mine.pagination?.totalPages) && listingPage > Math.max(1, mine.pagination.totalPages)) {
        setListingPage(Math.max(1, mine.pagination.totalPages));
        return;
      }
      setListings(mine.items);
      setListingPagination(mine.pagination || { totalPages: 1, hasNext: false });
      setAssets(resources);
      setQuizzes(ownQuizzes.data?.data?.quizzes || []);
      setQuizPagination(ownQuizzes.data?.data?.pagination || { page: 1, pages: 1 });
      setSellerIdentity(identity);
      setIdentityForm({ accountType: identity?.accountType || 'creator', organizationName: identity?.organizationName || '' });
      const finance = editor ? null : await marketplace.sellerEarnings().catch(() => null);
      if (generation !== refreshGeneration.current) return;
      setEarnings(finance);
      if (finance?.onboardingStatus === 'active') {
        const paid = await marketplace.sellerPayouts().catch(() => []);
        if (generation === refreshGeneration.current) setPayouts(paid);
      }
    } catch (cause) {
      if (generation !== refreshGeneration.current) return;
      setNeedsSignIn(cause.response?.status === 401);
      setError(cause.response?.data?.message || cause.message || 'Unable to load creator content');
    }
    finally { if (generation === refreshGeneration.current) setLoading(false); }
  }, [editor, listingFilter, listingPage]);

  useEffect(() => { setLoading(true); refresh(); }, [refresh]);
  useEffect(() => {
    const quizId = searchParams.get('quizId');
    if (quizId && appliedQuiz.current !== quizId && quizzes.some(q => String(q._id || q.id) === quizId && !q.isChallenge &&
      !q.metadata?.savedAsDraft && q.questionCount > 0)) {
      appliedQuiz.current = quizId;
      setSelected(current => [...new Set([...current, `quiz:${quizId}`])]);
    }
  }, [searchParams, quizzes]);

  const loadMoreQuizzes = async () => {
    setBusy(true); setError('');
    try {
      const response = await api.get('/quiz/my', { params: { page: quizPagination.page + 1, limit: 100 } });
      const data = response.data.data;
      setQuizzes(current => [...new Map([...current, ...data.quizzes].map(quiz => [String(quiz._id || quiz.id), quiz])).values()]);
      setQuizPagination(data.pagination);
    } catch (cause) { setError(cause.response?.data?.message || 'More quizzes could not load. Try again.'); }
    finally { setBusy(false); }
  };
  const change = (field, value) => setForm(current => ({ ...current, [field]: value }));
  const toggle = key => setSelected(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
  const reset = () => { setForm(empty); setSelected([]); setEditing(null); editingBase.current = null; setError(''); };
  const act = async (operation, success, destination) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await operation();
      if (!active.current) return;
      if (destination) navigate(destination, { state: { listingNotice: success } });
      else { setNotice(success); await refresh(); }
    }
    catch (cause) { setError(cause.response?.data?.message || cause.message || 'Action failed'); }
    finally { setBusy(false); }
  };
  const save = async event => {
    event.preventDefault();
    const submitForReview = event.nativeEvent.submitter?.value === 'review';
    if (!canCreateListing || submitForReview && !canSubmitListing) { setError('Complete seller approval and required verification before creating or submitting listings.'); return; }
    if (submitForReview && editingBase.current?.moderationFeedback?.decision === 'verification_required' && !form.verificationResponse.trim()) {
      setVerificationError(true); verificationField.current?.focus(); return;
    }
    setVerificationError(false);
    if (!selected.length) {
      setError('Choose at least one quiz or ready resource.');
      contentsField.current?.focus();
      return;
    }
    const contents = selected.map(item => { const [contentType, contentId] = item.split(':'); return { contentType, contentId }; });
    const previewPages = Object.entries(form.previewText || {}).filter(([assetId]) =>
      selected.includes(`educational_resource:${assetId}`)).flatMap(([assetId, text]) =>
      text.split('\n').slice(0, 3).map((snippet, index) => ({ assetId, pageNumber: index + 1,
        textSnippet: snippet.trim() })).filter(page => page.textSnippet));
    const payload = { ...Object.fromEntries(Object.keys(empty).filter(key => key !== 'previewText').map(key => [key, form[key]])), previewPages,
      price: Number(form.price), tags: form.tags.split(',').map(tag => tag.trim()).filter(Boolean), contents };
    const original = editingBase.current;
    const changes = original ? Object.fromEntries(Object.entries(payload).filter(([key, value]) => {
      const before = key === 'contents' ? (original.contents || [original.contentRef]).filter(Boolean)
        .map(ref => ({ contentType: ref.contentType, contentId: String(ref.contentId) })) : original[key];
      return JSON.stringify(value) !== JSON.stringify(before ?? (key === 'coverAssetId' ? '' : value));
    })) : payload;
    setBusy(true); setError(''); setNotice('');
    let savedListing;
    try {
      savedListing = editing ? await marketplace.updateListing(editing, { ...changes, expectedVersion: original?.version })
        : await marketplace.createListing(payload);
      if (!active.current) return;
      // Retain the saved ID if review submission fails so retrying updates this draft.
      setEditing(savedListing.listingId);
      editingBase.current = savedListing;
      if (submitForReview) {
        if (['rejected', 'archived'].includes(savedListing.status)) {
          savedListing = await marketplace.transitionListing(savedListing.listingId, 'draft', savedListing.version);
          if (!active.current) return;
          editingBase.current = savedListing;
        }
        await marketplace.transitionListing(savedListing.listingId, 'pending_review', savedListing.version);
        if (!active.current) return;
      }
      const listingNotice = submitForReview ? 'Listing submitted for review.' : editing
        ? savedListing.status === 'draft' ? 'Draft updated.' : 'Listing updated.' : 'Draft created.';
      navigate(submitForReview ? '/marketplace/manage/in-review' : listingManagementPath(savedListing.status), { state: { listingNotice } });
    } catch (cause) {
      if (!active.current) return;
      const message = cause.response?.data?.message || cause.message || 'Unable to save listing';
      const listingError = savedListing ? `Draft saved. Review submission failed. ${message}` : message;
      if (savedListing && !listingId && /^[a-f\d]{24}$/i.test(savedListing.listingId)) {
        // A saved draft is now a durable owned resource, even if review failed.
        navigate(editListingPath(savedListing.listingId), { replace: true, state: { listingError } });
      } else setError(listingError);
    } finally { setBusy(false); }
  };
  const startEdit = useCallback(listing => {
    setVerificationError(false);
    setEditing(listing.listingId);
    editingBase.current = listing;
    const previewText = {};
    for (const page of listing.previewPages || []) {
      const lines = previewText[page.assetId] || [];
      lines[page.pageNumber - 1] = page.textSnippet;
      previewText[page.assetId] = lines;
    }
    setForm({ ...empty, ...listing, previewText: Object.fromEntries(Object.entries(previewText).map(([id, lines]) =>
      [id, lines.join('\n')])), tags: (listing.tags || []).join(', '), price: String(listing.price) });
    setSelected((listing.contents || [listing.contentRef]).filter(Boolean).map(keyOf));
    document.getElementById('listing-form-title')?.focus();
  }, []);
  useEffect(() => {
    const linkedId = listingId;
    if (!linkedId || appliedListing.current === linkedId) return;
    if (!/^[a-f\d]{24}$/i.test(linkedId)) { setError('This listing link is invalid. Return to My Listings to choose a listing.'); return; }
    const controller = new AbortController();
    marketplace.getOwnedListing(linkedId, { signal: controller.signal }).then(listing => {
      if (!controller.signal.aborted) { appliedListing.current = linkedId; startEdit(listing); setEditorReady(true); }
    }).catch(cause => {
      if (!controller.signal.aborted) {
        const message = cause.response?.data?.message;
        setError(typeof message === 'string' ? message : cause.message || 'The requested listing could not load. Refresh to try again.');
      }
    });
    return () => controller.abort();
  }, [listingId, startEdit]);
  useEffect(() => {
    if (listingId && editorReady) document.getElementById('listing-form-title')?.focus();
  }, [listingId, editorReady]);
  const upload = async file => {
    const controller = new AbortController(); uploadAbort.current = controller;
    setBusy(true); setError(''); setNotice(''); setProgress(0);
    try {
      const result = await marketplace.uploadAsset(file, event => {
        if (event.total) setProgress(Math.round(100 * event.loaded / event.total));
      }, controller.signal);
      if (result.duplicate && !['uploaded', 'scanning', 'processing', 'initiated'].includes(result.status)) {
        setNotice(result.status === 'ready' ? 'This resource is already in your library.' :
          `This file is already in your library with status ${result.status}. Review it below.`);
        await refresh();
        return;
      }
      setNotice(result.duplicate ? 'This file is already processing. Checking its status.' : 'Upload complete. Scanning and extracting metadata.');
      for (let i = 0; i < 60; i++) {
        if (controller.signal.aborted) break;
        await new Promise(resolve => setTimeout(resolve, 2000));
        if (controller.signal.aborted) break;
        const status = await marketplace.assetStatus(result.assetId);
        if (['ready', 'failed', 'rejected', 'quarantined'].includes(status.status)) {
          setNotice(status.status === 'ready' ? 'Resource is ready to list.' : `Processing ${status.status}: ${status.failureCode || 'try again'}`);
          break;
        }
      }
      await refresh();
    } catch (cause) { setError(controller.signal.aborted ? 'Upload cancelled' : cause.response?.data?.message || cause.message); }
    finally { uploadAbort.current = null; setBusy(false); }
  };
  const uploadCover = async file => {
    setBusy(true); setError('');
    try { const asset = await MediaService.uploadImage(file, 'marketplace-cover'); change('coverAssetId', asset.id); setNotice('Cover added. Save the draft to use it.'); }
    catch (cause) { setError(cause.response?.data?.message || cause.message); }
    finally { setBusy(false); }
  };
  const onboard = async () => {
    if (!sellerPermission.capabilities?.canStartPayoutOnboarding) { setError('Active seller approval is required before starting payout onboarding.'); return; }
    setBusy(true); setError('');
    try {
      const result = await marketplace.sellerOnboarding();
      if (!active.current) return;
      if (!/^https:\/\/connect\.stripe\.com\//.test(result.url)) throw new Error('Invalid onboarding destination');
      window.location.assign(result.url);
    } catch (cause) { setError(cause.response?.data?.message || cause.message || 'Onboarding unavailable'); setBusy(false); }
  };

  const readyAssets = assets.filter(asset => asset.status === 'ready');
  const availableContents = [
    ...quizzes.filter(quiz => !quiz.isChallenge && !quiz.metadata?.savedAsDraft && quiz.questionCount > 0)
      .map(quiz => ({ key: `quiz:${quiz._id || quiz.id}`, title: quiz.title, type: 'Quiz' })),
    ...readyAssets.map(asset => ({ key: `educational_resource:${asset.assetId}`, title: asset.originalName, type: 'Resource' })),
  ];
  const selectedContents = selected.map(key => availableContents.find(item => item.key === key) ||
    { key, title: 'Attached content', type: key.startsWith('quiz:') ? 'Quiz' : 'Resource' });
  const coverUrl = form.coverAssetId ? `/api/v1/media/assets/${encodeURIComponent(form.coverAssetId)}/thumbnail` : '';
  const readOnlyListing = editingBase.current && (!['draft', 'rejected', 'archived'].includes(editingBase.current.status) ||
    ['suspended', 'taken_down'].includes(editingBase.current.restriction?.state));
  const checklist = [
    { label: 'Listing title', complete: form.title.trim().length >= 3 },
    { label: 'Content attached', complete: selected.length > 0 },
    { label: 'Description', complete: Boolean(form.description.trim()), optional: true },
    { label: 'Cover image', complete: Boolean(form.coverAssetId), optional: true },
  ];

  const listingManagement = (
    <section className="marketplace-manage-card" aria-labelledby="my-listings-title">
      <div className="marketplace-section-heading"><h2 id="my-listings-title">My listings</h2>
        <BatchArchiveListings listings={listings} disabled={busy || loading} onBusy={setBusy} onComplete={() => { void refresh(); }} />
        <button type="button" className="marketplace-text-button" disabled={busy || loading} onClick={() => { setError(''); setLoading(true); refresh(); }}>Refresh</button></div>
      <WorkspaceSidebarSection title="Listing status" order={20}><IconNavigation label="Listing status" selectedId={view.to}
        items={listingViews.map(({ to, label }, index) => ({ id: to, to, label, disabled: busy,
          icon: [<Layers />, <CheckCircle2 />, <FileText />, <Clock />, <Archive />][index] }))} /></WorkspaceSidebarSection>
      {loading ? <p role="status">Loading listings…</p> : !listings.length ? <div className="marketplace-listings-empty"><Layers size={24} aria-hidden="true" /><strong>{listingFilter === 'all' ? 'No listings yet' : `No ${view.label.toLowerCase()} listings`}</strong><p>{listingFilter === 'all' || listingFilter === 'draft' ? 'Create a private draft to prepare your next listing.' : view.description}</p><Link to="/marketplace/manage/new">List a product</Link></div> :
        <ul className="marketplace-manage-listings">{listings.map(listing => <li key={listing.listingId}>
          <div><strong>{listing.title}</strong><span><span className="marketplace-status" data-status={listing.status}>{listing.status.replaceAll('_', ' ')}</span> · {formatPrice(listing.price, listing.currency)}</span>
            {listing.moderationFeedback && listing.moderationFeedback.decision !== 'approved' && <p>{listing.moderationFeedback.decision === 'verification_required' ? 'Verification requested: ' : 'Review notes: '}{listing.moderationFeedback.notes}</p>}</div>
            {listing.restriction && listing.restriction.state !== 'none' && <p>Marketplace {listing.restriction.state.replaceAll('_', ' ')}: {listing.restriction.reason}</p>}
            {listing.restriction && listing.restriction.state !== 'none' && <Link to={editListingPath(listing.listingId)}>Review case and appeal</Link>}
            <div className="marketplace-manage-actions"><Link to={`/marketplace/${listing.listingId}`}>Preview</Link>
            {!['suspended', 'taken_down'].includes(listing.restriction?.state) && <>
            <DuplicateListingButton listing={listing} disabled={busy || !canCreateListing} onBusy={setBusy}
              onCreated={id => navigate(editListingPath(id), { state: { listingNotice: 'Private copy created. Review it before submitting for approval.' } })} />
            {['draft', 'rejected', 'archived'].includes(listing.status) && <Link to={editListingPath(listing.listingId)}>Edit</Link>}
            {listing.status === 'draft' && <button type="button" disabled={busy || !canSubmitListing} onClick={() => act(() => marketplace.transitionListing(listing.listingId, 'pending_review', listing.version), 'Submitted for review', '/marketplace/manage/in-review')}>Submit</button>}
            {listing.status === 'published' && <button type="button" disabled={busy} onClick={() => act(() => marketplace.transitionListing(listing.listingId, 'archived', listing.version), 'Listing archived. Existing buyers retain access.', '/marketplace/manage/archived')}>Archive</button>}
            {listing.status === 'pending_review' && <button type="button" disabled={busy} onClick={() => act(() => marketplace.transitionListing(listing.listingId, 'draft', listing.version), 'Review submission recalled to draft', '/marketplace/manage/drafts')}>Recall draft</button>}
            {['rejected', 'archived'].includes(listing.status) && <button type="button" disabled={busy} onClick={() => act(() => marketplace.transitionListing(listing.listingId, 'draft', listing.version), 'Listing restored to draft. Submit for review before publishing.', '/marketplace/manage/drafts')}>Restore draft</button>}
            {listing.status === 'draft' && !listing.publishedAt && !listing.publishedBefore && !listing.termsLocked && <button type="button" disabled={busy} onClick={() => setDeleting(listing)}>Delete draft</button>}
            </>}
            </div>
        </li>)}</ul>}
      {listingPagination.totalPages > 1 && <nav className="marketplace-manage-actions" aria-label="My listings pages">
        <button type="button" disabled={busy || loading || listingPage === 1} onClick={() => { setListingPage(listingPage - 1); setLoading(true); }}>Previous</button>
        <span>Page {listingPage} of {listingPagination.totalPages}</span>
        <button type="button" disabled={busy || loading || !listingPagination.hasNext} onClick={() => { setListingPage(listingPage + 1); setLoading(true); }}>Next</button>
      </nav>}
    </section>
  );

  return <div className="marketplace-manage-page qf-navigation-layout">
    <MarketplaceNavigation />
    <header className="marketplace-manage-header">
      <div><div className="marketplace-manage-title"><Store aria-hidden="true" size={22} /><h1 ref={pageHeading} tabIndex={-1}>{pageTitle}</h1></div>
        <p>{editor ? 'Prepare a private draft, attach your content and submit it for review before publication.' : view.description}</p></div>
      <Link to={editor ? '/marketplace/manage' : '/marketplace/manage/new'}>{editor ? 'Back to My Listings' : 'List product'} <ArrowUpRight size={15} aria-hidden="true" /></Link>
    </header>
    {error && <div role="alert" className="marketplace-manage-error"><Info size={18} aria-hidden="true" />
      <div><strong>{needsSignIn ? 'Session expired' : 'Something needs your attention'}</strong>
        <p>{needsSignIn ? 'Sign in again to access your listings and resources.' : error}</p></div>
      {needsSignIn && <Link to="/login">Sign in <ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </div>}
    {notice && <div role="status" className="marketplace-manage-notice">{notice}</div>}
    {sellerPermission.loading ? <p role="status">Checking seller permissions…</p> : sellerPermission.error ? <div role="alert" className="marketplace-manage-error"><p>{sellerPermission.error}</p><button type="button" onClick={sellerPermission.reload}>Retry permission check</button></div>
      : !canCreateListing ? <section className="marketplace-manage-card"><h2>Seller approval required</h2><p>Registration and active approval are required to create or submit marketplace listings. Your existing listings, private uploads and purchase history remain available.</p><Link to="/marketplace/seller/register">Continue seller registration</Link></section> : null}
    {!editor && listingManagement}
    {editor && !editorReady && !error && <p role="status">Loading your listing…</p>}
    {editor && editorReady && <>
    {editing && <MarketplaceCreatorCases key={editing} listingId={editing} restrictionVersion={['suspended', 'taken_down'].includes(editingBase.current?.restriction?.state) ? editingBase.current.version : undefined} />}
    {readOnlyListing ? <section className="marketplace-manage-card" aria-labelledby="listing-readonly-title">
      <h2 id="listing-readonly-title">This listing is read-only</h2>
      <h3>{form.title}</h3>
      <p>{form.description}</p>
      <p>Current status: {editingBase.current.status.replaceAll('_', ' ')}</p>
      {['suspended', 'taken_down'].includes(editingBase.current.restriction?.state)
        ? <p>Marketplace restriction: {editingBase.current.restriction.reason}. Review the moderation case above before making changes.</p>
        : <p>{editingBase.current.status === 'pending_review' ? 'Recall the submission to draft before editing.' : 'Archive this published listing, then restore it to draft before editing.'}</p>}
      <Link to={listingManagementPath(editingBase.current.status)}>Manage this listing’s status <ArrowUpRight size={14} aria-hidden="true" /></Link>
      {editingBase.current.status === 'pending_review' && typeof location.state?.listingError === 'string' &&
        !['suspended', 'taken_down'].includes(editingBase.current.restriction?.state) &&
        <button type="button" disabled={busy || !canSubmitListing} onClick={() => act(() => marketplace.transitionListing(editing, 'pending_review', editingBase.current.version),
          'Review submission confirmed.', '/marketplace/manage/in-review')}>Retry review submission</button>}
    </section> : <>
    <div className="marketplace-editor-layout">
    <section className="marketplace-manage-card marketplace-editor" aria-labelledby="listing-form-title">
      <div className="marketplace-section-heading"><h2 id="listing-form-title" tabIndex={-1}>{editing ? 'Edit draft' : 'New listing'}</h2>
        <span className="marketplace-editor-caption">Draft editor</span></div>
      <form onSubmit={save} className="marketplace-manage-form" aria-labelledby="listing-form-title">
        <fieldset disabled={busy || !canCreateListing} className="marketplace-editor-permission-fields"><legend className="marketplace-sr-only">Listing details</legend>
        {editingBase.current?.restriction && editingBase.current.restriction.state !== 'none' && <p role="status">This listing is {editingBase.current.restriction.state.replaceAll('_', ' ')}. Changes and publication are blocked pending moderation review. {editingBase.current.restriction.reason}</p>}
        {editingBase.current?.moderationFeedback && <section aria-label="Listing review feedback">
          <h3>{editingBase.current.moderationFeedback.decision === 'verification_required' ? 'Verification requested' : 'Latest review decision'}</h3>
          <p>{editingBase.current.moderationFeedback.notes || editingBase.current.moderationFeedback.decision.replaceAll('_', ' ')}</p>
          {editingBase.current.moderationFeedback.decision === 'verification_required' && <div className="marketplace-verification-response">
            <label htmlFor="marketplace-verification-response">Verification response</label>
            <small id="marketplace-verification-hint">Required before resubmitting. Explain the requested rights or identity information. This response is private to you and reviewers.</small>
            <textarea id="marketplace-verification-response" ref={verificationField} name="verificationResponse" maxLength={2000} value={form.verificationResponse} aria-invalid={verificationError}
              aria-describedby={'marketplace-verification-hint' + (verificationError ? ' marketplace-verification-error' : '')}
              onChange={event => { change('verificationResponse', event.target.value); setVerificationError(false); }} />
            {verificationError && <small id="marketplace-verification-error" role="alert">Respond to the verification request before resubmitting.</small>}
          </div>}
        </section>}
        <label>Listing title <span className="marketplace-field-hint">Required</span>
          <input name="title" placeholder="e.g. Introduction to Algebra" required minLength={3} maxLength={200} value={form.title} onChange={e => change('title', e.target.value)} /></label>
        <label>Description <span className="marketplace-field-hint">Optional</span>
          <textarea name="description" placeholder="What will learners discover in this resource?" maxLength={2000} rows={3} value={form.description} onChange={e => change('description', e.target.value)} /></label>
        <div className="marketplace-manage-fields">
          <label>Category<input name="category" list="marketplace-categories" value={form.category} onChange={e => change('category', e.target.value)} /></label>
          <datalist id="marketplace-categories">{['General', 'Mathematics', 'Science', 'Technology', 'Languages', 'Business'].map(category => <option key={category} value={category} />)}</datalist>
          <label>Subject<input name="subject" placeholder="e.g. Algebra" value={form.subject} onChange={e => change('subject', e.target.value)} /></label>
          <label>Difficulty<select name="difficulty" value={form.difficulty} onChange={e => change('difficulty', e.target.value)}>
            {['All Levels', 'Beginner', 'Intermediate', 'Advanced'].map(item => <option key={item}>{item}</option>)}</select></label>
          <label>Tags<input name="tags" placeholder="algebra, practice, basics" aria-describedby="marketplace-tags-hint" value={form.tags} onChange={e => change('tags', e.target.value)} />
            <small id="marketplace-tags-hint">Separate tags with commas.</small></label>
        </div>
        <fieldset className="marketplace-form-section" disabled={Boolean(editingBase.current?.termsLocked)}>
          <legend>Pricing &amp; license</legend>
          {editingBase.current?.termsLocked && <p className="marketplace-field-help">Pricing, license, and contents are fixed because this listing has an order or license. You can still edit its description and public preview.</p>}
          <div className="marketplace-pricing-fields">
          <label>Price<input name="price" type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={form.price} onChange={e => change('price', e.target.value)} /></label>
          <label>Currency<input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} value={form.currency} onChange={e => change('currency', e.target.value.toUpperCase())} /></label>
          <label>License<select name="licenseType" value={form.licenseType} onChange={e => change('licenseType', e.target.value)}>
            <option value="single_user">Single user</option><option value="team">Team</option><option value="institutional">Institutional</option>
          </select></label>
          </div>
          <label className="marketplace-check-row"><input name="allowDownload" type="checkbox" checked={form.allowDownload} onChange={e => change('allowDownload', e.target.checked)} /><span>Allow original file downloads</span></label>
          <label className="marketplace-check-row"><input name="allowReuse" type="checkbox" checked={form.allowReuse} onChange={e => change('allowReuse', e.target.checked)} /><span>Permit reuse under the selected license</span></label>
        </fieldset>
        <fieldset className="marketplace-form-section" ref={contentsField} tabIndex={-1} disabled={Boolean(editingBase.current?.termsLocked)}>
          <legend>Listing contents <span className="marketplace-field-hint">Required</span></legend>
          <div className="marketplace-selected-contents">
            {selectedContents.length ? <ul>{selectedContents.map(item => <li key={item.key}>
              {item.type === 'Quiz' ? <Layers size={17} aria-hidden="true" /> : <FileText size={17} aria-hidden="true" />}
              <span><strong>{item.title}</strong><small>{item.type}</small></span>
              <button type="button" disabled={busy} aria-label={`Remove ${item.title}`} onClick={() => toggle(item.key)}><X size={15} aria-hidden="true" /></button>
            </li>)}</ul> : <div className="marketplace-content-empty"><Layers size={21} aria-hidden="true" /><p>No contents selected</p></div>}
            <details className="marketplace-content-picker">
              <summary><Plus size={14} aria-hidden="true" /> Attach quizzes &amp; resources <ChevronDown size={14} aria-hidden="true" /></summary>
              <div className="marketplace-manage-resource-list">
                {availableContents.map(item => <label className="marketplace-check-row" key={item.key}>
                  <input type="checkbox" name="contents" value={item.key} checked={selected.includes(item.key)} onChange={() => toggle(item.key)} />
                  <span>{item.title}<small>{item.type}</small></span></label>)}
                {!availableContents.length && <p>{loading ? 'Loading your content…' : <>Create a <Link to="/create">quiz</Link> or upload a resource below.</>}</p>}
              </div>
              {quizPagination.page < quizPagination.pages && <button type="button" disabled={busy} onClick={loadMoreQuizzes}>Load more quizzes</button>}
            </details>
          </div>
          <p className="marketplace-field-help">Select one item, or combine several into a bundle.</p>
        </fieldset>
        {assets.filter(asset => selected.includes(`educational_resource:${asset.assetId}`) &&
          (asset.metadata?.detectedType === 'pdf' || /\.pdf$/i.test(asset.originalName || ''))).map(asset =>
          <label key={asset.assetId}>Public PDF excerpts for {asset.originalName} (one line per preview page, up to three)
            <textarea rows={3} maxLength={900} value={form.previewText?.[asset.assetId] || ''}
              onChange={e => change('previewText', { ...(form.previewText || {}), [asset.assetId]: e.target.value })} />
            <small>Only enter text you approve for public display. Do not include answer keys.</small>
          </label>)}
        <div className="marketplace-cover-field">
          <div className="marketplace-section-heading"><label htmlFor="marketplace-cover">Cover image <span className="marketplace-field-hint">Optional</span></label>
            {form.coverAssetId && <button type="button" className="marketplace-text-button" disabled={busy} onClick={() => change('coverAssetId', '')}>Remove cover</button>}</div>
          <p className="marketplace-field-help" id="marketplace-cover-hint">PNG, JPG, or WebP. A 16∶9 image works best.</p>
          <FileUploadPopup title="Upload listing cover" description="Choose a PNG, JPEG, or WebP image. A 16:9 image works best."
            accept="image/png,image/jpeg,image/webp" disabled={busy} onFilesSelected={files => { void uploadCover(files[0]); }}>
            {({ open }) => <button type="button" className="marketplace-cover-upload" disabled={busy}
              aria-describedby="marketplace-cover-hint" onClick={open}><ImagePlus size={14} aria-hidden="true" />Upload cover image</button>}
          </FileUploadPopup>
        </div>
        <div className="marketplace-editor-footer">
          <span>{editing ? 'Editing saved draft' : 'Your listing starts as a private draft'}</span>
          <div className="marketplace-manage-actions">
            {editing && <button type="button" disabled={busy} onClick={() => navigate('/marketplace/manage')}>Cancel edit</button>}
            <button type="submit" name="intent" value="save" disabled={busy || !canCreateListing || ['suspended', 'taken_down'].includes(editingBase.current?.restriction?.state)}><Save size={14} aria-hidden="true" /> {busy ? 'Working…' : editing ? 'Save changes' : 'Save draft'}</button>
            <button type="submit" name="intent" value="review" className="marketplace-primary-button" disabled={busy || !canSubmitListing || ['suspended', 'taken_down'].includes(editingBase.current?.restriction?.state)}><Send size={14} aria-hidden="true" /> Submit for review</button>
          </div>
        </div>
        </fieldset>
      </form>
    </section>
    <aside className="marketplace-manage-card marketplace-live-preview" aria-labelledby="listing-preview-title">
      <div className="marketplace-section-heading"><h2 id="listing-preview-title">Live preview</h2><Eye size={16} aria-hidden="true" /></div>
      <div className="marketplace-preview-cover">
        {coverUrl ? <img key={coverUrl} src={coverUrl} alt="Listing cover preview" /> :
          <div><ImagePlus size={28} aria-hidden="true" /><span>Cover preview</span></div>}
      </div>
      <div className="marketplace-preview-tags"><span>{form.category || 'General'}</span><span>{form.difficulty}</span></div>
      <h3 className="marketplace-preview-title">{form.title.trim() || 'Your listing title'}</h3>
      <p className="marketplace-preview-description">{form.description.trim() || 'Add a description to help learners discover your resource.'}</p>
      <div className="marketplace-preview-price"><strong>{formatPrice(form.price, form.currency)}</strong><span className="marketplace-status" data-status="draft">Draft</span></div>
      <div className="marketplace-preview-section"><h3>Listing summary</h3>
        <dl className="marketplace-preview-summary">
          <div><dt>Subject</dt><dd>{form.subject.trim() || '—'}</dd></div>
          <div><dt>License</dt><dd>{licenseNames[form.licenseType] || form.licenseType}</dd></div>
          <div><dt>Contents</dt><dd>{selected.length || 'None'}</dd></div>
          <div><dt>Downloads</dt><dd>{form.allowDownload ? 'Allowed' : 'Disabled'}</dd></div>
          <div><dt>Reuse</dt><dd>{form.allowReuse ? 'Allowed' : 'Disabled'}</dd></div>
        </dl>
      </div>
      <div className="marketplace-preview-section"><h3>Listing checklist</h3>
        <ul className="marketplace-checklist">{checklist.map(item => <li key={item.label} data-complete={item.complete}>
          {item.complete ? <CheckCircle2 size={15} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
          <span>{item.label}{item.optional && <small>Optional</small>}</span>
          <span className="marketplace-sr-only">{item.complete ? 'Complete' : 'Not added'}</span>
        </li>)}</ul>
      </div>
    </aside>
    </div>
    <section className="marketplace-manage-card marketplace-library" aria-labelledby="assets-title">
      <div className="marketplace-section-heading"><h2 id="assets-title">Resource library</h2><span className="marketplace-field-hint">50 MB max</span></div>
      <p>Upload and manage private source files.</p>
      {lastRemovedAsset && <p role="status">Removed from this library. <button type="button" disabled={busy} onClick={() => act(async () => {
        await marketplace.setResourceLibraryMembership(lastRemovedAsset.assetId, false); setLastRemovedAsset(null);
      }, 'Resource restored.')}>Undo removal</button></p>}
      {busy ? <div className="marketplace-upload-busy"><UploadCloud size={24} aria-hidden="true" /><p role="status">Please wait while your current action finishes.</p></div> :
        <FileDropzone onFileDrop={upload} accept=".pdf,.xlsx,.csv,.json" maxSize={52428800} />}
      {busy && progress > 0 && <progress aria-label="Upload progress" max={100} value={progress} className="marketplace-upload-progress" />}
      {uploadAbort.current && <button type="button" onClick={() => uploadAbort.current?.abort()}>Cancel upload</button>}
      <ul className="marketplace-manage-assets">{assets.map(asset => <li key={asset.assetId}>
        <FileText size={18} aria-hidden="true" /><span>{asset.originalName} <small>· {asset.status}</small></span>
        {asset.status === 'ready' && <button type="button" disabled={busy || !canCreateListing || selected.includes(`educational_resource:${asset.assetId}`)}
          onClick={() => toggle(`educational_resource:${asset.assetId}`)}>{selected.includes(`educational_resource:${asset.assetId}`) ? 'Attached' : 'Attach'}</button>}
        {asset.status === 'failed' && <button type="button" disabled={busy} onClick={() => act(() => marketplace.retryAsset(asset.assetId), 'Retry started')}>Retry</button>}
        <button type="button" disabled={busy} aria-label={`Remove ${asset.originalName} from library`} onClick={() => setRemovingAsset(asset)}>Remove</button>
      </li>)}</ul>
    </section>
    <p className="marketplace-field-help">Need to configure your seller account? <Link to="/marketplace/manage#seller-identity-title">Seller identity &amp; payouts</Link></p>
    </>}
    </>}
    {!editor && <div className="marketplace-management-bottom">
    <section className="marketplace-manage-card marketplace-finance" aria-labelledby="seller-finance-title">
      <h2 id="seller-finance-title"><CreditCard size={17} aria-hidden="true" /> Sales &amp; payouts</h2>
      <p><Info size={14} aria-hidden="true" /> Stripe test onboarding {earnings?.onboardingStatus || 'unlinked'}</p>
      {earnings?.onboardingStatus !== 'active' && <button type="button" className="marketplace-text-button" disabled={busy || !sellerPermission.capabilities?.canStartPayoutOnboarding} onClick={onboard}>Set up Stripe test payouts <ArrowUpRight size={14} aria-hidden="true" /></button>}
      {earnings?.totals?.length > 0 && <ul>{earnings.totals.map(total => <li key={total.currency}>Recorded seller earnings: {total.currency} {(total.sellerMinor / 100).toFixed(2)} · Platform commissions: {total.currency} {(total.commissionMinor / 100).toFixed(2)} · {total.sales} sales</li>)}</ul>}
      {earnings?.orders?.length > 0 && <ul>{earnings.orders.map(order => <li key={order.orderId}>{order.title} · {order.status} · {order.currency} {(order.sellerMinor / 100).toFixed(2)}</li>)}</ul>}
      {payouts.length > 0 && <><h3>Provider payouts</h3><ul>{payouts.map(payout => <li key={payout.id}>{payout.currency} {(payout.amountMinor / 100).toFixed(2)} · {payout.status}</li>)}</ul></>}
      <form className="marketplace-seller-identity marketplace-manage-form" aria-labelledby="seller-identity-title"
        onSubmit={event => { event.preventDefault(); act(() => marketplace.updateSellerIdentity(identityForm), 'Seller identity saved.'); }}>
        <h3 id="seller-identity-title">Seller identity</h3>
        <label>Account type<select name="sellerAccountType" value={identityForm.accountType}
          onChange={event => setIdentityForm(current => ({ ...current, accountType: event.target.value }))}>
          <option value="creator">Creator</option><option value="organization">Organization</option>
        </select></label>
        {identityForm.accountType === 'organization' && <label>Organization name
          <input name="organizationName" required minLength={2} maxLength={100} value={identityForm.organizationName}
            onChange={event => setIdentityForm(current => ({ ...current, organizationName: event.target.value }))} />
        </label>}
        {sellerIdentity?.accountType === 'organization' && <p>Organization verification · {sellerIdentity.status === 'verified' ? 'Verified' : 'Required before review submission'}</p>}
        <button type="submit" disabled={busy}>Save seller identity</button>
      </form>
    </section>

    </div>}
    <SmallPopup isOpen={Boolean(removingAsset)} onClose={() => setRemovingAsset(null)} busy={busy}
      title="Remove resource from library?" description={removingAsset?.originalName || ''}
      actions={<><button type="button" autoFocus disabled={busy} onClick={() => setRemovingAsset(null)}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => act(async () => {
          const asset = removingAsset; await marketplace.setResourceLibraryMembership(asset.assetId, true);
          setLastRemovedAsset(asset); setRemovingAsset(null);
        }, 'Resource removed from library.')}>Remove from library</button></>}>
      <p>This hides the file from your source library. Attached listings, retained files and existing purchases are preserved. You can undo this removal.</p>
      {error && <p role="alert">{error}</p>}
    </SmallPopup>
    <SmallPopup isOpen={Boolean(deleting)} onClose={() => setDeleting(null)} busy={busy} destructive
      title={`Delete draft “${deleting?.title || ''}”?`} description="Remove this unpublished listing from My Listings?"
      actions={<><button type="button" autoFocus disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
      <button type="button" disabled={busy} onClick={() => act(async () => {
        await marketplace.deleteDraft(deleting.listingId, deleting.version);
        if (editing === deleting.listingId) reset();
        setDeleting(null);
      }, 'Draft deleted. Source content preserved.')}>{busy ? 'Deleting…' : 'Delete draft'}</button></>}>
      <p>Your source quizzes and uploaded files will remain in your library. Existing purchases and licenses cannot be deleted here.</p>
      {error && <p role="alert">{error}</p>}
    </SmallPopup>
  </div>;
}
