import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html><head><meta name="theme-color"><meta name="color-scheme"></head><body></body></html>', { url: 'http://localhost:5173' });
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { configurable: true, value });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let systemDark = true;
const listeners = new Set();
window.matchMedia = () => ({ matches: systemDark,
  addEventListener: (_, handler) => listeners.add(handler), removeEventListener: (_, handler) => listeners.delete(handler) });
const React = require('react');
const { MemoryRouter, useLocation } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, act } = require('@testing-library/react');
const bundles = await Promise.all(['src/components/ui/IconNavigation.tsx',
  'src/design-system/context/ThemeContext.tsx', 'src/design-system/utils/contrast.ts',
  'src/components/ui/HashtagInput.jsx'].map(entry => build({ absWorkingDir: fileURLToPath(app),
  entryPoints: [entry], bundle: true, write: false, jsx: 'automatic', platform: 'node', format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-router-dom'], loader: { '.css': 'empty' },
  plugins: [{ name: 'settings-fixture', setup(build) {
    build.onResolve({ filter: /store\/settingsStore$/ }, ({ path }) => ({ path, namespace: 'fixture' }));
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents:
      'export const useSettingsStore = Object.assign(selector => selector(globalThis.navPreferences), {getState:()=>globalThis.navPreferences});' }));
  } }],
})));
function exported(index) { const module = { exports: {} }; new Function('require', 'module', bundles[index].outputFiles[0].text)(require, module); return module.exports; }
const Navigation = exported(0).default;
const { ThemeProvider, useTheme } = exported(1);
const { calculateContrastRatio } = exported(2);
const HashtagInput = exported(3).default;
const icon = React.createElement('svg', { 'aria-hidden': true });
afterEach(() => { cleanup(); document.documentElement.removeAttribute('style'); delete globalThis.navPreferences; systemDark = true; });
after(() => dom.window.close());

test('confirming IME text leaves the tag draft intact until the next Enter', () => {
  const changes = [];
  render(React.createElement(HashtagInput, { onChange: tags => changes.push(tags) }));
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Study' } });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  const compositionEnd = new window.CompositionEvent('compositionend', { bubbles: true });
  Object.defineProperty(compositionEnd, 'timeStamp', { value: 1000 });
  fireEvent(input, compositionEnd);
  const confirmingEnter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
  Object.defineProperty(confirmingEnter, 'timeStamp', { value: 998 });
  fireEvent(input, confirmingEnter);
  assert.deepEqual(changes, []);
  assert.equal(input.value, 'Study');

  const submit = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
  Object.defineProperty(submit, 'timeStamp', { value: confirmingEnter.timeStamp + 100 });
  fireEvent(input, submit);
  assert.deepEqual(changes, [['study']]);
});

test('horizontal choices preserve accessible names, disabled states, handlers and form safety', () => {
  const choices = [], submissions = [];
  render(React.createElement('form', { onSubmit: event => { event.preventDefault(); submissions.push(true); } },
    React.createElement(Navigation, { label: 'Formats', selectedId: 'quiz', onSelect: id => choices.push(id), items: [
      { id: 'quiz', label: 'Quizzes', icon }, { id: 'pdf', label: 'PDFs', icon },
      { id: 'locked', label: 'Unavailable', icon, disabled: true },
    ] })));
  assert.equal(screen.getByRole('button', { name: 'Quizzes' }).getAttribute('aria-pressed'), 'true');
  fireEvent.click(screen.getByRole('button', { name: 'PDFs' }));
  fireEvent.click(screen.getByRole('button', { name: 'Unavailable' }));
  assert.deepEqual(choices, ['pdf']); assert.deepEqual(submissions, []);
  assert.equal(screen.getByRole('group', { name: 'Formats' }).querySelectorAll('svg').length, 3);
});

test('route navigation keeps native hrefs and current-page state', () => {
  function Location() { return React.createElement('output', null, useLocation().pathname); }
  render(React.createElement(MemoryRouter, { initialEntries: ['/marketplace'] },
    React.createElement(Navigation, { label: 'Marketplace', items: [
      { id: 'browse', to: '/marketplace', label: 'Browse', icon },
      { id: 'library', to: '/marketplace/library', label: 'My Library', icon },
    ] }), React.createElement(Location)));
  assert.equal(screen.getByRole('link', { name: 'Browse' }).getAttribute('aria-current'), 'page');
  fireEvent.click(screen.getByRole('link', { name: 'My Library' }));
  assert.equal(screen.getByRole('status').textContent, '/marketplace/library');
  assert.equal(screen.getByRole('link', { name: 'Browse' }).hasAttribute('aria-current'), false);
});

test('query-based sections identify exactly one selected route', () => {
  render(React.createElement(MemoryRouter, null, React.createElement(Navigation, {
    label: 'Analytics', selectedId: 'Content', items: ['Overview', 'Content'].map(id =>
      ({ id, label: id, to: `/studio?tab=${id.toLowerCase()}`, icon })),
  })));
  assert.equal(document.querySelectorAll('[aria-current="page"]').length, 1);
  assert.equal(screen.getByRole('link', { name: 'Content' }).getAttribute('href'), '/studio?tab=content');
});

test('the mounted provider switches actual root variables before paint and preserves custom overrides', () => {
  const updates = [];
  globalThis.navPreferences = { theme: 'black', updatePreference: (...args) => updates.push(args) };
  let current;
  function Probe() { current = useTheme(); return React.createElement('output', null, current.resolvedTheme); }
  render(React.createElement(ThemeProvider, null, React.createElement(Probe)));
  const root = document.documentElement;
  assert.equal(root.style.getPropertyValue('--color-bg'), '#000000');
  act(() => current.setTheme('light'));
  assert.equal(root.style.getPropertyValue('--color-bg'), '#F8F9FA');
  assert.equal(root.style.getPropertyValue('--color-primary-foreground'), '#FFFFFF');
  assert.equal(root.style.colorScheme, 'light');
  assert.equal(document.querySelector('meta[name="color-scheme"]').content, 'light');
  act(() => current.setCustomOverrides({ primary: '#123456' }));
  assert.equal(root.style.getPropertyValue('--color-primary'), '#123456');
  assert.equal(root.style.getPropertyValue('--button-radius'), root.style.getPropertyValue('--radius-control'));
  act(() => current.resetOverrides());
  assert.equal(root.style.getPropertyValue('--color-primary'), '#C73A00');
  assert.deepEqual(updates[0], ['theme', 'light']);
});

test('System follows OS changes with one listener and cleans up on unmount', () => {
  globalThis.navPreferences = { theme: 'system' };
  function Probe() { return React.createElement('output', null, useTheme().resolvedTheme); }
  const view = render(React.createElement(ThemeProvider, null, React.createElement(Probe)));
  assert.equal(listeners.size, 1);
  act(() => { systemDark = false; for (const listener of listeners) listener({ matches: false }); });
  assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'light');
  assert.equal(document.documentElement.dataset.themePreference, 'system');
  assert.equal(document.querySelector('meta[name="color-scheme"]').content, 'light dark');
  assert.equal(document.documentElement.style.getPropertyValue('--color-text'), '#111827');
  view.unmount(); assert.equal(listeners.size, 0);
});

test('theme changes keep the palette atomic and cancel a stale transition release', () => {
  globalThis.navPreferences = { theme: 'black' };
  const frames = new Map(); let nextFrame = 0, current;
  const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
  window.requestAnimationFrame = callback => { frames.set(++nextFrame, callback); return nextFrame; };
  window.cancelAnimationFrame = id => frames.delete(id);
  function Probe() { current = useTheme(); return null; }
  const flush = () => { const queued = [...frames.values()]; frames.clear(); for (const callback of queued) callback(0); };
  try {
    render(React.createElement(ThemeProvider, null, React.createElement(Probe)));
    flush(); flush();
    act(() => current.setTheme('light'));
    assert.equal(document.documentElement.dataset.themeChanging, 'true');
    assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#F8F9FA');
    act(() => current.setTheme('midnight'));
    assert.equal(frames.size, 1);
    flush(); assert.equal(document.documentElement.dataset.themeChanging, 'true');
    flush(); assert.equal(document.documentElement.hasAttribute('data-theme-changing'), false);
    assert.equal(document.documentElement.dataset.resolvedTheme, 'midnight');
  } finally { window.requestAnimationFrame = request; window.cancelAnimationFrame = cancel; }
});

test('readable muted and status colors follow each actual theme surface', () => {
  globalThis.navPreferences = { theme: 'black' };
  let current;
  function Probe() { current = useTheme(); return null; }
  render(React.createElement(ThemeProvider, null, React.createElement(Probe)));
  for (const name of ['black', 'light', 'midnight', 'high-contrast']) {
    act(() => current.setTheme(name));
    const colors = current.tokens.colors;
    for (const key of ['text', 'textSecondary', 'textMuted', 'success', 'warning', 'danger']) {
      assert.ok(calculateContrastRatio(colors[key], colors.surface) >= 4.5, `${name} ${key} text on surface`);
    }
  }
});
