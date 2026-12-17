import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url), require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Marketplace cases</title><body></body></html>', { url: 'http://localhost:5173' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, name, { configurable: true, value });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react'), { render, screen, fireEvent, cleanup } = require('@testing-library/react');
const listingId = '0123456789abcdef01234567', caseId = 'abcdef0123456789abcdef01';
const report = { caseId, listingId, title: 'Rights review material', version: 2, category: 'copyright', reason: 'Original work attribution', description: 'Supporting reference',
  status: 'action_taken', resolutionNotes: 'Rights investigation', notificationPending: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), appeals: [] };
const response = data => ({ data: { success: true, data } });
const list = reports => response({ reports, pagination: { page: 1, limit: 20, total: reports.length, totalPages: reports.length ? 1 : 0, hasNext: false } });
const bundles = await Promise.all(['components/marketplace/MarketplaceComplaint.tsx', 'components/marketplace/MarketplaceCreatorCases.tsx', 'pages/Admin/MarketplaceReports.tsx', 'pages/Admin/AdminAuditLogs.jsx'].map(entry => build({
  absWorkingDir: fileURLToPath(app), entryPoints: ['src/' + entry], write: false, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'axios'], loader: { '.css': 'empty' }, plugins: [{ name: 'case-boundaries', setup(build) {
    build.onResolve({ filter: /api\/axios$|components\/ui$/ }, ({ path }) => ({ path, namespace: 'case-boundaries' }));
    build.onLoad({ filter: /.*/, namespace: 'case-boundaries' }, ({ path }) => ({ contents: path.endsWith('components/ui') ? 'export const Spinner = () => null;' : 'export default globalThis.caseApi;' }));
  } }],
})));
function mount(index, props = {}) { const mod = { exports: {} }; new Function('require', 'module', bundles[index].outputFiles[0].text)(require, mod); render(React.createElement(mod.exports.default, props)); }
afterEach(() => { cleanup(); delete globalThis.caseApi; }); after(() => dom.window.close());

test('listing complaint validates on submit and uses the existing authenticated Admin reports API', async () => {
  const writes = []; globalThis.caseApi = { post: async (path, body) => { writes.push([path, body]); return response({ report: { ...report, status: 'pending', version: 0 } }); } };
  mount(0, { listingId, title: report.title }); fireEvent.click(screen.getByRole('button', { name: 'Report listing', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit report', exact: true }));
  const reason = screen.getByRole('textbox', { name: 'Reason (required)' }); assert.equal(document.activeElement, reason); assert.equal(reason.getAttribute('aria-invalid'), 'true'); assert.equal(writes.length, 0);
  fireEvent.change(reason, { target: { value: 'Investigate original publication rights' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Supporting details (optional)' }), { target: { value: 'Publication reference' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit report', exact: true }));
  await screen.findByText('Report saved for moderation review. Submitting a report does not remove the listing automatically.');
  assert.deepEqual(writes, [['/admin/marketplace/reports', { listingId, category: 'copyright', reason: 'Investigate original publication rights', description: 'Publication reference' }]]);
});

test('creator appeals retain evidence on conflict and do not claim reinstatement', async () => {
  let fail = true, current = report; const writes = [];
  globalThis.caseApi = { get: async () => list([current]), post: async (path, body) => { writes.push([path, body]);
    if (fail) throw { isAxiosError: true, response: { data: { message: 'Report changed. Refresh before appealing.' } } };
    current = { ...report, status: 'appealed', version: 3, appeals: [{ statement: body.statement, submittedAt: new Date().toISOString(), outcome: 'pending', notes: '', decidedAt: null }] }; return response({ report: current }); } };
  mount(1, { listingId }); fireEvent.click(await screen.findByRole('button', { name: 'Appeal decision' }));
  const field = screen.getByRole('textbox', { name: 'Appeal statement (required)' }); fireEvent.change(field, { target: { value: 'I own the original teaching material. <script>plain text</script>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit appeal' })); await screen.findByText('Report changed. Refresh before appealing.'); assert.match(field.value, /original teaching/);
  fail = false; fireEvent.click(screen.getByRole('button', { name: 'Submit appeal' })); await screen.findByText('Appeal submitted. Existing restrictions remain until an authorized reviewer resolves them.');
  assert.equal(writes[0][1].expectedVersion, 2); assert.equal(document.querySelector('script'), null);
});

test('a direct listing restriction can be appealed when no community case exists', async () => {
  const writes = []; globalThis.caseApi = { get: async () => list([]), post: async (path, body) => { writes.push([path, body]); return response({ report: { ...report, status: 'appealed' } }); } };
  mount(1, { listingId, restrictionVersion: 8 }); fireEvent.click(await screen.findByRole('button', { name: 'Appeal listing restriction' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Appeal statement (required)' }), { target: { value: 'Please reconsider this restriction' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit appeal' })); await screen.findByText('Appeal submitted. Existing restrictions remain until an authorized reviewer resolves them.');
  assert.deepEqual(writes, [['/admin/marketplace/reports/restriction-appeal', { listingId, expectedVersion: 8, statement: 'Please reconsider this restriction' }]]);
});

test('case review keeps failed decisions visible and exposes retry for a pending notification', async () => {
  let current = { ...report, status: 'in_review' }, fail = true; const writes = [];
  globalThis.caseApi = { get: async () => list([current]), post: async (path, body) => { writes.push([path, body]);
    if (path.endsWith('/notify')) { current = { ...current, notificationPending: false }; return response({ report: current }); }
    if (fail) throw { isAxiosError: true, response: { data: { message: 'Apply the Marketplace restriction before recording action taken' } } };
    current = { ...current, status: 'action_taken', version: 3, notificationPending: true }; return response({ report: current }); } };
  mount(2); fireEvent.click(await screen.findByRole('button', { name: 'Review case' }));
  fireEvent.click(screen.getByRole('button', { name: 'Record restriction applied' })); assert.equal(writes.length, 0);
  fireEvent.change(screen.getByRole('textbox', { name: 'Case decision notes (required)' }), { target: { value: 'Hold during rights investigation' } });
  fireEvent.click(screen.getByRole('button', { name: 'Record restriction applied' })); await screen.findByText('Apply the Marketplace restriction before recording action taken');
  fail = false; fireEvent.click(screen.getByRole('button', { name: 'Record restriction applied' })); await screen.findByText('Case saved. Creator notification is pending; use Retry creator notification.');
  fireEvent.click(await screen.findByRole('button', { name: 'Retry creator notification' })); await screen.findByText('Creator notification queued.');
  assert.equal(writes[0][1].expectedVersion, 2); assert.ok(writes.at(-1)[0].endsWith('/notify'));
});

test('the unified audit page retains upstream failures and switches to the Marketplace source', async () => {
  const requests = []; let fail = true;
  globalThis.caseApi = { get: async (_path, options) => { requests.push(options.params);
    if (fail) throw { response: { data: { message: 'Audit service unavailable' } } };
    return response({ logs: [], pagination: { totalPages: 1 } }); } };
  mount(3); await screen.findByText('Audit service unavailable'); assert.equal(screen.queryByText('No audit records found'), null);
  fail = false; fireEvent.change(screen.getByRole('combobox', { name: 'Audit source' }), { target: { value: 'marketplace_cases' } });
  await screen.findByText('No audit records found'); assert.equal(requests.at(-1).source, 'marketplace_cases');
});

test('audit metadata has a keyboard-operable disclosure control', async () => {
  globalThis.caseApi = { get: async () => response({ logs: [{ _id: caseId, actorId: listingId, actorName: 'Case participant',
    action: 'marketplace_report_accept_appeal', targetType: 'report', targetId: caseId, reason: 'Evidence accepted', createdAt: new Date().toISOString(),
    metadata: { caseId } }], pagination: { totalPages: 1 } }) };
  mount(3); const toggle = await screen.findByRole('button', { name: 'Show audit details for marketplace_report_accept_appeal' });
  assert.equal(toggle.getAttribute('aria-expanded'), 'false'); fireEvent.click(toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true'); assert.ok(document.getElementById(toggle.getAttribute('aria-controls')));
  fireEvent.click(toggle); assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});
