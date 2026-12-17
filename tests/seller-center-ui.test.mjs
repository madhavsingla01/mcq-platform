import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const app = new URL('../apps/desktop-web/', import.meta.url), require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Seller Center tests</title><body></body></html>', { url: 'http://localhost', runScripts: 'outside-only' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = callback => setTimeout(callback, 0);
dom.window.HTMLCanvasElement.prototype.getContext = () => null;
const React = require('react'), { MemoryRouter } = require('react-router-dom');
const { render, screen, fireEvent, waitFor, cleanup, act } = require('@testing-library/react');
const built = await build({ absWorkingDir: fileURLToPath(app),
  stdin: { contents: "export { default as Center } from './src/pages/marketplace/SellerCenterPage'; export { default as Editor } from './src/pages/marketplace/SellerStoreEditorPage';", resolveDir: fileURLToPath(app) },
  write: false, bundle: true, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-router-dom'], loader: { '.css': 'empty' },
  plugins: [{ name: 'isolated-seller-ui', setup(builder) {
    builder.onResolve({ filter: /services\/(seller-center\.service|media\.service)$|store\/authStore$|useSellerCapabilities$|components\/marketplace\/MarketplaceNavigation$/ }, ({ path }) => ({ path, namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents:
      path.endsWith('authStore') ? 'export const useAuthStore = () => globalThis.centerAuth;'
        : path.endsWith('useSellerCapabilities') ? 'export const useSellerCapabilities = () => globalThis.centerAccess;'
        : path.endsWith('MarketplaceNavigation') ? 'export default function Navigation(){return null}'
          : path.includes('media.service') ? 'export const MediaService = globalThis.centerMedia;'
            : 'export const sellerCenterApi = globalThis.centerApi; export const sellerFailure = e => e.message || "Unavailable";',
    }));
  } }],
});
dom.window.eval(await readFile(require.resolve('axe-core/axe.min.js'), 'utf8'));
const owner = '111111111111111111111111';
const fields = { name: 'Learning store', description: '', logoAssetId: null, bannerAssetId: null, categories: [], featuredListingIds: [],
  supportEmail: null, supportUrl: null, policies: { about: '', refunds: '', support: '' }, isPublished: false };
function storeData(canManage = true) { return { store: { storeId: '222222222222222222222222', slug: 'learning-store', version: 7, fields: structuredClone(fields), updatedAt: new Date().toISOString() },
  reservation: { name: fields.name, slug: 'learning-store' }, accountState: canManage ? 'ACTIVE' : 'SUSPENDED', canManage }; }
function mount(page, api = {}, access = { capabilities: { approved: true }, loading: false, error: '', reload: () => {} }) {
  globalThis.centerAuth = { user: { _id: owner }, isAuthenticated: true, isLoading: false };
  globalThis.centerAccess = access;
  globalThis.centerApi = { store: async () => storeData(), featuredOptions: async () => ({ items: [], hasNext: false }), ...api };
  globalThis.centerMedia = {};
  const module = { exports: {} }; new Function('require', 'module', built.outputFiles[0].text)(require, module);
  const tree = () => React.createElement(MemoryRouter, null, React.createElement('main', null, React.createElement(module.exports[page])));
  const view = render(tree()); return () => view.rerender(tree());
}
afterEach(() => { cleanup(); delete globalThis.centerAuth; delete globalThis.centerApi; delete globalThis.centerMedia; delete globalThis.centerAccess; });
after(() => dom.window.close());

test('applicants and failed permission checks never mount approval-only reports or storefront requests', async () => {
  let requests = 0;
  for (const page of ['Center', 'Editor']) {
    const rerender = mount(page, { store: async () => { requests++; return storeData(); }, overview: async () => { requests++; } },
      { capabilities: null, loading: true, error: '', reload: () => {} });
    assert.ok(screen.getByRole('status'));
    globalThis.centerAccess = { capabilities: { approved: false }, loading: false, error: '', reload: () => {} }; rerender();
    assert.ok(screen.getByRole('heading', { name: 'Complete your seller registration' }));
    assert.equal(screen.getByRole('link', { name: 'Continue seller registration' }).getAttribute('href'), '/marketplace/seller/register');
    globalThis.centerAccess = { capabilities: null, loading: false, error: 'Permission service unavailable', reload: () => {} }; rerender();
    assert.ok(screen.getByRole('alert'));
    await act(async () => {});
    assert.equal(requests, 0);
    cleanup();
  }
});

test('store editor saves the current revision and normalizes public categories without publishing implicitly', async () => {
  const calls = [];
  mount('Editor', { saveStore: async (version, input) => { calls.push({ version, input }); return { ...storeData(), store: { ...storeData().store, version: 8, fields: input } }; } });
  const name = await screen.findByRole('textbox', { name: 'Store name (required)' });
  fireEvent.change(name, { target: { value: 'My study resources' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Categories/ }), { target: { value: 'Math, Science, ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save store profile' }));
  await screen.findByText('Store profile saved.');
  assert.equal(calls.length, 1); assert.equal(calls[0].version, 7);
  assert.deepEqual(calls[0].input.categories, ['Math', 'Science']); assert.equal(calls[0].input.isPublished, false);
  const result = await dom.window.axe.run(document.querySelector('main'), { rules: { 'color-contrast': { enabled: false } } });
  assert.equal(result.violations.length, 0, result.violations.map(item => item.id).join(', '));
});

test('restricted sellers can read saved storefront details but cannot edit, upload or submit', async () => {
  let writes = 0; mount('Editor', { store: async () => storeData(false), saveStore: async () => { writes++; } });
  const name = await screen.findByRole('textbox', { name: 'Store name (required)' });
  assert.equal(name.value, fields.name); assert.equal(name.matches(':disabled'), true);
  for (const upload of document.querySelectorAll('input[type=file]')) assert.equal(upload.matches(':disabled'), true);
  assert.equal(screen.getByRole('button', { name: 'Save store profile' }).disabled, true);
  fireEvent.submit(screen.getByRole('form')); assert.equal(writes, 0);
});

test('account switching discards unsaved private fields and cancels stale uploads and saved notices', async () => {
  let resolveUpload, oldSignal;
  const rerender = mount('Editor');
  globalThis.centerMedia.uploadImage = async (_file, _purpose, _progress, signal) => { oldSignal = signal; return new Promise(resolve => { resolveUpload = resolve; }); };
  const name = await screen.findByRole('textbox', { name: 'Store name (required)' });
  fireEvent.change(name, { target: { value: 'PRIVATE OLD ACCOUNT DRAFT' } });
  fireEvent.change(document.querySelector('input[type=file]'), { target: { files: [new dom.window.File(['fixture'], 'logo.png', { type: 'image/png' })] } });
  await waitFor(() => assert.equal(typeof resolveUpload, 'function'));
  globalThis.centerAuth = { user: { _id: '333333333333333333333333' }, isAuthenticated: true, isLoading: false }; rerender();
  await waitFor(() => assert.equal(screen.getByRole('textbox', { name: 'Store name (required)' }).value, fields.name));
  assert.equal(oldSignal.aborted, true); assert.equal(document.body.textContent.includes('PRIVATE OLD ACCOUNT DRAFT'), false);
  await act(async () => { resolveUpload({ id: '44444444-4444-4444-8444-444444444444' }); });
  assert.equal(screen.queryByText('Image uploaded. Save your store to attach it.'), null);
});

test('overview keeps currencies separate, labels unavailable balances and follows current seller authority', async () => {
  const overview = { accountState: 'ACTIVE', canSell: false, store: null, range: { from: '2026-11-01', to: '2026-11-24' },
    listings: { draft: 1, pending_review: 0, published: 2, rejected: 0, archived: 0 }, orders: { total: 3, refunded: 1, disputed: 0, chargeback: 0 },
    conversion: { visits: 10, converted: 2 }, requiredActions: ['ORGANIZATION_VERIFICATION_REQUIRED'],
    finance: { currencies: [{ currency: 'INR', grossSalesMinor: 12345, fullRefundsMinor: 0 }, { currency: 'USD', grossSalesMinor: 500, fullRefundsMinor: 500 }] } };
  const rerender = mount('Center', { overview: async () => structuredClone(overview) });
  await screen.findByRole('heading', { name: 'Sales and refunds' });
  assert.ok(screen.getByText('INR gross sales')); assert.ok(screen.getByText('USD gross sales'));
  assert.ok(screen.getByText(/Net earnings and pending payouts are unavailable/));
  assert.equal(screen.queryByRole('link', { name: /List product/ }), null);
  assert.equal(screen.getByRole('link', { name: /Review seller requirements/ }).getAttribute('href'), '/marketplace/seller/register');
  assert.ok(screen.getByRole('link', { name: /Complete organization verification/ }));
  globalThis.centerAuth = { user: null, isAuthenticated: false, isLoading: false }; rerender();
  assert.equal(screen.queryByRole('heading', { name: 'Sales and refunds' }), null);
});
