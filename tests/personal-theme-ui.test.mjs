import assert from 'node:assert/strict';
import { before, after, afterEach, test } from 'node:test';
import { initTestDOM, closeTestDOM, loadComponent, React, render, fireEvent, cleanup, act } from './theme-test-helper.mjs';
const store = await loadComponent('src/store/settingsStore.js');
const { default: Editor } = await loadComponent('src/pages/Settings/components/PersonalThemeSettings.tsx');
const { ThemeProvider } = await loadComponent('src/design-system/context/ThemeContext.tsx');
const css = ':root { --color-bg: #102030; --color-primary: #ff5500; }';
before(() => initTestDOM());
afterEach(() => { cleanup(); store.setServerSessionAuthenticated(false); localStorage.clear(); delete globalThis.__testAuth; delete globalThis.__testAxios; });
after(() => closeTestDOM());
function mount() {
  globalThis.__testAuth = { user: { _id: 'personal-css-owner' } };
  globalThis.__testAxios = { patch: async () => ({ data: {} }) };
  store.setServerSessionAuthenticated(true, 'personal-css-owner');
  const tree = () => React.createElement(ThemeProvider, null, React.createElement(Editor));
  const view = render(tree()); return () => view.rerender(tree());
}
const button = text => [...document.querySelectorAll('button')].find(item => item.textContent === text);
function openUpload() {
  fireEvent.click(button('Upload'));
  const dialog = document.querySelector('.qf-small-popup');
  assert.ok(dialog?.open, 'the upload popup should open from the Upload button');
  return dialog;
}
async function upload(text, overrides = {}) {
  const dialog = openUpload();
  await act(async () => fireEvent.change(dialog.querySelector('input[type="file"]'), { target: { files: [{ name: 'palette.css', size: text.length, text: async () => text, ...overrides }] } }));
}
test('uploaded CSS is saved, replaceable and removable without changing the base theme', async () => {
  mount(); const original = document.documentElement.style.getPropertyValue('--color-bg');
  assert.equal(document.querySelector('textarea'), null);
  assert.equal(openUpload().querySelector('a')?.getAttribute('href'), '/settings/help#theme-css-guide');
  await upload(css);
  assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), original);
  fireEvent.submit(document.querySelector('form'));
  assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#102030');
  assert.equal(JSON.parse(localStorage.getItem('mcq.settings.preferences.v2:personal-css-owner')).personalThemeCss, css);
  await upload(':root { --color-bg: #fff; }'); fireEvent.click(button('Cancel changes'));
  assert.equal(button('Save CSS').disabled, true);
  fireEvent.click(button('Remove personal CSS'));
  assert.equal(store.useSettingsStore.getState().personalThemeCss, '');
  assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), original);
});
test('invalid CSS and unsupported files cannot replace saved preferences', async () => {
  mount();
  for (const [text, overrides] of [ [':root { --color-bg: url(https://evil.example); }', {}], [css, { name: 'palette.js' }], [css, { size: 32769 }] ]) {
    await upload(text, overrides); assert.ok(document.querySelector('[role="alert"]')); assert.equal(store.useSettingsStore.getState().personalThemeCss, '');
  }
});
test('pending file reads cannot cross an account switch', async () => {
  const rerender = mount(); await upload(css);
  assert.equal(store.useSettingsStore.getState().personalThemeCss, '');
  let finish;
  fireEvent.change(openUpload().querySelector('input[type="file"]'), { target: { files: [{ name: 'pending.css', size: css.length, text: () => new Promise(resolve => { finish = resolve; }) }] } });
  act(() => { store.setServerSessionAuthenticated(true, 'another-css-owner'); globalThis.__testAuth = { user: { _id: 'another-css-owner' } }; rerender(); });
  await act(async () => finish(css));
  assert.equal(button('Save CSS'), undefined); assert.equal(store.useSettingsStore.getState().personalThemeCss, '');
});
