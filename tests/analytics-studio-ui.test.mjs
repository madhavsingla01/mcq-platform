import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom');
const { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Analytics</title><body></body></html>', {
  url: 'http://localhost:5173',
});
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { MemoryRouter } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, waitFor } = require('@testing-library/react');
const built = await build({
  absWorkingDir: fileURLToPath(app), entryPoints: ['src/pages/Studio/Studio.tsx'], write: false, bundle: true,
  jsx: 'automatic', platform: 'node', format: 'cjs', external: ['react', 'react/jsx-runtime', 'react-router-dom', 'axios'],
  loader: { '.css': 'empty' }, plugins: [{ name: 'analytics-api', setup(build) {
    build.onResolve({ filter: /api\/axios$|store\/authStore$/ }, ({ path }) => ({ path, namespace: 'analytics-api' }));
    build.onLoad({ filter: /.*/, namespace: 'analytics-api' }, ({ path }) => ({ contents: path.endsWith('authStore')
      ? 'export const useAuthStore = () => ({user:{id:"abcdef0123456789abcdef01"}});'
      : 'export default globalThis.studioHttp;' }));
  } }],
});

const activity = { starts: 12, completions: 8, abandonments: 1, participants: 0, submissions: 0,
  seconds: 120, timedCompletions: 8, quizzesPublished: 0, challengesPublished: 0,
  gradedAnswers: 16, correctAnswers: 12, likesReceived: 0, commentsReceived: 0, linkSharesRecorded: 0,
  impressions: 20, attributedViews: 10 };
export const report = {
  range: { from: '2026-11-12', to: '2026-11-18' }, comparison: { from: '2026-11-05', to: '2026-11-11' }, history: null,
  summary: activity, previous: { ...activity, starts: 6 }, daily: [{ date: '2026-11-18', ...activity }],
  recent: [], items: [], catalogAvailable: true, hasReachTracking: true, audience: null,
  reach: { sources: [], searches: [] }, funnel: [], questionSamples: 0,
};
function mount(get, route = '/studio?tab=overview&from=2026-11-12&to=2026-11-18') {
  globalThis.studioHttp = { get };
  const current = { exports: {} };
  new Function('require', 'module', built.outputFiles[0].text)(require, current);
  render(React.createElement(MemoryRouter, { initialEntries: [route] },
    React.createElement('main', null, React.createElement(current.exports.default))));
}
afterEach(() => { cleanup(); delete globalThis.studioHttp; });
after(() => dom.window.close());

test('service failure can retry with exactly the same date filters', async () => {
  const requests = [];
  mount(async (url, options) => {
    requests.push([url, String(options.params)]);
    if (requests.length === 1) throw { isAxiosError: true, response: { status: 503 }, apiFailure: { message: 'Downstream service unavailable' } };
    return { data: { success: true, data: report } };
  });
  assert.match((await screen.findByRole('alert')).textContent, /temporarily unavailable/);
  fireEvent.click(screen.getByRole('button', { name: 'Try again', exact: true }));
  await screen.findByText('Quiz starts', { selector: '.studio-stat-label' });
  assert.equal(screen.queryByRole('alert'), null);
  assert.deepEqual(requests[0], requests[1]);
});

test('all Analytics sections navigate without losing the selected report', async () => {
  mount(async url => url === '/analytics/studio'
    ? { data: { success: true, data: report } } : Promise.reject(new Error('Optional report unavailable')));
  await screen.findByText('Quiz starts', { selector: '.studio-stat-label' });
  for (const name of ['Content', 'Reach', 'Engagement', 'Audience', 'Revenue', 'Trends', 'Research', 'Advanced', 'Overview']) {
    const link = screen.getByRole('link', { name, exact: true });
    assert.match(link.getAttribute('href'), /from=2026-11-12/);
    fireEvent.click(link);
    await waitFor(() => assert.equal(link.getAttribute('aria-current'), 'page'));
  }
  assert.ok(screen.getByRole('heading', { name: 'Creator overview' }));
});

test('malformed report responses never become fabricated analytics', async () => {
  mount(async () => ({ data: { success: true, data: { summary: { starts: 'invalid' } } } }));
  await screen.findByRole('alert');
  assert.equal(screen.queryByText('Quiz starts', { selector: '.studio-stat-label' }), null);
  assert.ok(screen.getByRole('button', { name: 'Try again', exact: true }));
});

test('saved reports retain valid entries while rejecting malformed or inherited metric names', async () => {
  const key = 'quizfocus-studio-v1/abcdef0123456789abcdef01';
  localStorage.setItem(key, JSON.stringify([null, 42, { name: 'Valid range', query: 'tab=advanced', metric: 'starts' },
    { name: 'Invalid metric', query: '', metric: 'constructor' }, { name: 'Object metric', query: '', metric: {} }]));
  try {
    mount(async url => url === '/analytics/studio' ? { data: { success: true, data: report } }
      : Promise.reject(new Error('Optional report unavailable')), '/studio?tab=advanced&from=2026-11-12&to=2026-11-18');
    await screen.findByRole('heading', { name: 'Saved reports' });
    assert.ok(screen.getByRole('button', { name: 'Valid range', exact: true }));
    assert.equal(screen.queryByRole('button', { name: 'Invalid metric', exact: true }), null);
    assert.equal(screen.queryByRole('button', { name: 'Object metric', exact: true }), null);
  } finally { localStorage.removeItem(key); }
});
