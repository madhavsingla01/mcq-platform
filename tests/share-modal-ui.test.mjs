import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><body></body></html>', { url: 'http://localhost:5173' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, name, { configurable: true, value });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { render, screen, fireEvent, cleanup, waitFor, act } = require('@testing-library/react');
const bundles = await Promise.all(['src/components/social/ShareModal.jsx', 'src/services/message.service.js'].map(entry => build({
  absWorkingDir: fileURLToPath(app), entryPoints: [entry], bundle: true, write: false, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-dom'], loader: { '.css': 'empty' }, plugins: [{ name: 'share-boundaries', setup(build) {
    build.onResolve({ filter: /api\/axios$|store\/authStore$|^sonner$|^\.\.\/ui$/ }, ({ path }) => ({ path, namespace: 'share-boundaries' }));
    build.onLoad({ filter: /.*/, namespace: 'share-boundaries' }, ({ path }) => ({ contents: path.endsWith('authStore')
      ? 'export const useAuthStore = () => globalThis.shareAuth;'
      : path === 'sonner' ? 'export const toast={success:(text)=>globalThis.shareNotices.push(["success",text]),error:(text)=>globalThis.shareNotices.push(["error",text])};'
        : path === '../ui' ? 'export const Spinner=()=>null;'
          : 'export default {get:(...args)=>globalThis.shareApi.get(...args),post:(...args)=>globalThis.shareApi.post(...args),patch:(...args)=>globalThis.shareApi.patch(...args)};' }));
  } }],
})));
function exportsFor(index) { const result = { exports: {} }; new Function('require', 'module', bundles[index].outputFiles[0].text)(require, result); return result.exports; }
const ShareModal = exportsFor(0).default;
const actorA = 'aaaaaaaaaaaaaaaaaaaaaaaa', actorB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const recipientA = 'cccccccccccccccccccccccc', recipientB = 'dddddddddddddddddddddddd';
const quizId = '0123456789abcdef01234567';
const contacts = (...items) => ({ data: { data: { contacts: items, frequentlyConnected: [] } } });
const person = (id, name) => ({ _id: id, name, username: name.toLowerCase() });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function mount(props = {}) {
  globalThis.shareAuth ??= { isAuthenticated: true, user: { _id: actorA } };
  globalThis.shareNotices = [];
  const initial = { isOpen: true, onClose() {}, quiz: { _id: quizId, title: 'Practice quiz' }, ...props };
  const view = render(React.createElement(ShareModal, initial));
  return { rerender: next => view.rerender(React.createElement(ShareModal, { ...initial, ...next })) };
}
afterEach(() => {
  cleanup(); delete globalThis.shareAuth; delete globalThis.shareApi; delete globalThis.shareNotices;
  delete document.execCommand;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});
after(() => dom.window.close());

test('malformed recipients become a retryable error rather than crashing or creating invalid message targets', async () => {
  let requests = 0;
  globalThis.shareApi = { get: async () => ++requests === 1 ? contacts({ _id: recipientA, name: {} }) : contacts(person(recipientA, 'Alice')) };
  mount(); await screen.findByRole('alert');
  assert.equal(screen.queryAllByRole('checkbox').length, 0);
  fireEvent.click(screen.getByRole('button', { name: 'Retry', exact: true }));
  await screen.findByRole('checkbox', { name: /Alice/ }); assert.equal(requests, 2);
});

test('switching accounts clears the previous draft and cancels stale contact and send requests', async () => {
  const pending = deferred(), sends = []; let closed = 0;
  globalThis.shareApi = { get: async () => contacts(person(globalThis.shareAuth?.user?._id === actorB ? recipientB : recipientA,
    globalThis.shareAuth?.user?._id === actorB ? 'Bob' : 'Alice')),
  post: (url, payload, options) => { sends.push({ url, payload, signal: options.signal }); return pending.promise; } };
  globalThis.shareAuth = { isAuthenticated: true, user: { _id: actorA } };
  const view = mount({ onClose() { closed++; } });
  fireEvent.click(await screen.findByRole('checkbox', { name: /Alice/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Optional message' }), { target: { value: 'Private draft from A' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  globalThis.shareAuth = { isAuthenticated: true, user: { _id: actorB } };
  view.rerender({});
  await screen.findByRole('checkbox', { name: /Bob/ });
  assert.equal(sends[0].signal.aborted, true);
  assert.equal(screen.getByRole('textbox', { name: 'Optional message' }).value, '');
  assert.equal(screen.queryByRole('checkbox', { name: /Alice/ }) === null, true);
  await act(async () => { pending.resolve({}); await pending.promise; });
  assert.equal(closed, 0); assert.deepEqual(globalThis.shareNotices, []);
  assert.equal(screen.getByRole('button', { name: 'Send (0)' }).disabled, true);
});

test('changing the resource while sending cannot close or overwrite the later share dialog', async () => {
  const pending = deferred(); let closed = 0, signal;
  globalThis.shareApi = { get: async () => contacts(person(recipientA, 'Alice')), post: (_url, _payload, options) => {
    signal = options.signal; return pending.promise;
  } };
  const view = mount({ onClose() { closed++; } });
  fireEvent.click(await screen.findByRole('checkbox', { name: /Alice/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Optional message' }), { target: { value: 'Old resource draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  view.rerender({ quiz: { _id: recipientB, title: 'Different quiz' } });
  await screen.findByRole('checkbox', { name: /Alice/ });
  assert.equal(signal.aborted, true); assert.equal(screen.getByRole('textbox', { name: 'Optional message' }).value, '');
  await act(async () => { pending.resolve({}); await pending.promise; });
  assert.equal(closed, 0); assert.ok(screen.getAllByText('Different quiz').length > 0);
});

test('closing and reopening sharing resets search, recipients and custom text', async () => {
  globalThis.shareApi = { get: async () => contacts(person(recipientA, 'Alice')) };
  const view = mount(); await screen.findByRole('checkbox', { name: /Alice/ });
  fireEvent.change(screen.getByRole('textbox', { name: 'Search connections' }), { target: { value: 'alice' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Optional message' }), { target: { value: 'Old draft' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Alice/ }));
  view.rerender({ isOpen: false }); view.rerender({ isOpen: true });
  await screen.findByRole('checkbox', { name: /Alice/ });
  assert.equal(screen.getByRole('textbox', { name: 'Search connections' }).value, '');
  assert.equal(screen.getByRole('textbox', { name: 'Optional message' }).value, '');
  assert.equal(screen.getByRole('checkbox', { name: /Alice/ }).getAttribute('aria-checked'), 'false');
});

test('a delayed native close event from an earlier effect cleanup cannot dismiss a reopened modal', async () => {
  globalThis.shareApi = { get: async () => contacts() }; let closed = 0;
  const originalClose = dom.window.HTMLDialogElement.prototype.close;
  dom.window.HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    queueMicrotask(() => this.dispatchEvent(new dom.window.Event('close')));
  };
  globalThis.shareAuth = { isAuthenticated: true, user: { _id: actorA } }; globalThis.shareNotices = [];
  try {
    render(React.createElement(React.StrictMode, null, React.createElement(ShareModal, {
      isOpen: true, quiz: { _id: quizId, title: 'Practice quiz' }, onClose() { closed++; },
    })));
    await screen.findByText(/Your connections will appear here/);
    assert.equal(screen.getByRole('dialog').open, true); assert.equal(closed, 0);
    const dialog = screen.getByRole('dialog'); dialog.open = false;
    fireEvent(dialog, new dom.window.Event('close'));
    assert.equal(closed, 1);
  } finally { dom.window.HTMLDialogElement.prototype.close = originalClose; }
});

test('partial failure retries only unsent recipients using their original message ID', async () => {
  const sends = []; let failed = false, closed = 0;
  globalThis.shareApi = { get: async () => contacts(person(recipientA, 'Alice'), person(recipientB, 'Bob')),
    post: async (_url, payload) => { sends.push(payload); if (payload.recipientId === recipientB && !failed) { failed = true; throw new Error('Lost acknowledgement'); } return {}; } };
  mount({ onClose() { closed++; } });
  fireEvent.click(await screen.findByRole('checkbox', { name: /Alice/ })); fireEvent.click(screen.getByRole('checkbox', { name: /Bob/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send (2)' }));
  await screen.findByRole('button', { name: 'Send (1)' });
  assert.equal(screen.getByRole('checkbox', { name: /Alice/ }).getAttribute('aria-checked'), 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  await waitFor(() => assert.equal(closed, 1));
  assert.equal(sends.filter(item => item.recipientId === recipientA).length, 1);
  assert.equal(sends[1].clientMessageId, sends[2].clientMessageId);
});

test('clipboard fallback selects the link inside the modal and never claims success when copying failed', async () => {
  globalThis.shareApi = { get: async () => contacts() };
  const copies = []; document.execCommand = command => { copies.push([command, document.activeElement?.getAttribute('aria-label')]); return false; };
  mount(); await screen.findByText(/Your connections will appear here/);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link', exact: true }));
  await waitFor(() => assert.equal(globalThis.shareNotices.length, 1));
  assert.deepEqual(copies, [['copy', 'Share link']]);
  assert.equal(screen.queryByText('Copied!') === null, true);
  assert.equal(globalThis.shareNotices[0][0], 'error');
});

test('a busy share prevents editing and dismissal and explains that sending is in progress', async () => {
  const pending = deferred();
  globalThis.shareApi = { get: async () => contacts(person(recipientA, 'Alice')), post: () => pending.promise };
  mount(); fireEvent.click(await screen.findByRole('checkbox', { name: /Alice/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send (1)' }));
  assert.equal(screen.getByRole('textbox', { name: 'Optional message' }).disabled, true);
  assert.equal(screen.getByRole('button', { name: 'Close dialog' }).disabled, true);
  assert.match(screen.getByRole('status').textContent, /Sharing in progress/);
  const event = new dom.window.Event('cancel', { bubbles: true, cancelable: true });
  screen.getByRole('dialog').dispatchEvent(event); assert.equal(event.defaultPrevented, true);
  await act(async () => { pending.resolve({}); await pending.promise; });
});

test('forwarding cancellation after conversation creation stops before fetching or sending attachment content', async () => {
  const pending = deferred(), requests = [], controller = new AbortController();
  globalThis.shareApi = { post: (url, _body, options) => { requests.push([url, options.signal]); return pending.promise; },
    get: async () => { throw new Error('Cancelled forward must not read content'); } };
  const { prepareMessageForward } = exportsFor(1);
  const send = prepareMessageForward(actorA, { _id: recipientA, text: 'Original', type: 'image',
    media: { assetId: '01234567-89ab-4def-8123-456789abcdef', fileName: 'private.png' } });
  const operation = send(recipientB, controller.signal); controller.abort();
  pending.resolve({ data: { data: { conversation: { _id: actorB } } } });
  await assert.rejects(operation, { name: 'AbortError' });
  assert.equal(requests.length, 1); assert.equal(requests[0][1], controller.signal);
});

test('forwarding cancellation after download stops before uploading the old attachment', async () => {
  const pending = deferred(), controller = new AbortController(), requests = [];
  globalThis.shareApi = { post: async (url) => { requests.push(url); return { data: { data: { conversation: { _id: actorB } } } }; },
    get: (url, options) => { requests.push(url); assert.equal(options.signal, controller.signal); return pending.promise; } };
  const { prepareMessageForward } = exportsFor(1);
  const operation = prepareMessageForward(actorA, { _id: recipientA, type: 'image',
    media: { assetId: '01234567-89ab-4def-8123-456789abcdef', fileName: 'private.png' } })(recipientB, controller.signal);
  await waitFor(() => assert.equal(requests.length, 2)); controller.abort();
  pending.resolve({ data: new Blob(['image'], { type: 'image/png' }) });
  await assert.rejects(operation, { name: 'AbortError' }); assert.equal(requests.length, 2);
});
