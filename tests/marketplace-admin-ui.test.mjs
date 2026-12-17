import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url), require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Marketplace review</title><body></body></html>', { url: 'http://localhost:5173' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, name, { configurable: true, value });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react'), { MemoryRouter, Routes, Route } = require('react-router-dom');
const { render, screen, fireEvent, cleanup } = require('@testing-library/react');
const actorId = 'abcdef0123456789abcdef01', listingId = '0123456789abcdef01234567';
const item = { listingId, title: 'Algebra review', description: 'A submitted resource', price: 0, currency: 'USD', status: 'pending_review',
  licenseType: 'single_user', version: 4, currentRevision: 2, contents: [{ contentType: 'quiz', contentId: actorId }], previews: [] };
const bundles = await Promise.all(['AdminAccess.tsx','AdminMarketplace.tsx'].map(entry => build({
  absWorkingDir: fileURLToPath(app), entryPoints: ['src/pages/Admin/' + entry], write: false, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  external: ['react','react/jsx-runtime','react-router-dom','axios'], loader: { '.css': 'empty' },
  plugins: [{ name: 'admin-boundaries', setup(build) {
    build.onResolve({ filter: /api\/axios$|store\/authStore$|^\.\/AdminAccess$/ }, ({ path }) => ({ path, namespace: 'admin-boundaries' }));
    build.onLoad({ filter: /.*/, namespace: 'admin-boundaries' }, ({ path }) => ({ contents: path.endsWith('authStore')
      ? `export const useAuthStore = () => ({ user:{_id:'${actorId}',role:'user'}, isAuthenticated:true, isLoading:false });`
      : path.endsWith('AdminAccess') ? 'export const useAdminPermissions = () => globalThis.adminPermissions;'
      : 'export default globalThis.adminApi;' }));
  } }],
})));
function component(index) { const current = { exports: {} }; new Function('require','module',bundles[index].outputFiles[0].text)(require,current); return current.exports.default; }
function mountGate() {
  render(React.createElement(MemoryRouter, { initialEntries:['/admin/marketplace'] }, React.createElement(Routes, null,
    React.createElement(Route, { path:'/admin/marketplace', element: React.createElement(component(0), null, React.createElement('p',null,'Privileged screen')) }),
    React.createElement(Route, { path:'/dashboard', element: React.createElement('p',null,'Dashboard') }))));
}
afterEach(() => { cleanup(); delete globalThis.adminApi; delete globalThis.adminPermissions; });
after(() => dom.window.close());

test('a scoped member enters the Control Center through server permissions rather than a browser role flag', async () => {
  globalThis.adminApi = { get: async () => ({ data:{ success:true,data:{ actorId,permissions:['manage_content'] } } }) };
  mountGate(); await screen.findByText('Privileged screen');
});
test('mismatched administrative identity fails closed and an unavailable check can be retried', async () => {
  let valid = false;
  globalThis.adminApi = { get: async () => ({ data:{ success:true,data:{ actorId:valid ? actorId : listingId,permissions:['manage_content'] } } }) };
  mountGate(); await screen.findByText('Control Center unavailable');
  assert.equal(screen.queryByText('Privileged screen'), null);
  valid = true; fireEvent.click(screen.getByRole('button',{ name:'Retry access check' }));
  await screen.findByText('Privileged screen');
});
test('a non-member cannot open the Control Center', async () => {
  globalThis.adminApi = { get: async () => { throw { isAxiosError:true,response:{status:403} }; } };
  mountGate(); await screen.findByRole('heading', { name: 'Administrative Access Denied' });
  assert.equal(screen.queryByText('Privileged screen'), null);
  assert.equal(screen.getByRole('link', { name: 'Return to Dashboard' }).getAttribute('href'), '/dashboard');
});
test('listing review sends the displayed revision version and refreshes only after a successful decision', async () => {
  globalThis.adminPermissions = ['manage_content'];
  let approved = false;
  const decisions = [];
  globalThis.adminApi = {
    get: async path => ({ data:{success:true,data:path.endsWith('/queue') ? {items:approved ? [] : [item]} : {listing:item}} }),
    post: async (path, body) => { decisions.push([path,body]); approved=true; return {data:{success:true,data:{listing:{...item,status:'published',version:5}}}}; },
  };
  render(React.createElement(component(1)));
  assert.equal(screen.queryByRole('button',{name:'Organization verification'}),null);
  fireEvent.click(await screen.findByRole('button',{name:'Review listing',exact:true}));
  await screen.findByRole('dialog');
  fireEvent.change(screen.getByRole('textbox',{name:'Review notes (optional)'}),{target:{value:'Approved public samples'}});
  fireEvent.click(screen.getByRole('button',{name:'Approve and publish'}));
  await screen.findByText('Listing approved and published.');
  await screen.findByText('No listings awaiting review.');
  assert.deepEqual(decisions, [[`/marketplace/review/${listingId}`,{decision:'approve',notes:'Approved public samples',expectedVersion:4}]]);
});
test('a stale submission stays open with its notes and the server conflict message', async () => {
  globalThis.adminPermissions=['manage_content'];
  globalThis.adminApi={get:async path=>({data:{success:true,data:path.endsWith('/queue')?{items:[item]}:{listing:item}}}),
    post:async()=>{throw {isAxiosError:true,response:{status:409,data:{message:'Listing changed. Refresh before reviewing.'}}};}};
  render(React.createElement(component(1)));
  fireEvent.click(await screen.findByRole('button',{name:'Review listing',exact:true}));
  const notes = await screen.findByRole('textbox',{name:'Review notes (optional)'});
  fireEvent.change(notes,{target:{value:'Needs clarification'}});
  fireEvent.click(screen.getByRole('button',{name:'Reject',exact:true}));
  await screen.findByRole('alert'); assert.equal(notes.value,'Needs clarification');
  assert.ok(screen.getByRole('dialog')); assert.equal(screen.queryByText('Listing rejected. The creator can revise it.'),null);
});

test('requesting verification explains the missing evidence before sending a versioned decision', async () => {
  globalThis.adminPermissions=['manage_content'];
  const requests=[];
  globalThis.adminApi={get:async path=>({data:{success:true,data:path.endsWith('/queue')?{items:[item]}:{listing:item}}}),
    post:async(path,body)=>{requests.push([path,body]);return {data:{success:true,data:{listing:{...item,status:'draft',version:5}}}};}};
  render(React.createElement(component(1)));
  fireEvent.click(await screen.findByRole('button',{name:'Review listing',exact:true}));
  fireEvent.click(await screen.findByRole('button',{name:'Request verification',exact:true}));
  await screen.findByText('Explain which verification the creator needs to provide.');
  const notes=screen.getByRole('textbox',{name:'Review notes (optional)'});
  assert.equal(document.activeElement,notes);assert.equal(notes.getAttribute('aria-invalid'),'true');assert.equal(requests.length,0);
  fireEvent.change(notes,{target:{value:'Provide your license statement.'}});
  assert.equal(notes.getAttribute('aria-invalid'),'false');
  fireEvent.click(screen.getByRole('button',{name:'Request verification',exact:true}));
  await screen.findByText('Verification requested. The listing is back in the creator’s drafts.');
  assert.deepEqual(requests,[[`/marketplace/review/${listingId}`,{decision:'request_verification',notes:'Provide your license statement.',expectedVersion:4}]]);
});
test('seller verification is scoped separately and records an explicit reviewer decision', async () => {
  globalThis.adminPermissions=['manage_users'];
  let verified=false;
  const requests=[];
  globalThis.adminApi={get:async()=>({data:{success:true,data:{profiles:verified?[]:[{userId:actorId,displayName:'Resource creator',organizationName:'Algebra Institute',status:'pending',version:3}]}}}),
    post:async(path,body)=>{requests.push([path,body]);verified=true;return {data:{success:true,data:{profile:{userId:actorId,accountType:'organization',organizationName:'Algebra Institute',status:'verified'}}}};}};
  render(React.createElement(component(1)));
  assert.equal(screen.queryByRole('button',{name:'Listing review'}),null);
  fireEvent.click(await screen.findByRole('button',{name:'Review organization'}));
  fireEvent.click(screen.getByRole('button',{name:'Verify organization',exact:true}));
  await screen.findByText('Organization verified.');
  assert.deepEqual(requests,[[`/marketplace/review/sellers/${actorId}`,{decision:'verify',notes:'',expectedVersion:3}]]);
});

test('restriction-only reviewers see explicit access consequences and send versioned decisions with required reasons', async () => {
  globalThis.adminPermissions = ['restrict_content'];
  const listing = { listingId, title: 'Rights review resource', status: 'published', version: 7, restriction: null };
  const requests = []; let restricted = false;
  globalThis.adminApi = {
    get: async () => ({ data: { success: true, data: { items: [restricted ? { ...listing, version: 8,
      restriction: { state: 'taken_down', category: 'copyright', reason: 'Rights investigation', changedAt: new Date().toISOString() } } : listing],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false } } } }),
    post: async (path, body) => { requests.push([path, body]); restricted = true; return { data: { success: true, data: { listing: { ...listing,
      version: 8, restriction: { state: 'taken_down', category: 'copyright', reason: body.reason, changedAt: new Date().toISOString() } } } } }; },
  };
  render(React.createElement(component(1)));
  assert.equal(screen.queryByRole('button', { name: 'Listing review', exact: true }), null);
  fireEvent.click(await screen.findByRole('button', { name: 'Take down resource', exact: true }));
  assert.ok(await screen.findByText('Existing buyers will also lose access until this restriction is lifted. Source files, quizzes, orders and licenses are preserved.'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Take down resource', exact: true }).at(-1));
  assert.equal(requests.length, 0);
  const reason = screen.getByRole('textbox', { name: 'Reason (required)' });
  assert.equal(reason.getAttribute('aria-invalid'), 'true'); assert.equal(document.activeElement, reason);
  fireEvent.change(reason, { target: { value: 'Rights investigation' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Copyright', exact: true }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Take down resource', exact: true }).at(-1));
  await screen.findByText('Resource taken down. Buyer access is blocked; licenses and source content are retained.');
  assert.deepEqual(requests, [[`/marketplace/moderation/listings/${listingId}`, { action: 'takedown', reason: 'Rights investigation', category: 'copyright', expectedVersion: 7 }]]);
  fireEvent.click(await screen.findByRole('button', { name: 'Reinstate listing', exact: true }));
  assert.ok(await screen.findByText('This lifts the administrative restriction. It does not publish a draft or reactivate revoked, expired or refunded licenses.'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
  assert.equal(requests.length, 1);
});
