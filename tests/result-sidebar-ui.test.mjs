import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const app = new URL('../apps/desktop-web/', import.meta.url), require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom'), { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, localStorage: dom.window.localStorage })) Object.defineProperty(globalThis, name, { configurable: true, value });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = callback => setTimeout(callback, 0);
const React = require('react'), { MemoryRouter, Routes, Route } = require('react-router-dom');
const { render, screen, cleanup, fireEvent } = require('@testing-library/react');
const built = await build({ absWorkingDir: fileURLToPath(app), stdin: { contents: "export {default} from './src/pages/Result/Result'; export {WorkspaceSidebarProvider, WorkspaceSidebar} from './src/components/layout/WorkspaceSidebar';", resolveDir: fileURLToPath(app) },
  write: false, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom'], loader: { '.css': 'empty' },
  plugins: [{ name: 'result-fixtures', setup(builder) {
    builder.onResolve({ filter: /api\/axios$|store\/uiStore$|components\/media\/AccessibleMedia$|components\/ui$/ }, ({ path }) => ({ path, namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: path.endsWith('axios') ? 'export default {get: async () => ({data: {data: globalThis.resultFixture}})}'
      : path.endsWith('uiStore') ? 'const state={workspaceSidebarCollapsed:false,workspaceSidebarWidth:232,setWorkspaceSidebarCollapsed:()=>{},setWorkspaceSidebarWidth:()=>{}};export const useUIStore=s=>s(state);'
        : path.endsWith('AccessibleMedia') ? 'export default function Media(){return null}'
          : 'import React from "react";export function Button({children,onClick}){return React.createElement("button",{onClick},children)};export function Badge(){return null};export function Spinner(){return React.createElement("p",null,"Loading")}' }));
  } }],
});
function mount(sealed, initialPage = 'overview') {
  globalThis.resultFixture = { isChallenge: sealed, deadlinePassed: !sealed, allowReview: true,
    attempt: { score: sealed ? null : 3, totalMarks: 5, percentage: sealed ? null : 60, totalQuestions: 1, totalTimeMs: 2000,
      correctCount: 1, quizId: { _id: 'quiz', title: 'Scoped result', settings: {} }, answers: [{ questionId: 'question', selectedAnswer: 'A', isCorrect: true }] },
    questions: [{ _id: 'question', questionText: 'Which choice?', questionType: 'multiple_choice', correctAnswer: 'A', options: [{ label: 'A', text: 'Choice A' }] }] };
  const module = { exports: {} }; new Function('require', 'module', built.outputFiles[0].text)(require, module);
  render(React.createElement(MemoryRouter, { initialEntries: [`/result/attempt${initialPage === 'overview' ? '' : '/' + initialPage}`] }, React.createElement(module.exports.WorkspaceSidebarProvider, { scope: 'owner:/result/attempt' },
    React.createElement(module.exports.WorkspaceSidebar, { pathname: '/result/attempt' }), React.createElement(Routes, null,
      ...['overview', 'performance', 'timeline', 'review'].map(page => React.createElement(Route, {
        key: page, path: `/result/:attemptId${page === 'overview' ? '' : '/' + page}`,
        element: React.createElement('main', null, React.createElement(module.exports.default, { page })) }))))));
}
afterEach(() => { cleanup(); delete globalThis.resultFixture; });
after(() => dom.window.close());
test('result sidebar links stay within this attempt and open the selected result page', async () => {
  mount(false); const nav = await screen.findByRole('navigation', { name: 'Result navigation' });
  assert.equal(nav.closest('aside').getAttribute('aria-label'), 'Workspace sidebar');
  for (const link of nav.querySelectorAll('a')) assert.match(link.getAttribute('href'), /^\/result\/attempt(?:\/(?:performance|timeline|review))?$/);
  assert.equal(nav.querySelector('a[aria-current="page"]').textContent, 'Overview');
  fireEvent.click(screen.getByRole('link', { name: 'Review answers' }));
  assert.equal((await screen.findByRole('link', { name: 'Review answers' })).getAttribute('aria-current'), 'page');
  assert.ok(await screen.findByRole('heading', { name: 'Review answers', level: 2 }));
  assert.ok(await screen.findByRole('button', { name: /Question 1.*Which choice/ }));
  assert.equal(document.querySelector('.result-sidebar-summary dd').textContent, '3/5');
  assert.equal(screen.queryByRole('link', { name: 'Explore quizzes' }), null);
});
test('sealed results do not expose scores or review shortcuts in the secondary sidebar', async () => {
  mount(true); await screen.findByRole('navigation', { name: 'Result navigation' });
  assert.equal(screen.queryByRole('link', { name: 'Review answers' }), null);
  assert.equal(screen.queryByRole('link', { name: 'Question timeline' }), null);
  assert.deepEqual([...document.querySelectorAll('.result-sidebar-summary dd')].slice(0, 2).map(node => node.textContent), ['Sealed', 'Sealed']);
});

test('opening a sealed review deep link cannot reveal question answers', async () => {
  mount(true, 'review'); await screen.findByRole('navigation', { name: 'Result navigation' });
  assert.equal(screen.queryByRole('button', { name: /Which choice/ }), null);
  assert.equal(document.querySelector('.r-review-body'), null);
  assert.deepEqual([...document.querySelectorAll('.result-sidebar-summary dd')].slice(0, 2).map(node => node.textContent), ['Sealed', 'Sealed']);
});
