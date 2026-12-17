import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { initTestDOM, resetDOM, closeTestDOM, loadComponent, React, render, fireEvent, within, MemoryRouter } from './theme-test-helper.mjs';

initTestDOM();
const admin = await loadComponent('src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
const listener = await loadComponent('src/design-system/context/systemThemeListener.ts');
const contrast = await loadComponent('src/design-system/utils/contrast.ts');
const { ThemeConfigSchema, ThemeHistoryManager: history } = admin;
const require = createRequire(new URL('../apps/desktop-web/package.json', import.meta.url));
const { toast } = require('sonner');
const valid = version => ({ name: 'Theme ' + version, version, theme: 'black', tokens: { '--color-bg': '#000000' } });
afterEach(resetDOM); after(closeTestDOM);

test('actual theme module validates imported records and recovers valid history entries without trusting storage JSON', () => {
  for (const malformed of [null, [], { tokens: [] }, { tokens: { '--color-bg': {} } }]) assert.equal(ThemeConfigSchema.safeParse(malformed).success, false);
  localStorage.setItem(history.STORAGE_KEY, JSON.stringify([null, valid(1), { tokens: [] }, valid(2)]));
  assert.deepEqual(history.getHistory(), [valid(1), valid(2)]);
  assert.equal(history.pushVersion(valid(3)), 3);
  assert.deepEqual(history.rollback(), valid(2));
  localStorage.setItem(history.STORAGE_KEY, '{broken'); assert.deepEqual(history.getHistory(), []);
  localStorage.setItem(history.STORAGE_KEY, '{}'); assert.deepEqual(history.getHistory(), []);
});

test('blocked storage getters fail safely and cannot report a saved theme history', () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('Storage is blocked'); } });
  try {
    assert.deepEqual(history.getHistory(), []);
    assert.throws(() => history.pushVersion(valid(1)), /storage is unavailable/i);
  } finally { Object.defineProperty(window, 'localStorage', descriptor); }
});

test('system theme modern and legacy change listeners retain matching cleanup', () => {
  const original = window.matchMedia;
  try {
    for (const modern of [true, false]) {
      const callbacks = new Set();
      const media = { matches: true, ...(modern ? {
        addEventListener: (name, callback) => { assert.equal(name, 'change'); callbacks.add(callback); },
        removeEventListener: (name, callback) => { assert.equal(name, 'change'); callbacks.delete(callback); },
      } : { addListener: callback => callbacks.add(callback), removeListener: callback => callbacks.delete(callback) }) };
      window.matchMedia = () => media; assert.equal(listener.getSystemTheme(), 'dark');
      const values = [], unsubscribe = listener.subscribeToSystemTheme(value => values.push(value));
      media.matches = false; callbacks.forEach(callback => callback({ matches: false }));
      assert.deepEqual(values, [false]); unsubscribe(); assert.equal(callbacks.size, 0);
    }
    window.matchMedia = undefined; assert.equal(listener.getSystemTheme(), 'dark');
    assert.doesNotThrow(listener.subscribeToSystemTheme(() => {}));
  } finally { window.matchMedia = original; }
});

test('contrast parser and existing AA thresholds retain their opaque-color behavior', () => {
  for (const color of ['#abc', '#abcd', '#aabbcc', '#aabbccdd', 'rgb(170, 187, 204)', 'rgba(170,187,204,0.3)']) {
    assert.deepEqual(contrast.parseColor(color), { r: 170, g: 187, b: 204 });
  }
  assert.deepEqual(contrast.parseColor('invalid-color'), { r: 0, g: 0, b: 0 });
  assert.equal(contrast.calculateContrastRatio('#fff', '#000'), 21);
  assert.equal(contrast.meetsWcagAA('#767676', '#fff'), true);
  assert.equal(contrast.meetsWcagAA('#777', '#fff'), false);
  assert.equal(contrast.meetsWcagAA('#888', '#fff', true), true);
});

test('actual Admin publish reports quota failure while retaining the current visible theme', () => {
  const view = render(React.createElement(MemoryRouter, null,
    React.createElement(admin.AccessContext.Provider, { value: { actorId: 'abcdef0123456789abcdef01', permissions: ['manage_settings'] } },
      React.createElement(admin.ThemeProvider, null, React.createElement(admin.default)))));
  const originalSet = window.Storage.prototype.setItem, originalToast = toast.error, originalError = console.error;
  const messages = [], before = document.documentElement.style.cssText;
  window.Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); };
  toast.error = message => messages.push(message); console.error = () => {};
  try {
    fireEvent.click(within(view.container).getByRole('button', { name: /publish changes/i }));
    assert.ok(messages.some(message => /history could not be saved/i.test(message)));
    assert.equal(document.documentElement.style.cssText, before);
    assert.deepEqual(history.getHistory(), []);
  } finally { window.Storage.prototype.setItem = originalSet; toast.error = originalToast; console.error = originalError; }
});


test('actual contrast comparison uses unrounded normal and large text thresholds', () => {
  const almostNormal = contrast.calculateContrastRatio('rgb(118,119,118)', '#fff');
  assert.ok(almostNormal > 4.49 && almostNormal < 4.5);
  assert.equal(contrast.meetsWcagAA('rgb(118,119,118)', '#fff'), false);
  const almostLarge = contrast.calculateContrastRatio('rgb(148,149,151)', '#fff');
  assert.ok(almostLarge > 2.995 && almostLarge < 3);
  assert.equal(contrast.meetsWcagAA('rgb(148,149,151)', '#fff', true), false);
});

test('actual contrast composites translucent text and supports the personal CSS color grammar', () => {
  for (const value of ['rgba(255,255,255,0.1)', 'rgb(100% 100% 100% / 10%)', 'hsla(0,0%,100%,.1)']) {
    const ratio = contrast.calculateContrastRatio(value, '#000');
    assert.ok(Math.abs(ratio - 1.200456511) < 0.000001, value + ': ' + ratio);
    assert.equal(contrast.meetsWcagAA(value, '#000'), false);
  }
  assert.equal(contrast.calculateContrastRatio('transparent', '#fff'), 1);
  assert.equal(contrast.calculateContrastRatio('#fff0', '#000'), 1);
  assert.equal(contrast.calculateContrastRatio('#ffffff00', '#000'), 1);
  assert.equal(contrast.calculateContrastRatio('hsl(360 100% 100%)', 'rgb(0% 0% 0%)'), 21);
  assert.equal(contrast.calculateContrastRatio('rgb(300 -10 0)', '#000'), contrast.calculateContrastRatio('#f00', '#000'));
});

test('unknown colors or translucent backdrops cannot be approved as opaque black', () => {
  for (const value of ['invalid-color', 'var(--missing)', 'rgb(255,255,255) trailing', 'rgba(1,2,3,no)', 'hsl(0 0 0)']) {
    assert.equal(Number.isNaN(contrast.calculateContrastRatio(value, '#fff')), true, value);
    assert.equal(contrast.meetsWcagAA(value, '#fff'), false, value);
  }
  assert.equal(Number.isNaN(contrast.calculateContrastRatio('#fff', 'rgba(0,0,0,.5)')), true);
  assert.equal(contrast.formatContrastRatio(Number.NaN), 'Not measurable');
  assert.equal(contrast.calculateContrastRatio('#fff', 'rgba(0,0,0,.5)', '#000'), 21);
  assert.equal(contrast.meetsWcagAA('#fff', 'rgba(0,0,0,.5)', false, '#000'), true);
  assert.equal(Number.isNaN(contrast.calculateContrastRatio('#fff', '#0008', 'transparent')), true);
});

test('actual Admin contrast badges reject translucent text and incomplete color input', () => {
  const view = render(React.createElement(MemoryRouter, null,
    React.createElement(admin.AccessContext.Provider, { value: { actorId: 'abcdef0123456789abcdef01', permissions: ['manage_settings'] } },
      React.createElement(admin.ThemeProvider, null, React.createElement(admin.default)))));
  const row = [...view.container.querySelectorAll('.admin-contrast-row')].find(node => node.textContent.includes('Text vs Canvas'));
  assert.ok(row);
  fireEvent.change(within(view.container).getByRole('textbox', { name: 'Canvas Background hex value' }), { target: { value: '#000000' } });
  fireEvent.change(within(view.container).getByRole('textbox', { name: 'Primary Text hex value' }), { target: { value: 'rgba(255,255,255,0.1)' } });
  assert.ok(row.querySelector('.admin-contrast-badge.fail'));
  assert.match(row.textContent, /1\.2:1/);
  fireEvent.change(within(view.container).getByRole('textbox', { name: 'Primary Text hex value' }), { target: { value: 'rgb(' } });
  assert.match(row.textContent, /Not measurable/);
  assert.ok(row.querySelector('.admin-contrast-badge.fail'));
});


test('production preset audits keep finite opaque ratios and resolve surfaces over their canvas', async () => {
  const { semanticThemes } = await loadComponent('src/design-system/tokens/semantic.ts');
  for (const theme of Object.values(semanticThemes)) {
    const result = contrast.auditThemeContrast(theme);
    assert.equal(result.checks.length, 4);
    for (const check of result.checks) {
      assert.ok(Number.isFinite(check.ratio), theme.name + ': ' + check.fgName);
      assert.equal(check.passesNormal, check.ratio >= 4.5);
      assert.equal(check.passesLarge, check.ratio >= 3);
    }
  }
  const theme = { ...semanticThemes.black, colors: { ...semanticThemes.black.colors, bgSurface: 'rgba(255,255,255,.1)' } };
  const surface = contrast.auditThemeContrast(theme).checks.find(check => check.bgName === 'bgSurface');
  assert.ok(surface);
  assert.ok(surface.ratio < 21 && surface.ratio > 17);
  assert.equal(contrast.calculateContrastRatio('hsl(0,100%,50%)', '#000'), contrast.calculateContrastRatio('#f00', '#000'));
  assert.equal(contrast.calculateContrastRatio('hsl(-120 100% 50%)', '#000'), contrast.calculateContrastRatio('#00f', '#000'));
});
