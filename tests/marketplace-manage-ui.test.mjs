import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom');
const { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Seller dashboard</title><body></body></html>',
  { url: 'http://localhost:5173', runScripts: 'outside-only' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLCanvasElement.prototype.getContext = () => null;
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
const React = require('react');
const { MemoryRouter, useLocation, useNavigate } = require('react-router-dom');
const { render, screen, fireEvent, waitFor, cleanup, within, act } = require('@testing-library/react');
const built = await build({
  absWorkingDir: fileURLToPath(app), entryPoints: ['src/pages/marketplace/MarketplaceManagePage.jsx'],
  write: false, bundle: true, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-router-dom'], loader: { '.css': 'empty' },
  plugins: [{ name: 'seller-api', setup(build) {
    build.onResolve({ filter: /services\/(marketplace\.service|media\.service)$|api\/axios$|store\/authStore$/ },
      ({ path }) => ({ path, namespace: 'seller-api' }));
    build.onLoad({ filter: /.*/, namespace: 'seller-api' }, ({ path }) => ({
      contents: path.endsWith('authStore') ? 'export const useAuthStore = selector => selector(globalThis.sellerAuth ?? {user:{_id:"aaaaaaaaaaaaaaaaaaaaaaaa"}});'
        : path.includes('marketplace.service') ? 'export default globalThis.sellerApi;'
        : path.includes('media.service') ? 'export const MediaService = globalThis.sellerMedia;'
          : 'export default globalThis.sellerHttp;',
    }));
  } }],
});
dom.window.eval(await readFile(require.resolve('axe-core/axe.min.js'), 'utf8'));

let rerenderSeller;
function RouteProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return React.createElement('nav', { 'aria-label': 'Test browser history' },
    React.createElement('output', { 'data-testid': 'seller-location' }, location.pathname + location.search),
    React.createElement('button', { onClick: () => navigate(-1) }, 'Browser back'),
    React.createElement('button', { onClick: () => navigate(1) }, 'Browser forward'));
}
function mount(overrides = {}, initialEntry = '/marketplace/manage/new') {
  const calls = [];
  const listings = [];
  globalThis.sellerApi = {
    myListings: async () => listings, myAssets: async () => [], sellerEarnings: async () => null,
    myListingsPage: async () => ({ items: listings, pagination: { totalPages: 1, hasNext: false } }),
    sellerIdentity: async () => ({ accountType: 'creator', organizationName: '', status: 'pending' }),
    createListing: async payload => {
      calls.push(['create', payload]);
      const listing = { ...payload, listingId: '333333333333333333333333', status: 'draft', version: 0 };
      listings.push(listing);
      return listing;
    },
    getOwnedListing: async id => { const listing = listings.find(item => item.listingId === id); if (!listing) throw new Error('Listing not found'); return listing; },
    updateListing: async (id, payload) => {
      calls.push(['update', id, payload]);
      return { ...payload, listingId: id, status: 'draft' };
    },
    transitionListing: async (id, status) => { calls.push(['transition', id, status]); },
    ...overrides,
  };
  globalThis.sellerHttp = { get: async path => path === '/marketplace/seller/capabilities' ? { data: { success: true, data: globalThis.sellerCapabilities ?? {
    approved: true, accountState: 'ACTIVE', canCreateListing: true, canSubmitListing: true, canStartPayoutOnboarding: true, reasons: [],
  } } } : path === '/admin/marketplace/reports/owned' ? { data: { success: true, data: { reports: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false } } } } : ({ data: { data: {
    quizzes: [{ _id: 'quiz-1', title: 'Algebra practice', questionCount: 2 }],
  } } }) };
  globalThis.sellerMedia = {};
  // Resolve the mocked imports for each render with the current scenario.
  const current = { exports: {} };
  new Function('require', 'module', built.outputFiles[0].text)(require, current);
  const tree = () => React.createElement(MemoryRouter, { initialEntries: [initialEntry] },
    React.createElement(RouteProbe), React.createElement('main', null, React.createElement(current.exports.default)));
  const view = render(tree());
  rerenderSeller = () => view.rerender(tree());
  return calls;
}
async function fillListing() {
  fireEvent.change(screen.getByRole('textbox', { name: /Listing title/ }), { target: { value: 'Introduction to Algebra' } });
  fireEvent.click(screen.getByText('Attach quizzes & resources'));
  await screen.findByRole('checkbox', { name: /Algebra practice/ });
  fireEvent.click(screen.getByRole('checkbox', { name: /Algebra practice/ }));
}

test('resource removal requires confirmation, preserves the draft and offers undo after acknowledgment', async () => {
  const asset = { assetId: '11111111-1111-4111-8111-111111111111', originalName: 'Study.json', status: 'ready' };
  let hidden = false; const writes = [];
  mount({ myAssets: async () => hidden ? [] : [asset], setResourceLibraryMembership: async (id, hide) => { writes.push([id, hide]); hidden = hide; } });
  await screen.findByRole('button', { name: 'Remove Study.json from library' });
  const title = screen.getByRole('textbox', { name: /Listing title/ }); fireEvent.change(title, { target: { value: 'Unsaved listing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove Study.json from library' }));
  assert.equal(writes.length, 0);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from library' }));
  await screen.findByRole('button', { name: 'Undo removal' });
  assert.deepEqual(writes, [[asset.assetId, true]]); assert.equal(title.value, 'Unsaved listing');
  await waitFor(() => assert.equal(screen.queryByRole('button', { name: 'Remove Study.json from library' }), null));
  fireEvent.click(screen.getByRole('button', { name: 'Undo removal' }));
  await screen.findByRole('button', { name: 'Remove Study.json from library' });
  assert.deepEqual(writes, [[asset.assetId, true], [asset.assetId, false]]);
});

test('failed resource removal stays in the confirmation with a retry and retains the file row', async () => {
  mount({ myAssets: async () => [{ assetId: 'resource-1', originalName: 'Keep.pdf', status: 'ready' }],
    setResourceLibraryMembership: async () => { throw new Error('Storage unavailable'); } });
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Keep.pdf from library' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from library' }));
  await waitFor(() => assert.match(screen.getByRole('dialog').textContent, /Storage unavailable/));
  assert.ok(screen.getByRole('button', { name: 'Remove Keep.pdf from library' }));
  assert.equal(screen.queryByRole('button', { name: 'Undo removal' }), null);
});
afterEach(() => { cleanup(); delete globalThis.sellerApi; delete globalThis.sellerHttp; delete globalThis.sellerMedia; delete globalThis.sellerAuth; delete globalThis.sellerCapabilities; rerenderSeller = undefined; });
after(() => dom.window.close());

test('duplicating a listing retries an uncertain response with the same operation key and opens the private copy', async () => {
  const cloneId = '999999999999999999999999', requests = [];
  mount({ myListingsPage: async () => ({ items: [{ ...owned, status: 'published' }], pagination: {} }),
    getOwnedListing: async id => ({ ...owned, listingId: id, title: 'Copy of Owned algebra pack', version: 0 }) }, '/marketplace/manage');
  globalThis.sellerHttp.post = async (path, body, options) => {
    requests.push([path, body, options.headers['Idempotency-Key']]);
    if (requests.length === 1) throw new Error('Lost response');
    return { data: { success: true, data: { listingId: cloneId, created: false } } };
  };
  fireEvent.click(await screen.findByRole('button', { name: 'Duplicate draft' }));
  await screen.findByText('The result could not be confirmed. Refresh the listings before trying again.');
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate draft' }));
  await screen.findByText('Private copy created. Review it before submitting for approval.');
  assert.equal(screen.getByTestId('seller-location').textContent, `/marketplace/manage/${cloneId}/edit`);
  assert.equal(requests.length, 2); assert.equal(requests[0][2], requests[1][2]);
  assert.deepEqual(requests[0][1], { expectedVersion: 3 });
});

test('batch archive requires explicit selections and confirmation and shows individual partial results without retrying', async () => {
  const secondId = '222222222222222222222222', requests = [];
  let rows = [{ ...owned, status: 'published' }, { ...owned, listingId: secondId, title: 'Second pack', status: 'published', version: 9 },
    { ...owned, listingId: '333333333333333333333333', title: 'Restricted pack', status: 'published', restriction: { state: 'taken_down' } }];
  mount({ myListingsPage: async () => ({ items: rows, pagination: {} }) }, '/marketplace/manage');
  await screen.findByText('Second pack');
  globalThis.sellerHttp.post = async (path, body) => {
    requests.push([path, body]);
    if (path.includes(secondId)) throw { isAxiosError: true, response: { status: 409, data: { message: 'The second listing changed. Refresh before trying again.' } } };
    rows = rows.map(row => row.listingId === owned.listingId ? { ...row, status: 'archived', version: 4 } : row);
    return { data: { success: true, data: { listing: rows[0] } } };
  };
  fireEvent.click(screen.getByRole('button', { name: 'Archive multiple' }));
  let dialog = screen.getByRole('dialog');
  assert.equal(within(dialog).queryByRole('checkbox', { name: 'Restricted pack' }), null);
  assert.equal(within(dialog).getByRole('button', { name: 'Archive selected (0)' }).disabled, true);
  fireEvent.click(within(dialog).getByRole('checkbox', { name: owned.title }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); assert.equal(requests.length, 0);
  fireEvent.click(screen.getByRole('button', { name: 'Archive multiple' })); dialog = screen.getByRole('dialog');
  assert.equal(within(dialog).getByRole('checkbox', { name: owned.title }).checked, false);
  fireEvent.click(within(dialog).getByRole('checkbox', { name: owned.title })); fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Second pack' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Archive selected (2)' }));
  await within(dialog).findByText('Batch finished. Review each result before starting another batch.');
  assert.ok(within(dialog).getByText('Archived. Existing buyers retain access.'));
  assert.ok(within(dialog).getByText('The second listing changed. Refresh before trying again.'));
  assert.deepEqual(requests.map(value => value[1]), [{ status: 'archived', expectedVersion: 3 }, { status: 'archived', expectedVersion: 9 }]);
  assert.equal(requests.length, 2); assert.equal(within(dialog).getByRole('button', { name: 'Archive selected (2)' }).disabled, true);
});

test('changing accounts aborts a batch and prevents queued archive requests and stale outcome messages', async () => {
  let resolveFirst, signal; const calls = [];
  const rows = [{ ...owned, status: 'published' }, { ...owned, listingId: '222222222222222222222222', title: 'Second pack', status: 'published' }];
  mount({ myListingsPage: async () => ({ items: rows, pagination: {} }) }, '/marketplace/manage');
  await screen.findByText('Second pack');
  globalThis.sellerHttp.post = async (path, _body, options) => { calls.push(path); signal = options.signal; return new Promise(resolve => { resolveFirst = resolve; }); };
  fireEvent.click(screen.getByRole('button', { name: 'Archive multiple' }));
  const dialog = screen.getByRole('dialog');
  for (const checkbox of within(dialog).getAllByRole('checkbox')) fireEvent.click(checkbox);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Archive selected (2)' }));
  await waitFor(() => assert.equal(typeof resolveFirst, 'function'));
  globalThis.sellerAuth = { user: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb' } }; rerenderSeller();
  assert.equal(signal.aborted, true);
  await act(async () => {
    resolveFirst({ data: { success: true, data: { listing: { ...rows[0], status: 'archived', version: 4 } } } });
    await new Promise(resolve => setTimeout(resolve, 30));
  });
  assert.equal(calls.length, 1); assert.equal(screen.queryByText('Archived. Existing buyers retain access.'), null);
});
test('unapproved creators see registration guidance and cannot save or submit while private uploads remain available', async () => {
  globalThis.sellerCapabilities = { approved: false, accountState: null, canCreateListing: false, canSubmitListing: false, canStartPayoutOnboarding: false, reasons: ['APPROVAL_REQUIRED'] };
  const calls = mount();
  await screen.findByRole('heading', { name: 'Seller approval required' });
  assert.equal(screen.getByRole('button', { name: 'Save draft' }).disabled, true);
  assert.equal(screen.getByRole('button', { name: 'Submit for review' }).disabled, true);
  assert.equal(screen.getByRole('textbox', { name: /Listing title/ }).matches(':disabled'), true);
  assert.equal(document.querySelector('.marketplace-library input[type="file"]').disabled, false);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  assert.equal(calls.some(call => call[0] === 'create'), false);
});

test('changing creator accounts discards the previous account draft and stops its delayed review submission', async () => {
  let resolveSave, submissions = 0;
  mount({ createListing: async () => new Promise(resolve => { resolveSave = resolve; }),
    transitionListing: async () => { submissions++; } });
  await fillListing();
  fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
  await waitFor(() => assert.equal(typeof resolveSave, 'function'));
  globalThis.sellerAuth = { user: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb' } };
  rerenderSeller();
  await waitFor(() => assert.equal(screen.getByRole('textbox', { name: /Listing title/ }).value, ''));
  resolveSave({ listingId: 'old-account-draft', status: 'draft', version: 0 });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(submissions, 0);
  assert.equal(screen.queryByText('Listing submitted for review.') === null, true);
});

test('live preview follows title, price, license, and actual selected content', async () => {
  mount();
  await fillListing();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Price' }), { target: { value: '12.50' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'License' }), { target: { value: 'team' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Allow original file downloads' }));
  const preview = screen.getByRole('complementary', { name: 'Live preview' });
  assert.ok(within(preview).getByRole('heading', { name: 'Introduction to Algebra' }));
  assert.match(preview.textContent, /12\.50/);
  assert.match(preview.textContent, /Team/);
  assert.match(preview.textContent, /Contents1/);
  assert.match(preview.textContent, /DownloadsAllowed/);
  const audit = await dom.window.axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  assert.deepEqual(Array.from(audit.violations, issue => issue.id), []);
});

test('a failed review submission retains the saved draft ID and retry updates it', async () => {
  let transitions = 0;
  const calls = mount({ transitionListing: async () => {
    if (++transitions === 1) throw new Error('Review is temporarily unavailable');
  } });
  await fillListing();
  const submit = () => fireEvent(screen.getByRole('form', { name: /New listing|Edit draft/ }),
    new dom.window.SubmitEvent('submit', {
      bubbles: true, cancelable: true, submitter: screen.getByRole('button', { name: 'Submit for review' }),
    }));
  submit();
  await screen.findByText(/Draft saved. Review submission failed/);
  assert.equal(screen.getByTestId('seller-location').textContent, '/marketplace/manage/333333333333333333333333/edit');
  assert.equal(calls.filter(([operation]) => operation === 'create').length, 1);
  await screen.findByRole('button', { name: 'Save changes' });
  submit();
  await screen.findByText('Listing submitted for review.');
  assert.equal(calls.filter(([operation]) => operation === 'create').length, 1);
  assert.equal(calls.find(([operation]) => operation === 'update')[1], '333333333333333333333333');
  assert.equal(transitions, 2);
});

test('missing content directs focus to the contents field and prevents a save', async () => {
  const calls = mount();
  await waitFor(() => assert.equal(screen.queryByText('Loading listings…') === null, true));
  fireEvent.change(screen.getByRole('textbox', { name: /Listing title/ }), { target: { value: 'My resource' } });
  fireEvent.submit(screen.getByRole('form', { name: 'New listing' }));
  assert.ok(screen.getByText('Choose at least one quiz or ready resource.'));
  assert.match(document.activeElement.textContent, /Listing contents/);
  assert.deepEqual(calls, []);
});

const owned = { listingId: '111111111111111111111111', title: 'Owned algebra pack', description: 'Original description',
  status: 'draft', version: 3, price: 0, currency: 'USD', category: 'General', subject: '', difficulty: 'All Levels',
  tags: [], licenseType: 'single_user', allowDownload: false, allowReuse: false, coverAssetId: '', previewPages: [],
  contents: [{ contentType: 'quiz', contentId: 'quiz-1' }] };

test('editing a licensed listing sends only permitted changes with its version', async () => {
  const calls = mount({ myListingsPage: async () => ({ items: [{ ...owned, termsLocked: true }], pagination: {} }), getOwnedListing: async () => ({ ...owned, termsLocked: true }) }, '/marketplace/manage');
  fireEvent.click(await screen.findByRole('link', { name: 'Edit', exact: true }));
  await screen.findByRole('form', { name: 'Edit draft' });
  assert.ok(screen.getByRole('spinbutton', { name: 'Price' }).matches(':disabled'));
  fireEvent.change(screen.getByRole('textbox', { name: /Description/ }), { target: { value: 'Refined description' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Edit draft' }));
  await screen.findByText('Draft updated.');
  const update = calls.find(([operation]) => operation === 'update');
  assert.deepEqual(update, ['update', '111111111111111111111111', { description: 'Refined description', expectedVersion: 3 }]);
});

test('listing filters and pagination are requested from the server', async () => {
  const requests = [];
  mount({ myListingsPage: async query => {
    requests.push(query);
    return { items: [{ ...owned, status: query.status === 'published' ? 'published' : 'draft' }],
      pagination: { totalPages: 2, hasNext: query.page === 1 } };
  } }, '/marketplace/manage');
  await screen.findByRole('link', { name: 'Edit', exact: true });
  fireEvent.click(screen.getByRole('link', { name: 'Published', exact: true }));
  await screen.findByRole('button', { name: 'Archive', exact: true });
  assert.equal(requests.at(-1).status, 'published');
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }));
  await screen.findByText('Page 2 of 2');
  await waitFor(() => assert.equal(requests.at(-1).page, 2));
  fireEvent.click(screen.getByRole('link', { name: 'Draft', exact: true }));
  await screen.findByRole('link', { name: 'Edit', exact: true });
  assert.equal(requests.at(-1).page, 1);
  assert.equal(requests.at(-1).status, 'draft');
});

test('draft deletion requires confirmation and includes the listing version', async () => {
  const deletes = [];
  let items = [owned];
  mount({ myListingsPage: async () => ({ items, pagination: {} }), deleteDraft: async (id, version) => {
    deletes.push([id, version]); items = [];
  } }, '/marketplace/manage');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete draft', exact: true }));
  let popup = screen.getByRole('alertdialog');
  assert.match(popup.textContent, /source quizzes and uploaded files will remain/);
  fireEvent.click(within(popup).getByRole('button', { name: 'Cancel', exact: true }));
  assert.deepEqual(deletes, []);
  fireEvent.click(screen.getByRole('button', { name: 'Delete draft', exact: true }));
  popup = screen.getByRole('alertdialog');
  fireEvent.click(within(popup).getByRole('button', { name: 'Delete draft', exact: true }));
  await screen.findByText('Draft deleted. Source content preserved.');
  assert.deepEqual(deletes, [['111111111111111111111111', 3]]);
  assert.equal(screen.queryByRole('alertdialog'), null);
});

test('a notification opens an owned draft and requires a private response before resubmission', async () => {
  const id='0123456789abcdef01234567';
  let current={...owned,listingId:id,verificationResponse:'',moderationFeedback:{decision:'verification_required',notes:'Provide a license statement.',decidedAt:new Date().toISOString()}};
  const writes=[];
  mount({myListingsPage:async()=>({items:[],pagination:{totalPages:0,hasNext:false}}),getOwnedListing:async linked=>{assert.equal(linked,id);return current;},
    updateListing:async(linked,payload)=>{writes.push(['update',linked,payload]);current={...current,...payload,version:4};return current;},
    transitionListing:async(linked,status,version)=>{writes.push(['transition',linked,status,version]);current={...current,status,version:5};return current;},
  },'/marketplace/manage?listingId='+id);
  const response=await screen.findByRole('textbox',{name:'Verification response',exact:true});
  assert.ok(screen.getByRole('heading',{name:'Edit draft',exact:true}));
  const submit=()=>fireEvent(screen.getByRole('form',{name:'Edit draft'}),new dom.window.SubmitEvent('submit',{
    bubbles:true,cancelable:true,submitter:screen.getByRole('button',{name:'Submit for review',exact:true}),
  }));
  submit();assert.equal(writes.length,0);assert.equal(document.activeElement,response);
  assert.equal(response.getAttribute('aria-invalid'),'true');
  fireEvent.change(response,{target:{value:'I own the original teaching material.'}});
  submit();await screen.findByText('Listing submitted for review.');
  assert.deepEqual(writes,[['update',id,{verificationResponse:'I own the original teaching material.',expectedVersion:3}],['transition',id,'pending_review',4]]);
});

test('a restricted listing shows the private reason without creator lifecycle actions', async () => {
  mount({ myListingsPage: async () => ({ items: [{ ...owned, status: 'published', restriction: {
    state: 'taken_down', category: 'security', reason: 'Investigating unsafe resource', changedAt: new Date().toISOString(),
  } }], pagination: {} }) }, '/marketplace/manage');
  await screen.findByText('Marketplace taken down: Investigating unsafe resource');
  for (const name of ['Archive', 'Restore draft', 'Submit', 'Delete draft', 'Edit']) {
    assert.equal(screen.queryByRole('button', { name, exact: true }), null);
  }
});

test('each status URL loads its server filter and has one current native status link', async () => {
  const cases = [
    ['/marketplace/manage', 'all', 'All listings', 'All'],
    ['/marketplace/manage/published', 'published', 'Published listings', 'Published'],
    ['/marketplace/manage/drafts', 'draft', 'Draft listings', 'Draft'],
    ['/marketplace/manage/in-review', 'pending_review', 'Listings in review', 'In Review'],
    ['/marketplace/manage/archived', 'archived', 'Archived listings', 'Archived'],
  ];
  for (const [path, status, title, label] of cases) {
    const requests = [];
    mount({ myListingsPage: async query => { requests.push(query); return { items: [], pagination: {} }; },
      myAssets: async () => assert.fail('listing views must not load editor resources'),
    }, path);
    await waitFor(() => assert.equal(requests.at(-1)?.status, status));
    assert.ok(screen.getByRole('heading', { name: title, exact: true }));
    const filters = screen.getByRole('navigation', { name: 'Listing status' });
    assert.equal(filters.querySelectorAll('[aria-current="page"]').length, 1);
    assert.equal(within(filters).getByRole('link', { name: label, exact: true }).getAttribute('aria-current'), 'page');
    assert.equal(screen.queryByRole('form', { name: 'New listing' }), null);
    assert.equal(screen.queryByRole('heading', { name: 'Resource library' }), null);
    assert.equal(document.title, `${title} | QuizFocus`);
    cleanup();
  }
});

test('List Product has an editor and resources, with no listing status navigation or seller table', async () => {
  let listRequests = 0;
  mount({ myListingsPage: async () => { listRequests++; return { items: [], pagination: {} }; } });
  await screen.findByRole('checkbox', { name: /Algebra practice/ });
  assert.ok(screen.getByRole('form', { name: 'New listing' }));
  assert.ok(screen.getByRole('heading', { name: 'Resource library' }));
  assert.equal(screen.queryByRole('navigation', { name: 'Listing status' }), null);
  assert.equal(screen.queryByRole('heading', { name: 'My listings' }), null);
  assert.equal(listRequests, 0);
  const nav = screen.getByRole('navigation', { name: 'Marketplace', exact: true });
  assert.equal(within(nav).getByRole('link', { name: 'List Product', exact: true }).getAttribute('aria-current'), 'page');
  assert.equal(within(nav).getByRole('link', { name: 'My Listings', exact: true }).hasAttribute('aria-current'), false);
});

test('status and pagination survive browser back/forward and invalid page input is bounded', async () => {
  const requests = [];
  mount({ myListingsPage: async query => { requests.push(query); return { items: [], pagination: { totalPages: 3, hasNext: true } }; } }, '/marketplace/manage/published?page=2');
  await waitFor(() => assert.equal(requests.at(-1)?.page, 2));
  fireEvent.click(screen.getByRole('link', { name: 'Draft', exact: true }));
  await waitFor(() => assert.deepEqual(requests.at(-1), { status: 'draft', page: 1, limit: 20 }));
  assert.equal(screen.getByTestId('seller-location').textContent, '/marketplace/manage/drafts');
  fireEvent.click(screen.getByRole('button', { name: 'Browser back' }));
  await waitFor(() => assert.deepEqual(requests.at(-1), { status: 'published', page: 2, limit: 20 }));
  fireEvent.click(screen.getByRole('button', { name: 'Browser forward' }));
  await waitFor(() => assert.equal(requests.at(-1)?.status, 'draft'));
  cleanup();
  mount({ myListingsPage: async query => { assert.equal(query.page, 1); return { items: [], pagination: {} }; } }, '/marketplace/manage?page=-9');
  await screen.findByText('No listings yet');
});

test('a denied or malformed edit deep link never exposes a new-listing form', async () => {
  const id = '222222222222222222222222';
  const calls = [];
  mount({ getOwnedListing: async linked => { calls.push(linked); throw new Error('Listing not found or access denied'); } }, `/marketplace/manage/${id}/edit`);
  await screen.findByText('Listing not found or access denied');
  assert.deepEqual(calls, [id]);
  assert.equal(screen.queryByRole('button', { name: 'Save draft' }), null);
  assert.equal(screen.queryByRole('textbox', { name: /Listing title/ }), null);
  cleanup();
  mount({ getOwnedListing: async () => assert.fail('invalid IDs must not request a listing') }, '/marketplace/manage/invalid/edit');
  await screen.findByText(/This listing link is invalid/);
  assert.equal(screen.queryByRole('button', { name: 'Save draft' }), null);
});

test('legacy quiz entry links redirect to List Product and preserve the selected quiz', async () => {
  mount({}, '/marketplace/manage?quizId=quiz-1');
  await waitFor(() => assert.equal(screen.getByTestId('seller-location').textContent, '/marketplace/manage/new?quizId=quiz-1'));
  await waitFor(() => assert.match(screen.getByRole('complementary', { name: 'Live preview' }).textContent, /Contents1/));
});

test('creator lifecycle actions use the listing version and open the resulting status view', async () => {
  const cases = [
    ['draft', '/marketplace/manage/drafts', 'Submit', 'pending_review', '/marketplace/manage/in-review', 'Submitted for review'],
    ['pending_review', '/marketplace/manage/in-review', 'Recall draft', 'draft', '/marketplace/manage/drafts', 'Review submission recalled to draft'],
    ['published', '/marketplace/manage/published', 'Archive', 'archived', '/marketplace/manage/archived', 'Listing archived. Existing buyers retain access.'],
    ['archived', '/marketplace/manage/archived', 'Restore draft', 'draft', '/marketplace/manage/drafts', 'Listing restored to draft. Submit for review before publishing.'],
    ['rejected', '/marketplace/manage', 'Restore draft', 'draft', '/marketplace/manage/drafts', 'Listing restored to draft. Submit for review before publishing.'],
  ];
  for (const [status, path, action, next, destination, confirmation] of cases) {
    let listing = { ...owned, status };
    const writes = [];
    mount({ myListingsPage: async () => ({ items: [listing], pagination: {} }),
      transitionListing: async (id, target, version) => { writes.push([id, target, version]); listing = { ...listing, status: target, version: version + 1 }; return listing; },
    }, path);
    await screen.findByRole('button', { name: action, exact: true });
    assert.deepEqual(writes, [], 'visiting a status view must not mutate it');
    fireEvent.click(screen.getByRole('button', { name: action, exact: true }));
    await waitFor(() => assert.equal(screen.getByTestId('seller-location').textContent, destination));
    await screen.findByText(confirmation);
    assert.deepEqual(writes, [[owned.listingId, next, owned.version]]);
    cleanup();
  }
});

test('published, in-review and restricted owned links show read-only status guidance', async () => {
  for (const status of ['published', 'pending_review', 'draft']) {
    const listing = { ...owned, status, ...(status === 'draft' ? { restriction: { state: 'taken_down', reason: 'Rights review required' } } : {}) };
    mount({ getOwnedListing: async () => listing }, `/marketplace/manage/${owned.listingId}/edit`);
    await screen.findByRole('heading', { name: 'This listing is read-only' });
    assert.equal(screen.queryByRole('textbox', { name: /Listing title/ }), null);
    assert.equal(screen.queryByRole('button', { name: 'Save changes', exact: true }), null);
    assert.equal(screen.queryByRole('button', { name: 'Submit for review', exact: true }), null);
    const target = status === 'pending_review' ? '/marketplace/manage/in-review' : status === 'published' ? '/marketplace/manage/published' : '/marketplace/manage/drafts';
    assert.equal(screen.getByRole('link', { name: /Manage this listing’s status/ }).getAttribute('href'), target);
    cleanup();
  }
});

test('saving archived changes preserves its state and returns to Archived rather than Draft', async () => {
  const listing = { ...owned, status: 'archived' };
  const writes = [];
  mount({ getOwnedListing: async () => listing,
    updateListing: async (id, payload) => { writes.push(payload); return { ...listing, ...payload, version: 4 }; },
    transitionListing: async () => assert.fail('saving must not silently restore or publish an archived listing'),
  }, `/marketplace/manage/${owned.listingId}/edit`);
  await screen.findByRole('form', { name: 'Edit draft' });
  fireEvent.change(screen.getByRole('textbox', { name: /Description/ }), { target: { value: 'Updated archived description' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Edit draft' }));
  await screen.findByText('Listing updated.');
  assert.equal(screen.getByTestId('seller-location').textContent, '/marketplace/manage/archived');
  assert.deepEqual(writes, [{ description: 'Updated archived description', expectedVersion: 3 }]);
});

test('deleting the last draft on a page returns to a valid page instead of showing a false empty library', async () => {
  let deleted = false;
  const pages = [];
  mount({ myListingsPage: async query => {
    pages.push(query.page);
    return { items: deleted && query.page === 2 ? [] : [owned], pagination: { totalPages: deleted ? 1 : 2, hasNext: false } };
  }, deleteDraft: async () => { deleted = true; } }, '/marketplace/manage/drafts?page=2');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete draft', exact: true }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete draft', exact: true }));
  await waitFor(() => assert.equal(screen.getByTestId('seller-location').textContent, '/marketplace/manage/drafts'));
  await screen.findByRole('link', { name: 'Edit', exact: true });
  assert.equal(pages.at(-1), 1);
});

test('a reloaded saved draft resumes through its owned URL without another create', async () => {
  const id = '333333333333333333333333';
  const calls = mount({ getOwnedListing: async () => ({ ...owned, listingId: id }),
    createListing: async () => assert.fail('resuming a saved draft cannot create another listing'),
  }, `/marketplace/manage/${id}/edit`);
  await screen.findByRole('form', { name: 'Edit draft' });
  fireEvent.submit(screen.getByRole('form', { name: 'Edit draft' }));
  await screen.findByText('Draft updated.');
  assert.equal(calls[0][0], 'update');
  assert.equal(calls[0][1], id);
});

test('an ambiguous review failure confirms the server submission without patching published or in-review contents', async () => {
  const writes = [];
  mount({ getOwnedListing: async () => ({ ...owned, status: 'pending_review', version: 4 }),
    updateListing: async () => assert.fail('an in-review listing must never be patched'),
    transitionListing: async (...args) => { writes.push(args); return { ...owned, status: 'pending_review', version: 4 }; },
  }, { pathname: `/marketplace/manage/${owned.listingId}/edit`, state: { listingError: 'Draft saved. Review submission failed. Temporary revision failure.' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Retry review submission' }));
  await screen.findByText('Review submission confirmed.');
  assert.deepEqual(writes, [[owned.listingId, 'pending_review', 4]]);
  assert.equal(screen.getByTestId('seller-location').textContent, '/marketplace/manage/in-review');
});
