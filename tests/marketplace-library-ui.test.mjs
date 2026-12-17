import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom');
const { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>My Library</title><body></body></html>', {
  url: 'http://localhost:5173', pretendToBeVisual: true,
});
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
// jsdom has no layout; provide a visible anchor for the shared portal dropdown.
Object.defineProperty(document.documentElement, 'clientWidth', { value: 1280 });
Object.defineProperty(document.documentElement, 'clientHeight', { value: 900 });
// Content has a real scroll height in browsers; CSS is intentionally omitted by this test bundle.
Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollHeight', { configurable: true,
  get() { return this.classList.contains('g2-select-options-list') ? 200 : 0; },
});
dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({
  top: 100, left: 100, right: 300, bottom: 140, width: 200, height: 40,
});
const React = require('react');
const { MemoryRouter } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, waitFor, act } = require('@testing-library/react');
const built = await build({ absWorkingDir: fileURLToPath(app), entryPoints: ['src/pages/marketplace/MarketplaceLibraryPage.jsx'],
  write: false, bundle: true, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'], loader: { '.css': 'empty' },
  plugins: [{ name: 'library-api', setup(build) {
    build.onResolve({ filter: /services\/marketplace\.service$|store\/authStore$|api\/axios$/ }, ({ path }) => ({ path, namespace: 'library-api' }));
    build.onLoad({ filter: /.*/, namespace: 'library-api' }, ({ path }) => ({ contents: path.endsWith('authStore')
      ? 'export const useAuthStore=selector=>selector(globalThis.libraryAuthState ?? {user:{_id:"aaaaaaaaaaaaaaaaaaaaaaaa"}});'
      : path.endsWith('axios') ? 'export default globalThis.libraryHttp;' : 'export default globalThis.libraryApi;' }));
  } }],
});
function mount(overrides = {}) {
  globalThis.libraryHttp ??= { get: async () => { throw new Error('Unexpected purchase history request'); } };
  globalThis.libraryApi = { getUserEntitlements: async () => ({ data: { entitlements: [], pagination: {} } }),
    purchaseHistory: async () => [], ...overrides };
  const current = { exports: {} };
  new Function('require', 'module', built.outputFiles[0].text)(require, current);
  const tree = () => React.createElement(MemoryRouter, null, React.createElement(current.exports.default));
  const view = render(tree());
  return () => view.rerender(tree());
}
afterEach(() => { cleanup(); delete globalThis.libraryApi; delete globalThis.libraryAuthState; delete globalThis.libraryHttp; });
after(() => dom.window.close());

test('revoked licenses retain private history and reject a mismatched version response without restoring access', async () => {
  const listingId = '111111111111111111111111', versionId = '222222222222222222222222', requests = [];
  const version = { versionId, hash: 'a'.repeat(64), createdAt: '2026-11-24T00:00:00.000Z', snapshot: { schemaVersion: 1,
    listingId, sellerId: '333333333333333333333333', listingRevision: 1, title: 'Original purchase title', description: 'Original license description',
    amountMinor: 1234, currency: 'INR', licenseType: 'team', allowDownload: true, allowReuse: false,
    sourceBinding: 'live_source_references', contents: [{ contentType: 'quiz', contentId: '444444444444444444444444' }] } };
  let mismatched = true;
  globalThis.libraryHttp = { get: async (path, options) => { requests.push([path, options.skipAuthRefresh]); return { data: { success: true, data: {
    version: mismatched ? { ...version, snapshot: { ...version.snapshot, listingId: '666666666666666666666666' } } : version,
  } } }; } };
  mount({ getUserEntitlements: async () => ({ data: { entitlements: [{ entitlementId: '555555555555555555555555', listingId, purchaseVersionId: versionId,
    status: 'revoked', licenseType: 'team', listing: { title: 'Current title' } }], pagination: {} } }) });
  fireEvent.click(await screen.findByRole('button', { name: 'Purchase terms for Current title' }));
  await screen.findByText('Purchase terms could not be confirmed. Try again.'); assert.equal(screen.queryByText('Original purchase title'), null);
  mismatched = false; fireEvent.click(screen.getByRole('button', { name: 'Retry purchase terms' }));
  await screen.findByText('Original purchase title'); assert.ok(screen.getByRole('dialog', { name: 'Recorded purchase terms' }));
  assert.equal(screen.queryByRole('link', { name: /Open resource/ }), null);
  assert.deepEqual(requests, Array.from({ length: 2 }, () => [`/marketplace/listings/${listingId}/purchase-versions/${versionId}`, true]));
  fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true })); assert.equal(screen.queryByRole('dialog'), null);
});

test('account changes abort an open terms request and discard any delayed historical response', async () => {
  let resolveRequest, signal;
  globalThis.libraryHttp = { get: async (_path, options) => { signal = options.signal; return new Promise(resolve => { resolveRequest = resolve; }); } };
  const rerender = mount({ getUserEntitlements: async () => ({ data: { entitlements: [{ entitlementId: '555555555555555555555555',
    listingId: '111111111111111111111111', purchaseVersionId: '222222222222222222222222', status: 'expired', listing: { title: 'Old account resource' } }], pagination: {} } }) });
  fireEvent.click(await screen.findByRole('button', { name: 'Purchase terms for Old account resource' }));
  await waitFor(() => assert.equal(typeof resolveRequest, 'function'));
  globalThis.libraryAuthState = { user: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb' } }; rerender();
  assert.equal(signal.aborted, true);
  await act(async () => { resolveRequest({ data: { success: true, data: { version: {} } } }); });
  assert.equal(screen.queryByRole('dialog'), null); assert.equal(screen.queryByText('Purchase terms could not be confirmed. Try again.'), null);
});

test('library failures remain visible and retry does not invent an empty result', async () => {
  let calls = 0;
  mount({ getUserEntitlements: async () => {
    if (++calls === 1) throw new Error('Library service unavailable');
    return { data: { entitlements: [], pagination: {} } };
  } });
  await screen.findByRole('alert');
  assert.equal(screen.queryByText('No resources in this selection'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Try again', exact: true }));
  await screen.findByText('No resources in this selection');
  assert.equal(calls, 2);
});

test('effective license filters, pagination and open links use server state', async () => {
  const requests = [];
  mount({ getUserEntitlements: async query => {
    requests.push(query);
    const status = query.status || 'active';
    return { data: { entitlements: [{ entitlementId: 'license-1', listingId: 'listing-1', status,
      licenseType: 'single_user', listing: { title: 'Purchased workbook' } }],
    pagination: { totalPages: 2, hasNext: query.page === 1 } } };
  } });
  const open = await screen.findByRole('link', { name: 'Open resource' });
  assert.equal(open.getAttribute('href'), '/marketplace/listing-1');
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }));
  await waitFor(() => assert.equal(requests.at(-1).page, 2));
  fireEvent.click(screen.getByRole('button', { name: 'Library access' }));
  const dropdown = await screen.findByRole('listbox');
  const height = Number.parseFloat(dropdown.style.maxHeight);
  assert.ok(Number.isFinite(height) && height > 0 && height < document.documentElement.clientHeight,
    'Empty computed padding/border values must not create an invalid or off-screen dropdown height');
  fireEvent.click(await screen.findByRole('option', { name: 'Expired', exact: true }));
  await screen.findByText('Expired license');
  assert.equal(requests.at(-1).page, 1);
  assert.equal(requests.at(-1).status, 'expired');
  assert.equal(screen.queryByRole('link', { name: 'Open resource' }), null);
});

test('purchase history failures do not appear as a successful empty history', async () => {
  mount({ purchaseHistory: async () => { throw new Error('Service unavailable'); } });
  await screen.findByText('Purchase history could not load. Try again.');
  assert.equal(screen.queryByText('No paid orders yet.'), null);
  assert.ok(screen.getByRole('button', { name: 'Retry purchase history', exact: true }));
});

test('takedowns retain the license record but offer no resource access link', async () => {
  mount({ getUserEntitlements: async () => ({ data: { entitlements: [{ entitlementId: 'license-1', listingId: 'listing-1',
    status: 'active', availability: 'taken_down', listing: { title: 'Held workbook' } }], pagination: {} } }) });
  await screen.findByText('Resource taken down for review. Your license is retained.');
  assert.ok(screen.getByText('Active license'));
  assert.equal(screen.queryByRole('link', { name: 'Open resource' }), null);
});

const license = title => ({ data: { entitlements: [{ entitlementId: title, listingId: title, status: 'active',
  listing: { title } }], pagination: {} } });
const order = title => ({ orderId: title, title, status: 'completed', currency: 'USD', amountMinor: 999, receiptUrl: '/receipt' });
const receipt = value => ({ receiptNumber: value, listing: value, status: 'completed', currency: 'USD', subtotalMinor: 999, taxMinor: 0, totalMinor: 999 });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('changing accounts immediately clears loaded licenses, orders and receipts while the new account loads', async () => {
  const rerender = mount({ getUserEntitlements: async () => license('Account A private workbook'),
    purchaseHistory: async () => [order('Account A order')], receipt: async () => receipt('Account A receipt') });
  await screen.findByText('Account A private workbook');
  fireEvent.click(await screen.findByRole('button', { name: 'View receipt' }));
  await screen.findByRole('heading', { name: 'Receipt Account A receipt' });
  const licenses = deferred(), history = deferred();
  globalThis.libraryApi.getUserEntitlements = async () => licenses.promise;
  globalThis.libraryApi.purchaseHistory = async () => history.promise;
  globalThis.libraryAuthState = { user: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb' } };
  rerender();
  assert.equal(screen.queryByText('Account A private workbook') === null, true);
  assert.equal(screen.queryByText('Account A order') === null, true);
  assert.equal(screen.queryByRole('heading', { name: 'Receipt Account A receipt' }) === null, true);
  await act(async () => { licenses.resolve({ data: { entitlements: [], pagination: {} } }); history.resolve([]); });
  await screen.findByText('No resources in this selection');
});

test('an account switch aborts pending reads and ignores old license and purchase-history responses', async () => {
  const licenses = deferred(), history = deferred(), signals = [];
  const rerender = mount({ getUserEntitlements: async (_query, options) => { signals.push(options.signal); return licenses.promise; },
    purchaseHistory: async options => { signals.push(options.signal); return history.promise; } });
  globalThis.libraryApi.getUserEntitlements = async () => license('Account B workbook');
  globalThis.libraryApi.purchaseHistory = async () => [order('Account B order')];
  globalThis.libraryAuthState = { user: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb' } };
  rerender();
  await screen.findByText('Account B workbook');
  assert.equal(signals.length, 2); assert.equal(signals.every(signal => signal.aborted), true);
  await act(async () => { licenses.resolve(license('Account A private workbook')); history.resolve([order('Account A order')]); });
  assert.equal(screen.queryByText('Account A private workbook') === null, true);
  assert.equal(screen.queryByText('Account A order') === null, true);
  assert.ok(screen.getByText('Account B workbook'));
});

test('an account switch cancels a pending receipt and ignores its late response', async () => {
  const pending = deferred(); let signal;
  const rerender = mount({ purchaseHistory: async () => [order('Account A order')],
    receipt: async (_id, options) => { signal = options.signal; return pending.promise; } });
  fireEvent.click(await screen.findByRole('button', { name: 'View receipt' }));
  globalThis.libraryApi.purchaseHistory = async () => [];
  globalThis.libraryAuthState = { user: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb' } };
  rerender();
  await screen.findByText('No paid orders yet.');
  assert.equal(signal.aborted, true);
  await act(async () => pending.resolve(receipt('Account A receipt')));
  assert.equal(screen.queryByRole('region', { name: 'Order receipt' }) === null, true);
});

test('a later receipt selection wins even when an earlier request finishes last', async () => {
  const pending = deferred(); let firstSignal;
  mount({ purchaseHistory: async () => [order('First order'), order('Second order')],
    receipt: async (id, options) => {
      if (id === 'First order') { firstSignal = options.signal; return pending.promise; }
      return receipt('Second receipt');
    } });
  const buttons = await screen.findAllByRole('button', { name: 'View receipt' });
  fireEvent.click(buttons[0]); fireEvent.click(buttons[1]);
  await screen.findByRole('heading', { name: 'Receipt Second receipt' });
  assert.equal(firstSignal.aborted, true);
  await act(async () => pending.resolve(receipt('First receipt')));
  assert.equal(screen.queryByRole('heading', { name: 'Receipt First receipt' }) === null, true);
  assert.ok(screen.getByRole('heading', { name: 'Receipt Second receipt' }));
});
