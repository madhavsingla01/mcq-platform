import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { closeTestDOM, loadComponent, React, render, fireEvent, cleanup, act, MemoryRouter } from './theme-test-helper.mjs';
const require = createRequire(new URL('../apps/desktop-web/package.json', import.meta.url));
const { useLocation } = require('react-router-dom');
const { PageSearchContext, Methods, Create, Shared, MessageText, Calendar } = await loadComponent('../../tests/fixtures/latest-feedback-entry.jsx');
const h = React.createElement;
function Location() { return h('output', { 'data-testid': 'location' }, useLocation().pathname + useLocation().hash); }
afterEach(() => { cleanup(); delete globalThis.__testAxios; });
after(() => closeTestDOM());
test('Create landing has no duplicate navigation and sidebar search retains all five methods', () => {
  const view = render(h(MemoryRouter, null, h(Create), h(Methods)));
  assert.equal(document.querySelectorAll('a').length, 5);
  assert.equal(document.querySelector('.hub-grid'), null);
  view.rerender(h(MemoryRouter, null, h(PageSearchContext.Provider, { value: { query: 'spreadsheet', setQuery() {} } }, h(Methods))));
  assert.equal(document.querySelectorAll('a').length, 1);
  assert.ok(document.querySelector('a[href="/create/upload"]'));
});
test('shared comment uses banner and author footer and navigates inside the app', () => {
  render(h(MemoryRouter, null, h(Location), h(Shared, { message: { type: 'comment_share', comment: { body: 'A useful question',
    author: { name: 'Creator', avatar: '/avatar.png' }, quiz: { _id: 'a'.repeat(24), title: 'SQL Foundations', thumbnail: '/cover.png' } } } })));
  const link = document.querySelector('a'); assert.equal(link.target, ''); assert.match(link.textContent, /SQL Foundations.*Creator.*A useful question/);
  assert.equal(document.querySelectorAll('img').length, 2); fireEvent.click(link);
  assert.equal(document.querySelector('output').textContent, `/quiz/${'a'.repeat(24)}#comments`);
});
test('unavailable shares and unsafe image URLs do not create bogus destinations', () => {
  const view = render(h(MemoryRouter, null, h(Shared, { message: { type: 'comment_share', comment: null, text: 'Comment unavailable' } })));
  assert.equal(document.querySelector('a'), null);
  view.rerender(h(MemoryRouter, null, h(Shared, { message: { type: 'quiz_share', quiz: { _id: 'a'.repeat(24), title: '<script>bad</script>', thumbnail: 'javascript:alert(1)' } } })));
  assert.equal(document.querySelector('img'), null); assert.equal(document.querySelector('script'), null);
});
test('same-origin message links stay in app, external links remain protected new tabs', () => {
  render(h(MemoryRouter, null, h(Location), h(MessageText, { text: 'http://localhost:5173/marketplace https://example.com/resource' })));
  const links = document.querySelectorAll('a'); assert.equal(links[0].target, ''); assert.equal(links[1].target, '_blank'); assert.match(links[1].rel, /noopener/);
  fireEvent.click(links[0]); assert.equal(document.querySelector('output').textContent, '/marketplace');
});
test('compact calendar preserves totals, UTC and accessible daily detail', async () => {
  globalThis.__testAxios = { get: async () => ({ data: { success: true, data: { start: '2026-11-29', end: '2026-12-01', days: [{ date: '2026-11-30', count: 2 }, { date: '2026-12-01', count: 1 }] } } }) };
  await act(async () => render(h(Calendar, { refreshSignal: false })));
  assert.match(document.querySelector('.settings-calendar-header').textContent, /Past year.*UTC/);
  assert.deepEqual([...document.querySelectorAll('dd')].map(el => el.textContent), ['2 days', '2 days', '3']);
  assert.equal(document.querySelector('summary').textContent, 'Daily totals'); assert.equal(document.querySelectorAll('details li').length, 2);
});
