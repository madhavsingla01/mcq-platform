import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Buyer resources</title><body></body></html>', { url: 'http://localhost:5173' });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { MemoryRouter, Routes, Route } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, waitFor } = require('@testing-library/react');
const bundles = await Promise.all(['src/components/marketplace/LicensedSpreadsheetViewer.tsx', 'src/pages/marketplace/ListingDetailsPage.jsx',
  'src/components/social/ShareModal.jsx'].map(entry =>
  build({ absWorkingDir: fileURLToPath(app), entryPoints: [entry], write: false, bundle: true, jsx: 'automatic', platform: 'node', format: 'cjs',
    external: ['react', 'react/jsx-runtime', 'react-router-dom', 'axios'], loader: { '.css': 'empty' },
    plugins: [{ name: 'buyer-api', setup(build) {
      build.onResolve({ filter: /api\/axios$|services\/marketplace\.service$|store\/authStore$/ }, ({ path }) => ({ path, namespace: 'buyer-api' }));
      build.onLoad({ filter: /.*/, namespace: 'buyer-api' }, ({ path }) => ({ contents: path.endsWith('authStore')
        ? 'export const useAuthStore = selector => { const state=globalThis.buyerAuthState ?? {isAuthenticated:true,user:{_id:"abcdef0123456789abcdef01"}};return selector?selector(state):state;};'
        : path.endsWith('marketplace.service') ? 'export default globalThis.buyerMarket;' : 'export default globalThis.buyerHttp;' }));
    } }],
  })));
function component(index) {
  const current = { exports: {} };
  new Function('require', 'module', bundles[index].outputFiles[0].text)(require, current);
  return current.exports.default;
}
const assetId = '01234567-89ab-4def-8123-456789abcdef';
const listingId = '0123456789abcdef01234567', quizId = 'abcdef0123456789abcdef01';
const sheetData = params => ({ assetId, name: 'Workbook.xlsx', sheet: params.sheet, page: params.page, columnPage: params.columnPage,
  sheets: [{ index: 0, name: 'Practice', rows: 75, columns: 25 }, { index: 1, name: 'Solutions', rows: 1, columns: 1 }],
  totalRows: params.sheet === 0 ? 75 : 1, totalColumns: params.sheet === 0 ? 25 : 1,
  headers: ['Prompt', 'Answer'], rows: [[`Licensed page ${params.sheet}/${params.page}/${params.columnPage}`, 'Four']],
  rowLimit: 50, columnLimit: 20, rowCap: 10000, cellLimit: 512, limited: false });
afterEach(() => { cleanup(); delete globalThis.buyerHttp; delete globalThis.buyerMarket; delete globalThis.buyerAuthState; });
after(() => dom.window.close());

test('licensed spreadsheet navigates sheets, rows and columns through authenticated requests', async () => {
  const requests = [];
  globalThis.buyerHttp = { get: async (url, options) => {
    requests.push([url, options.params]); return { data: { success: true, data: sheetData(options.params) } };
  } };
  render(React.createElement(component(0), { assetId, listingId, onClose() {} }));
  await screen.findByText('Licensed page 0/0/0');
  fireEvent.click(screen.getByRole('button', { name: 'Next rows', exact: true }));
  await screen.findByText('Licensed page 0/1/0');
  fireEvent.click(screen.getByRole('button', { name: 'Next columns', exact: true }));
  await screen.findByText('Licensed page 0/1/1');
  fireEvent.change(screen.getByRole('combobox', { name: 'Worksheet' }), { target: { value: '1' } });
  await screen.findByText('Licensed page 1/0/0');
  assert.deepEqual(requests.at(-1)[1], { listingId, sheet: 1, page: 0, columnPage: 0 });
  assert.ok(screen.getByRole('region', { name: /Solutions.*licensed content/ }));
});

test('a revoked license clears previously visible spreadsheet cells', async () => {
  let revoked = false;
  globalThis.buyerHttp = { get: async (_, options) => {
    if (revoked) throw { isAxiosError: true, response: { status: 403 } };
    return { data: { success: true, data: sheetData(options.params) } };
  } };
  render(React.createElement(component(0), { assetId, listingId, onClose() {} }));
  await screen.findByText('Licensed page 0/0/0');
  revoked = true;
  fireEvent.click(screen.getByRole('button', { name: 'Next rows', exact: true }));
  await screen.findByText('Your access to this resource is no longer available.');
  assert.equal(screen.queryByText('Four'), null);
});

function mountDetails({ verifiedAccess = false, checkout = true, configured = true, resourceKind, shareable = false, initialAccess = false, failFirstDetails = false } = {}) {
  let permitted = initialAccess;
  let detailRequests = 0;
  globalThis.buyerMarket = {
    commerceConfig: async () => ({ checkoutAvailable: configured }),
    getListingDetails: async () => {
      if (failFirstDetails && ++detailRequests === 1) throw { status: 503, message: 'Service unavailable' };
      return { data: { listing: { listingId, title: 'Licensed practice quiz', description: 'Practice safely',
        price: 9.99, currency: 'USD', isFree: false, shareable, contents: [{ title: 'Practice quiz', contentType: resourceKind ? 'resource' : 'quiz', kind: resourceKind }], previews: [] } } };
    },
    getListingAccess: async () => ({ access: { state: permitted ? 'active' : checkout ? 'payment_pending' : 'purchase_required',
      canView: permitted, canDownload: false }, contents: permitted ? [{ contentType: resourceKind ? 'resource' : 'quiz', contentId: resourceKind ? assetId : quizId }] : [] }),
    personalizedPreview: async () => [], getRelatedListings: async () => [],
    reconcileMyOrder: async () => { permitted = verifiedAccess; return { orderId: quizId, listingId, status: 'completed' }; },
    purchaseHistory: async () => [],
  };
  const Page = component(1);
  const tree = () => React.createElement(MemoryRouter, { initialEntries: [`/marketplace/${listingId}${checkout ? '?checkout=success&order=' + quizId : ''}`] },
    React.createElement(Routes, null, React.createElement(Route, { path: '/marketplace/:listingId', element: React.createElement(Page) })));
  const view = render(tree());
  return () => view.rerender(tree());
}

test('temporary preview failure preserves a verified license and permits retry', async () => {
  mountDetails({ initialAccess: true, checkout: false });
  globalThis.buyerMarket.personalizedPreview = async () => { throw { response: { status: 503 } }; };
  await screen.findByText('The preview could not load. You can still open your licensed content.');
  assert.equal(screen.getByRole('link', { name: 'Open quiz runner' }).getAttribute('href'), '/quiz/' + quizId);
  globalThis.buyerMarket.personalizedPreview = async () => [];
  fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }));
  await waitFor(() => assert.equal(screen.queryByText('The preview could not load. You can still open your licensed content.') === null, true));
  await screen.findByRole('link', { name: 'Open quiz runner' });
});

test('a denied protected preview clears previously verified access', async () => {
  mountDetails({ initialAccess: true, checkout: false });
  globalThis.buyerMarket.personalizedPreview = async () => { throw { response: { status: 403 } }; };
  await waitFor(() => assert.equal(screen.queryByText('Loading listing details...') === null, true));
  await waitFor(() => assert.equal(screen.queryByRole('link', { name: 'Open quiz runner' }) === null, true));
});

test('listing outages are retryable and do not masquerade as missing content', async () => {
  mountDetails({ checkout: false, failFirstDetails: true });
  await screen.findByRole('heading', { name: 'Listing could not load' });
  assert.equal(screen.queryByRole('heading', { name: 'Listing Not Found' }) === null, true);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('heading', { name: 'Licensed practice quiz' });
});

test('an account change discards protected content and ignores an old document response', async () => {
  let resolveDocument;
  globalThis.buyerHttp = { get: async () => new Promise(resolve => { resolveDocument = resolve; }) };
  const rerender = mountDetails({ initialAccess: true, checkout: false, resourceKind: 'json' });
  globalThis.buyerMarket.assetAccess = async () => ({ accessUrl: `/api/v1/media/assets/${assetId}/content` });
  fireEvent.click(await screen.findByRole('button', { name: 'Open JSON document' }));
  await waitFor(() => assert.equal(typeof resolveDocument, 'function'));
  globalThis.buyerAuthState = { isAuthenticated: true, user: { _id: 'abcdef0123456789abcdef02' } };
  globalThis.buyerMarket.getListingAccess = async () => ({ access: { state: 'purchase_required', canView: false, canDownload: false }, contents: [] });
  rerender();
  await screen.findByRole('heading', { name: 'Licensed practice quiz' });
  resolveDocument({ data: new Blob(['private earlier-account notes'], { type: 'application/json' }) });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(screen.queryByText('private earlier-account notes') === null, true);
  assert.equal(screen.queryByRole('button', { name: 'Open JSON document' }) === null, true);
});

test('checkout return parameters and payment status alone never grant content access', async () => {
  mountDetails();
  fireEvent.click(await screen.findByRole('button', { name: 'Check payment status', exact: true }));
  await screen.findByText('Payment verified. Checking your current license.');
  assert.equal(screen.queryByRole('link', { name: 'Open quiz runner' }), null);
});

test('verified payment recovery opens the existing quiz runner only after license verification', async () => {
  mountDetails({ verifiedAccess: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Check payment status', exact: true }));
  const open = await screen.findByRole('link', { name: 'Open quiz runner' });
  assert.equal(open.getAttribute('href'), '/quiz/' + quizId);
});

test('unconfigured checkout remains explicitly unavailable', async () => {
  mountDetails({ checkout: false, configured: false });
  const checkout = await screen.findByRole('button', { name: 'Checkout needs Stripe test configuration', exact: true });
  assert.equal(checkout.disabled, true);
  assert.equal(screen.queryByRole('link', { name: 'Open quiz runner' }), null);
});

test('public listing sharing reuses ordinary link messages without quiz IDs, resource IDs or access grants', async () => {
  const requests = [];
  globalThis.buyerHttp = { get: async url => {
    assert.equal(url, '/social/share-contacts');
    return { data: { data: { contacts: [{ _id: quizId, name: 'Connection', username: 'connection' }], frequentlyConnected: [] } } };
  }, post: async (url, body) => { requests.push([url, body]); return { data: { success: true } }; } };
  mountDetails({ shareable: true, checkout: false });
  fireEvent.click(await screen.findByRole('button', { name: 'Share listing', exact: true }));
  assert.ok(screen.getByRole('dialog', { name: 'Share listing' }));
  assert.ok(screen.getByText('Sharing a listing link does not grant access to its content.'));
  fireEvent.click(await screen.findByRole('checkbox', { name: /Connection/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Optional message' }), { target: { value: 'Practice together' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Share listing' }) === null, true));
  assert.match(requests[0][1].clientMessageId, /^[a-f\d-]{36}$/i);
  const { clientMessageId, ...payload } = requests[0][1];
  assert.deepEqual([requests[0][0], payload], ['/messages/start', { recipientId: quizId, initialMessage: 'Practice together',
    link: `http://localhost:5173/marketplace/${listingId}` }]);
});

test('a failed listing share retries the same message identity for the selected recipient', async () => {
  const requests = [];
  globalThis.buyerHttp = { get: async () => ({ data: { data: { contacts: [{ _id: quizId, name: 'Connection' }] } } }),
    post: async (url, body) => { requests.push(body); if (requests.length === 1) throw new Error('Lost acknowledgement'); return {}; } };
  mountDetails({ shareable: true, checkout: false });
  fireEvent.click(await screen.findByRole('button', { name: 'Share listing', exact: true }));
  fireEvent.click(await screen.findByRole('checkbox', { name: /Connection/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Send (1)' }).disabled, false));
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Share listing' }) === null, true));
  assert.equal(requests.length, 2); assert.equal(requests[0].clientMessageId, requests[1].clientMessageId);
});

test('private or restricted listing details have no public sharing entry point', async () => {
  mountDetails({ shareable: false, checkout: false });
  await screen.findByRole('heading', { name: 'Licensed practice quiz' });
  assert.equal(screen.queryByRole('button', { name: 'Share listing', exact: true }), null);
});

for (const variant of ['quiz', 'comment', 'profile', 'forward']) {
  test(`native sharing preserves the existing ${variant} request path`, async () => {
    const requests = [], forwarded = [];
    globalThis.buyerHttp = { get: async () => ({ data: { data: { contacts: [{ _id: quizId, name: 'Connection' }] } } }),
      post: async (url, body) => { requests.push([url, body]); return {}; } };
    const props = { isOpen: true, onClose() {} };
    if (variant === 'quiz') props.quiz = { _id: listingId, title: 'Existing quiz' };
    if (variant === 'comment') props.comment = { _id: quizId, quiz: listingId, author: { username: 'author' }, body: 'Existing comment' };
    if (variant === 'profile') props.profile = { title: 'Existing profile', url: 'http://localhost:5173/@author' };
    if (variant === 'forward') props.forward = { title: 'Existing message', preview: 'Forwarded body', send: async recipient => { forwarded.push(recipient); } };
    render(React.createElement(component(2), props));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Connection/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
    if (variant === 'forward') {
      await waitFor(() => assert.equal(forwarded.length, 1)); assert.deepEqual(forwarded, [quizId]); assert.equal(requests.length, 0);
    } else {
      await waitFor(() => assert.equal(requests.length, 1));
      assert.equal(requests[0][0], '/messages/start'); assert.equal(requests[0][1].recipientId, quizId);
      if (variant === 'profile') { assert.equal(requests[0][1].link, props.profile.url); assert.equal(requests[0][1].quizId, undefined); }
      else { assert.equal(requests[0][1].quizId, listingId); assert.equal(requests[0][1].link, undefined); }
      if (variant === 'comment') assert.equal(requests[0][1].commentId, quizId);
    }
  });
}

test('licensed JSON is displayed as plain text through the protected same-origin route', async () => {
  const requests = [];
  globalThis.buyerHttp = { get: async url => {
    requests.push(url);
    return { data: new Blob(['{"notes":"<img src=x onerror=alert(1)>"}'], { type: 'application/json' }) };
  } };
  mountDetails({ verifiedAccess: true, resourceKind: 'json' });
  globalThis.buyerMarket.assetAccess = async () => ({ accessUrl: `/api/v1/media/assets/${assetId}/content?grant=fixture` });
  fireEvent.click(await screen.findByRole('button', { name: 'Check payment status', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open JSON document', exact: true }));
  await screen.findByText('{"notes":"<img src=x onerror=alert(1)>"}');
  assert.deepEqual(requests, [`/media/assets/${assetId}/content?grant=fixture`]);
  assert.equal(document.querySelector('pre img'), null);
});

test('a resource access grant cannot redirect an authenticated fetch to another origin or asset', async () => {
  let requests = 0;
  globalThis.buyerHttp = { get: async () => { requests++; throw new Error('Unexpected fetch'); } };
  mountDetails({ verifiedAccess: true, resourceKind: 'json' });
  globalThis.buyerMarket.assetAccess = async () => ({ accessUrl: `https://example.com/api/v1/media/assets/${assetId}/content` });
  fireEvent.click(await screen.findByRole('button', { name: 'Check payment status', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open JSON document', exact: true }));
  await screen.findByText('Invalid resource access destination');
  globalThis.buyerMarket.assetAccess = async () => ({ accessUrl: '/api/v1/media/assets/other-resource/content' });
  fireEvent.click(screen.getByRole('button', { name: 'Open JSON document', exact: true }));
  await screen.findByText('Invalid resource access destination');
  assert.equal(requests, 0);
});
