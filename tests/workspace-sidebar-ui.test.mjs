import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html><head><meta name="theme-color"></head><body></body></html>', { url: 'http://localhost:5173' });
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, localStorage: dom.window.localStorage,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window) })) Object.defineProperty(globalThis, key, { configurable: true, value });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let compact = false;
const listeners = new Set();
window.matchMedia = query => ({ matches: query.includes('1099') ? compact : true,
  addEventListener: (_, handler) => listeners.add(handler), removeEventListener: (_, handler) => listeners.delete(handler) });
const React = require('react');
const { MemoryRouter } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, act } = require('@testing-library/react');
const bundle = await build({ absWorkingDir: fileURLToPath(app),
  stdin: { contents: "export * from './src/components/layout/WorkspaceSidebar';export {useUIStore} from './src/store/uiStore';", resolveDir: fileURLToPath(app), loader: 'tsx' },
  bundle: true, write: false, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'], loader: { '.css': 'empty' },
});
const module = { exports: {} };
new Function('require', 'module', bundle.outputFiles[0].text)(require, module);
const { WorkspaceSidebarProvider: Provider, WorkspaceSidebarSection: Section, WorkspaceSidebar: Sidebar, workspaceArea, useUIStore } = module.exports;
const h = React.createElement;
function Frame({ scope = 'account:/dashboard', enabled = true, children }) {
  return h(MemoryRouter, null, h(Provider, { scope, enabled },
    h(Sidebar, { pathname: scope.split(':').at(-1) }), h('main', { 'data-testid': 'board' }, children)));
}
afterEach(() => { cleanup(); compact = false; useUIStore.getState().setWorkspaceSidebarCollapsed(false); });
after(() => dom.window.close());

test('controls render only in the secondary sidebar and preserve page-owned callbacks', () => {
  const selected = [];
  render(h(Frame, null, h(Section, { title: 'Library' }, h('button', { onClick: () => selected.push('drafts') }, 'Drafts'))));
  const sidebar = screen.getByRole('complementary', { name: 'Workspace sidebar' });
  assert.equal(sidebar.querySelector('.workspace-sidebar-footer'), null);
  const button = screen.getByRole('button', { name: 'Drafts', exact: true });
  assert.equal(sidebar.contains(button), true);
  assert.equal(screen.getByTestId('board').contains(button), false);
  assert.equal(screen.getAllByRole('button', { name: 'Drafts', exact: true }).length, 1);
  fireEvent.click(button); assert.deepEqual(selected, ['drafts']);
});

test('sidebar widths are bounded, finite and persisted independently of collapse state', () => {
  const store = useUIStore.getState();
  store.setWorkspaceSidebarWidth(9999);
  store.setAppSidebarWidth(-50);
  assert.equal(useUIStore.getState().workspaceSidebarWidth, 400);
  assert.equal(useUIStore.getState().appSidebarWidth, 200);
  store.setWorkspaceSidebarCollapsed(true);
  store.setAppSidebarExpanded(true);
  const saved = JSON.parse(localStorage.getItem('mcq.ui.preferences.v1'));
  assert.equal(saved.workspaceSidebarWidth, 400);
  assert.equal(saved.appSidebarWidth, 200);
  assert.equal(saved.appSidebarExpanded, true);
  store.setWorkspaceSidebarWidth(NaN);
  store.setAppSidebarWidth(Infinity);
  assert.equal(useUIStore.getState().workspaceSidebarWidth, 232);
  assert.equal(useUIStore.getState().appSidebarWidth, 216);
  store.setAppSidebarExpanded(false);
});

test('workspace splitter exposes bounds and supports keyboard resizing and reset', () => {
  useUIStore.getState().setWorkspaceSidebarWidth(232);
  render(h(Frame, null, h(Section, { title: 'Page controls' }, h('button', null, 'Filter'))));
  const splitter = screen.getByRole('separator', { name: 'Workspace sidebar width' });
  assert.ok(document.getElementById(splitter.getAttribute('aria-controls')));
  fireEvent.keyDown(splitter, { key: 'ArrowRight' });
  assert.equal(splitter.getAttribute('aria-valuenow'), '240');
  fireEvent.keyDown(splitter, { key: 'End' });
  assert.equal(splitter.getAttribute('aria-valuenow'), '400');
  fireEvent.keyDown(splitter, { key: 'ArrowRight' });
  assert.equal(splitter.getAttribute('aria-valuenow'), '400');
  fireEvent.keyDown(splitter, { key: 'Home' });
  assert.equal(splitter.getAttribute('aria-valuenow'), '200');
  fireEvent.doubleClick(splitter);
  assert.equal(splitter.getAttribute('aria-valuenow'), '232');
});

test('collapse and expansion preserve the same DOM, input draft and component state', () => {
  function Draft() { const [value, setValue] = React.useState(''); return h('input', { 'aria-label': 'Draft title', value, onChange: e => setValue(e.target.value) }); }
  render(h(Frame, null, h(Section, { title: 'Draft' }, h(Draft))));
  const input = screen.getByRole('textbox', { name: 'Draft title' });
  fireEvent.change(input, { target: { value: 'Keep this draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Collapse workspace sidebar' }));
  assert.equal(screen.queryByRole('textbox', { name: 'Draft title' }), null);
  assert.equal(input.isConnected, true);
  assert.equal(JSON.parse(localStorage.getItem('mcq.ui.preferences.v1')).workspaceSidebarCollapsed, true);
  fireEvent.click(screen.getByRole('button', { name: 'Expand workspace sidebar' }));
  assert.equal(screen.getByRole('textbox', { name: 'Draft title' }), input);
  assert.equal(input.value, 'Keep this draft');
});

test('declared section order also defines DOM and keyboard order', () => {
  render(h(Frame, null,
    h(Section, { title: 'Later', order: 20 }, h('button', null, 'Second')),
    h(Section, { title: 'Earlier', order: 10 }, h('button', null, 'First'))));
  const labels = [...document.querySelectorAll('.workspace-sidebar-section > h3')].map(node => node.textContent);
  assert.deepEqual(labels, ['Earlier', 'Later']);
  assert.deepEqual([...document.querySelectorAll('.workspace-sidebar-section-body button')].map(node => node.textContent), ['First', 'Second']);
});

test('conditional controls clean up and cannot leak into another route or account scope', () => {
  const view = render(h(Frame, { scope: 'alice:/dashboard' }, h(Section, { title: 'Alice controls' }, h('button', null, 'Alice private filter'))));
  assert.ok(screen.getByRole('button', { name: 'Alice private filter' }));
  view.rerender(h(Frame, { scope: 'bob:/marketplace' }, h(Section, { title: 'Bob controls' }, h('button', null, 'Bob library'))));
  assert.equal(screen.queryByRole('button', { name: 'Alice private filter' }), null);
  assert.ok(screen.getByRole('button', { name: 'Bob library' }));
  view.rerender(h(Frame, { scope: 'bob:/marketplace' }));
  assert.equal(screen.queryByRole('button', { name: 'Bob library' }), null);
  assert.ok(screen.getByRole('navigation', { name: 'Marketplace' }));
});

test('specialized workspaces and standalone component consumers retain inline controls', () => {
  render(h(Frame, { enabled: false }, h(Section, { title: 'Player' }, h('button', null, 'Player controls'))));
  assert.equal(screen.queryByRole('complementary', { name: 'Workspace sidebar' }), null);
  assert.ok(screen.getByTestId('board').contains(screen.getByRole('button', { name: 'Player controls' })));
  cleanup();
  render(h(Section, { title: 'Standalone' }, h('button', null, 'Standalone controls')));
  assert.ok(screen.getByRole('button', { name: 'Standalone controls' }));
});

test('narrow-screen disclosure does not overwrite the saved desktop collapse preference', () => {
  useUIStore.getState().setWorkspaceSidebarCollapsed(true);
  compact = true;
  render(h(Frame, null, h(Section, { title: 'Filters' }, h('button', null, 'All resources'))));
  fireEvent.click(screen.getByRole('button', { name: 'Expand workspace sidebar' }));
  assert.ok(screen.getByRole('button', { name: 'All resources' }));
  assert.equal(useUIStore.getState().workspaceSidebarCollapsed, true);
  act(() => { compact = false; for (const listener of listeners) listener(); });
  assert.equal(screen.queryByRole('button', { name: 'All resources' }), null);
  assert.ok(screen.getByRole('button', { name: 'Expand workspace sidebar' }));
});

test('many sections retain unique accessible hosts and one control instance each', () => {
  render(h(Frame, null, ...Array.from({ length: 60 }, (_, i) => h(Section, { title: `Module ${i}`, order: i, key: i },
    h('button', null, `Action ${i}`)))));
  assert.equal(document.querySelectorAll('.workspace-sidebar-section-body').length, 60);
  assert.equal(document.querySelectorAll('.workspace-sidebar-section-body button').length, 60);
  const headings = [...document.querySelectorAll('.workspace-sidebar-section > h3')].map(node => node.id);
  assert.equal(new Set(headings).size, 60);
  cleanup(); assert.equal(listeners.size, 0);
});

test('area metadata covers distinct routes without granting new capabilities', () => {
  assert.equal(workspaceArea('/result/123').title, 'Quiz results');
  assert.equal(workspaceArea('/marketplace/manage').title, 'Marketplace');
  assert.equal(workspaceArea('/quiz/123/settings').title, 'Quiz settings');
  assert.equal(workspaceArea('/settings/privacy').title, 'Settings');
  assert.equal(workspaceArea('/@learner').title, 'Profile');
  assert.equal(workspaceArea('/studio').title, 'Creator studio');
});

test('routes without declared controls never show unrelated quick access or reserve an empty sidebar', () => {
  for (const path of ['/dashboard', '/result/123', '/notifications', '/quiz/123', '/quiz/123/settings', '/studio', '/@learner', '/settings/privacy', '/challenges/123/leaderboard', '/mapping/123', '/admin', '/guide', '/messages/123']) {
    render(h(Frame, { scope: `account:${path}` }));
    assert.equal(screen.queryByRole('complementary', { name: 'Workspace sidebar' }), null, path);
    assert.equal(screen.queryByText('Quick access'), null);
    cleanup();
  }
  render(h(Frame, { scope: 'account:/create' }));
  assert.ok(screen.getByRole('navigation', { name: 'Creation methods' }));
  assert.equal(screen.queryByRole('link', { name: 'Explore quizzes' }), null);
});

test('Escape closes narrow-screen controls, restores focus and retains control state', () => {
  compact = true;
  render(h(Frame, null, h(Section, { title: 'Filters' }, h('input', { 'aria-label': 'Subject', defaultValue: 'Physics' }))));
  fireEvent.click(screen.getByRole('button', { name: 'Expand workspace sidebar' }));
  const input = screen.getByRole('textbox', { name: 'Subject' }); input.focus();
  fireEvent.keyDown(input, { key: 'Escape' });
  assert.equal(document.activeElement, screen.getByRole('button', { name: 'Expand workspace sidebar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Expand workspace sidebar' }));
  assert.equal(screen.getByRole('textbox', { name: 'Subject' }).value, 'Physics');
});

test('Strict Mode registration never duplicates controls or leaves stale hosts', () => {
  render(h(React.StrictMode, null, h(Frame, null, h(Section, { title: 'Library' }, h('button', null, 'Strict action')))));
  assert.equal(screen.getAllByRole('button', { name: 'Strict action' }).length, 1);
  assert.equal(document.querySelectorAll('.workspace-sidebar-section-body').length, 1);
});

test('a control that consumes Escape is allowed to keep the sidebar open', () => {
  compact = true;
  render(h(Frame, null, h(Section, { title: 'Filters' }, h('input', {
    'aria-label': 'Dropdown control', onKeyDown: event => { if (event.key === 'Escape') event.preventDefault(); },
  }))));
  fireEvent.click(screen.getByRole('button', { name: 'Expand workspace sidebar' }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Dropdown control' }), { key: 'Escape' });
  assert.equal(screen.getByRole('button', { name: 'Collapse workspace sidebar' }).getAttribute('aria-expanded'), 'true');
});
