import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const app = new URL('../apps/desktop-web/', import.meta.url), require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><body></body></html>', { url: 'http://localhost' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = callback => setTimeout(callback, 0);
const React = require('react'), { MemoryRouter } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, waitFor } = require('@testing-library/react');
const built = await build({ absWorkingDir: fileURLToPath(app),
  stdin: { contents: "export { default } from './src/pages/marketplace/SellerRegistrationPage'; export { WorkspaceSidebarProvider, WorkspaceSidebar } from './src/components/layout/WorkspaceSidebar';", resolveDir: fileURLToPath(app) },
  bundle: true, write: false, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-router-dom'], loader: { '.css': 'empty' },
  plugins: [{ name: 'registration-fixtures', setup(builder) {
    builder.onResolve({ filter: /api\/axios$|store\/uiStore$|MarketplaceNavigation$|AccountEmailVerification$|SellerAccountStatus$|ui\/SmallPopup$/ }, ({ path }) => ({ path, namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: path.endsWith('axios')
      ? 'export default globalThis.registrationApi;'
      : path.endsWith('uiStore') ? 'const state = { workspaceSidebarCollapsed: false, workspaceSidebarWidth: 232, setWorkspaceSidebarCollapsed: () => {}, setWorkspaceSidebarWidth: () => {} }; export const useUIStore = select => select(state);'
      : 'export default function Fixture(){return null}' }));
  } }],
});
const now = new Date().toISOString();
const draft = { applicationId: '111111111111111111111111', schemaVersion: 1, version: 3, state: 'DRAFT', fields: { storeName: 'Saved study store' },
  missingFields: [], decisionReason: '', policyVersion: null, agreementVersion: null, submittedAt: null, updatedAt: now, appeal: null };
const response = data => ({ data: { success: true, data } });
function mount(available, calls) {
  globalThis.registrationApi = {
    get: async path => {
      calls.push(path);
      if (path.endsWith('/application')) return response({ application: structuredClone(draft) });
      if (path.endsWith('/registration-availability')) return response({ available });
      if (path.endsWith('/requirements')) return response({ eligible: false, missingFields: [], blockers: ['EMAIL_VERIFICATION_REQUIRED'],
        applicationVersion: 3, policyVersion: 'test', agreementVersion: 'test', agreementUrl: 'https://example.com/agreement' });
      throw new Error(`Unexpected request: ${path}`);
    },
    put: async (_path, input) => response({ application: { ...draft, version: 4, fields: input.fields } }),
  };
  const module = { exports: {} }; new Function('require', 'module', built.outputFiles[0].text)(require, module);
  render(React.createElement(MemoryRouter, null, React.createElement(module.exports.WorkspaceSidebarProvider, { scope: 'owner:/marketplace/seller/register' },
    React.createElement(module.exports.WorkspaceSidebar, { pathname: '/marketplace/seller/register' }),
    React.createElement('main', null, React.createElement(module.exports.default)))));
}
afterEach(() => { cleanup(); delete globalThis.registrationApi; });
after(() => dom.window.close());

test('unconfigured registration keeps saved drafts usable without requesting unavailable policy or submission checks', async () => {
  const calls = []; mount(false, calls);
  await screen.findByRole('button', { name: 'Next step' });
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  const storeName = await screen.findByDisplayValue('Saved study store');
  assert.ok(storeName);
  assert.ok(screen.getByText(/Review submission is unavailable while regional registration/));
  assert.equal(screen.queryByRole('button', { name: 'Submit seller application' }), null);
  assert.equal(screen.queryByRole('button', { name: 'Refresh submission checks' }), null);
  fireEvent.click(screen.getByRole('button', { name: 'Save registration draft' }));
  await screen.findByText('Registration draft saved. You can return to finish it.');
  assert.deepEqual(calls.sort(), ['/marketplace/seller/application', '/marketplace/seller/registration-availability']);
});

test('configured registration runs existing submission checks and keeps ineligible submissions disabled', async () => {
  const calls = []; mount(true, calls);
  await waitFor(() => assert.ok(calls.some(path => path.endsWith('/requirements'))));
  assert.equal((await screen.findByRole('button', { name: 'Submit seller application' })).disabled, true);
  assert.ok(screen.getByText('Verify your QuizFocus account email.'));
  assert.equal(calls.some(path => path.endsWith('/registration-policy')), false);
});

test('registration steps live in the workspace sidebar and remain synchronized with form navigation and draft fields', async () => {
  mount(false, []);
  await screen.findByRole('button', { name: 'Next step' });
  const navigation = screen.getByRole('navigation', { name: 'Registration progress' });
  assert.equal(navigation.closest('aside').getAttribute('aria-label'), 'Workspace sidebar');
  assert.equal(document.querySelector('main nav[aria-label="Registration progress"]'), null);
  assert.equal(screen.getByRole('button', { name: 'Seller details' }).getAttribute('aria-current'), 'step');
  fireEvent.change(screen.getByRole('textbox', { name: 'Legal name' }), { target: { value: 'Retained draft name' } });
  fireEvent.click(screen.getByRole('button', { name: 'Your store' }));
  assert.ok(screen.getByRole('heading', { name: 'Your store' }));
  assert.equal(screen.getByRole('button', { name: 'Your store' }).getAttribute('aria-current'), 'step');
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  assert.equal(screen.getByRole('button', { name: 'Contact and next steps' }).getAttribute('aria-current'), 'step');
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  assert.equal(screen.getByRole('button', { name: 'Your store' }).getAttribute('aria-current'), 'step');
  fireEvent.click(screen.getByRole('button', { name: 'Seller details' }));
  assert.equal(screen.getByRole('textbox', { name: 'Legal name' }).value, 'Retained draft name');
});
