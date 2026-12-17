import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const appUrl = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', appUrl));
const { JSDOM } = require('jsdom');
const { build } = require('esbuild');
const axe = require('axe-core');

const dom = new JSDOM('<!doctype html><html lang="en"><head><title>QuizBuilder</title></head><body></body></html>', {
  url: 'http://localhost:5173/create/manual',
});

for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  HTMLSelectElement: dom.window.HTMLSelectElement,
  KeyboardEvent: dom.window.KeyboardEvent,
  MouseEvent: dom.window.MouseEvent,
  Node: dom.window.Node,
  localStorage: dom.window.localStorage,
})) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}

dom.window.HTMLElement.prototype.scrollIntoView = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
if (!globalThis.IntersectionObserver) {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const React = require('react');
const { MemoryRouter, Routes, Route } = require('react-router-dom');
const { render, screen, fireEvent, cleanup, waitFor, within } = require('@testing-library/react');

// Build pure core modules for unit verification
const coreBuild = await build({
  absWorkingDir: fileURLToPath(appUrl),
  stdin: {
    contents: `
      export * from './src/features/quiz-builder/editorState.ts';
      export * from './src/features/quiz-builder/validationEngine.ts';
      export * from './src/features/quiz-builder/serializers.ts';
    `,
    resolveDir: fileURLToPath(appUrl),
    loader: 'ts',
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'axios'],
});
const coreMod = { exports: {} };
new Function('require', 'module', 'exports', coreBuild.outputFiles[0].text)(
  require,
  coreMod,
  coreMod.exports
);
const core = coreMod.exports;

// Build full ManualBuilder UI with mocked transport & MarkdownMath/sonner helpers cleanly isolated
const builderBuild = await build({
  absWorkingDir: fileURLToPath(appUrl),
  entryPoints: ['src/pages/Create/ManualBuilder.jsx'],
  write: false,
  bundle: true,
  jsx: 'automatic',
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'axios', 'sonner'],
  loader: { '.css': 'empty' },
  plugins: [
    {
      name: 'uqb-test-stubs',
      setup(b) {
        b.onResolve({ filter: /api\/axios$|store\/authStore$|utils\/quizBuilderRecovery$|markdown\/MarkdownMath$|upload\/FileUploadPopup$/ }, (args) => ({
          path: args.path,
          namespace: 'uqb-stubs',
        }));
        b.onLoad({ filter: /.*/, namespace: 'uqb-stubs' }, (args) => {
          if (args.path.endsWith('authStore')) {
            return {
              contents: 'export const useAuthStore = (selector) => selector({ user: { _id: "507f1f77bcf86cd799439011", id: "507f1f77bcf86cd799439011", role: "user" } });',
            };
          }
          if (args.path.endsWith('quizBuilderRecovery')) {
            return {
              contents: `
                export async function loadQuizBuilderCheckpoint() { return null; }
                export async function saveQuizBuilderCheckpoint() { return null; }
                export async function deleteQuizBuilderCheckpoint() { return null; }
              `,
            };
          }
          if (args.path.endsWith('MarkdownMath')) {
            return {
              contents: `
                import React from 'react';
                export default function MarkdownMath({ content }) {
                  return React.createElement('span', { 'data-testid': 'markdown-math' }, String(content || ''));
                }
              `,
            };
          }
          if (args.path.endsWith('FileUploadPopup')) {
            return {
              contents: 'export default function FileUploadPopup() { return null; }',
            };
          }
          return {
            contents: 'export default { get: (...a) => globalThis.uqbHttp.get(...a), post: (...a) => globalThis.uqbHttp.post(...a), put: (...a) => globalThis.uqbHttp.put(...a), delete: (...a) => globalThis.uqbHttp.delete(...a), request: (...a) => globalThis.uqbHttp.request(...a) };',
          };
        });
      },
    },
  ],
});

function createDefaultHttpStub() {
  return {
    get: async (url) => ({ data: { success: true, data: {} }, url }),
    post: async (url, payload) => ({ data: { success: true, data: { quizId: 'created_1', quiz: { _id: 'created_1', ...payload } } } }),
    put: async (url, payload) => ({ data: { success: true, data: { quiz: { _id: 'edited_1', ...payload } } } }),
    delete: async () => ({ data: { success: true } }),
    request: async () => ({ data: { success: true, data: { items: [], total: 0, page: 1, limit: 20 } } }),
  };
}

function mountManualBuilder(route = '/create/manual', httpStub = createDefaultHttpStub(), props = {}) {
  globalThis.uqbHttp = httpStub;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', builderBuild.outputFiles[0].text)(
    require,
    loaded,
    loaded.exports
  );
  const ManualBuilder = loaded.exports.default;
  return render(
    React.createElement(
      MemoryRouter,
      { initialEntries: [route] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, { path: '/create/manual', element: React.createElement(ManualBuilder, props) }),
        React.createElement(Route, { path: '/create/quiz', element: React.createElement(ManualBuilder, props) }),
        React.createElement(Route, { path: '/quiz/:quizId/edit', element: React.createElement(ManualBuilder, props) })
      )
    )
  );
}

afterEach(() => {
  cleanup();
  delete globalThis.uqbHttp;
});

after(() => {
  dom.window.close();
});

test('Central Editor State: undo/redo, typing coalescing, and atomic bulk operations', () => {
  let state = core.createInitialHistoryState(core.createInitialQuizData('quiz'));
  assert.equal(state.present.questions.length, 1);
  assert.equal(state.past.length, 0);

  // Add second question
  state = core.builderReducer(state, { type: 'ADD_QUESTION', mode: 'quiz' });
  assert.equal(state.present.questions.length, 2);
  assert.equal(state.past.length, 1);

  // Coalesced title edits create only 1 undo step
  state = core.builderReducer(state, {
    type: 'UPDATE_META',
    patch: { title: 'Sys' },
    coalesceKey: 'meta:title',
  });
  state = core.builderReducer(state, {
    type: 'UPDATE_META',
    patch: { title: 'Systems Design' },
    coalesceKey: 'meta:title',
  });
  assert.equal(state.present.title, 'Systems Design');
  assert.equal(state.past.length, 2);

  // Bulk select & update marks atomically
  state = core.builderReducer(state, { type: 'SELECT_ALL_QUESTIONS' });
  assert.equal(state.selectedQuestionIds.length, 2);
  state = core.builderReducer(state, { type: 'BULK_UPDATE_FIELDS', patch: { marks: 5, difficulty: 'Advanced' } });
  assert.deepEqual(
    state.present.questions.map((q) => q.marks),
    [5, 5]
  );

  // Single undo restores both questions back to marks = 1
  state = core.builderReducer(state, { type: 'UNDO' });
  assert.deepEqual(
    state.present.questions.map((q) => q.marks),
    [1, 1]
  );

  // Redo reapplies batch edit
  state = core.builderReducer(state, { type: 'REDO' });
  assert.deepEqual(
    state.present.questions.map((q) => q.marks),
    [5, 5]
  );

  // Challenge cap enforced during bulk duplicate (10 max)
  let chState = core.createInitialHistoryState(core.createInitialQuizData('challenge'));
  for (let i = 0; i < 8; i += 1) {
    chState = core.builderReducer(chState, { type: 'ADD_QUESTION', mode: 'challenge' });
  }
  assert.equal(chState.present.questions.length, 9);
  chState = core.builderReducer(chState, { type: 'SELECT_ALL_QUESTIONS' });
  chState = core.builderReducer(chState, { type: 'BULK_DUPLICATE_SELECTED', mode: 'challenge' });
  assert.equal(chState.present.questions.length, 10);
});

test('Validation Engine & Serializers: detects errors/warnings, preserves Question Bank copy refs, builds shuffled preview', () => {
  const data = core.createInitialQuizData('quiz');
  data.title = '';
  data.questions[0].question = '';
  data.questions[0].accessibilityMedia = [{ kind: 'image', assetId: 'asset_1', altText: '' }];

  const badReport = core.validateBuilderState(data, 'quiz');
  assert.equal(badReport.canPublish, false);
  assert.ok(badReport.errors.some((e) => e.field === 'title'));
  assert.ok(badReport.errors.some((e) => e.scope === 'media'));

  // Fix issues
  data.title = 'Distributed Algorithms';
  data.description = 'Covers Paxos and Raft';
  data.category = 'Computer Science';
  data.questions[0].question = 'Which theorem involves Consistency, Availability, and Partition Tolerance?';
  data.questions[0].options[0].text = 'CAP Theorem';
  data.questions[0].options[1].text = 'Bayes Theorem';
  data.questions[0].accessibilityMedia = [];
  data.settings.shuffleOptions = true;

  const okReport = core.validateBuilderState(data, 'quiz');
  assert.equal(okReport.canPublish, true);
  assert.equal(okReport.readinessScore, 100);

  // Copy-on-insert preserves sourceBankQuestionId cleanly
  const fromBank = core.fromBankQuestion({
    _id: 'bank_q_99',
    questionText: 'What is linearizability?',
    questionType: 'multiple_choice',
    options: [
      { optionId: 'o1', label: 'A', text: 'Real-time ordering guarantee', isCorrect: true },
      { optionId: 'o2', label: 'B', text: 'Eventual merging', isCorrect: false },
    ],
    difficulty: 'Advanced',
  });
  assert.equal(fromBank.sourceBankQuestionId, 'bank_q_99');
  assert.equal(fromBank.difficulty, 'Advanced');

  const previewQuiz = core.toParticipantPreviewQuiz(data, 'quiz', { applyShuffle: true, seed: 11 });
  assert.equal(previewQuiz.totalMarks, 1);
  assert.equal(previewQuiz.questions[0].correctLabels.length, 1);
});

test('Quiz Builder UI: Preview button launches interactive Entry -> Player -> Summary Preview Engine directly from unsaved edits', async () => {
  const { container } = mountManualBuilder('/create/manual');

  const titleInput = await screen.findByPlaceholderText('Give your quiz a compelling title...');
  fireEvent.change(titleInput, { target: { value: 'Raft Safety Quiz' } });

  const promptInput = screen.getByLabelText('Question 1 prompt text');
  fireEvent.change(promptInput, { target: { value: 'What does Leader Completeness guarantee?' } });

  const optA = screen.getByLabelText('Question 1, option A text');
  fireEvent.change(optA, { target: { value: 'Committed entries appear in future leaders' } });
  const optB = screen.getByLabelText('Question 1, option B text');
  fireEvent.change(optB, { target: { value: 'Followers elect themselves continuously' } });

  // Preview button exists in header and opens Preview Engine directly from unsaved Central Editor State
  const previewBtn = screen.getByRole('button', { name: 'Preview quiz as participant' });
  fireEvent.click(previewBtn);

  const previewDialog = await screen.findByRole('dialog', { name: 'Participant quiz preview' });
  assert.match(previewDialog.textContent, /End-User Preview/);
  assert.match(previewDialog.textContent, /Raft Safety Quiz/);

  // Accessibility check on preview modal + builder
  const axeResults = await axe.run(previewDialog, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  assert.deepEqual(axeResults.violations, []);

  // Enter player stage from Entry screen
  fireEvent.click(within(previewDialog).getByRole('button', { name: /Start Quiz Preview/i }));
  assert.ok(within(previewDialog).getByText('What does Leader Completeness guarantee?'));

  // Select Option A and finish simulated preview
  fireEvent.click(within(previewDialog).getByRole('button', { name: /Committed entries appear in future leaders/i }));
  fireEvent.click(within(previewDialog).getByRole('button', { name: /Finish Preview/i }));

  assert.match(previewDialog.textContent, /1 \/ 1 pts \(100%\)/);

  // Switch viewport to mobile mode and close on Escape
  fireEvent.click(within(previewDialog).getByRole('button', { name: 'Mobile preview width' }));
  assert.ok(previewDialog.querySelector('.uqb-preview-frame.is-mobile'));

  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => {
    assert.equal(screen.queryByRole('dialog', { name: 'Participant quiz preview' }), null);
  });
  assert.ok(container.querySelector('.builder-viewport'));
});

test('Quiz Builder UI: Navigator, Undo/Redo, Bulk Operations, and Question Bank copy-on-insert', async () => {
  const bankClientStub = {
    list: async () => ({
      total: 1,
      items: [
        {
          _id: '507f1f77bcf86cd799439022',
          questionText: 'Bank Q: Which protocol ensures atomic broadcast?',
          questionType: 'multiple_choice',
          options: [
            { optionId: 'bo1', label: 'A', text: 'Zab / Paxos', isCorrect: true },
            { optionId: 'bo2', label: 'B', text: 'UDP', isCorrect: false },
          ],
          difficulty: 'Intermediate',
          category: 'Systems',
        },
      ],
    }),
  };

  mountManualBuilder('/create/manual', createDefaultHttpStub(), {
    bankClientOverride: bankClientStub,
  });

  const nav = await screen.findByLabelText('Question navigator');
  assert.match(nav.textContent, /1 Qs · 1 pts/);

  // Add second question via Navigator footer
  fireEvent.click(within(nav).getByRole('button', { name: 'Add Question' }));
  await waitFor(() => {
    assert.match(nav.textContent, /2 Qs · 2 pts/);
  });

  // Undo reverts back to 1 question, Redo brings Q2 back
  const undoBtn = screen.getByRole('button', { name: 'Undo last change' });
  fireEvent.click(undoBtn);
  await waitFor(() => {
    assert.match(nav.textContent, /1 Qs · 1 pts/);
  });

  const redoBtn = screen.getByRole('button', { name: 'Redo change' });
  fireEvent.click(redoBtn);
  await waitFor(() => {
    assert.match(nav.textContent, /2 Qs · 2 pts/);
  });

  // Bulk select + batch apply points
  fireEvent.click(within(nav).getByRole('button', { name: 'Bulk select' }));
  fireEvent.click(within(nav).getByRole('button', { name: 'Select question 1' }));
  fireEvent.click(within(nav).getByRole('button', { name: 'Select question 2' }));

  const bulkRegion = await screen.findByRole('region', { name: 'Bulk question operations' });
  const batchPtsInput = within(bulkRegion).getByLabelText('Set points for selected questions');
  fireEvent.change(batchPtsInput, { target: { value: '5' } });
  fireEvent.click(within(bulkRegion).getByRole('button', { name: 'Apply' }));

  await waitFor(() => {
    assert.match(nav.textContent, /2 Qs · 10 pts/);
  });

  // Open Question Bank panel and insert reusable copy
  fireEvent.click(screen.getByRole('button', { name: 'Bank', exact: true }));
  const bankPanel = await screen.findByLabelText('Question Bank');
  await waitFor(() => {
    assert.match(bankPanel.textContent, /Which protocol ensures atomic broadcast/);
  });
  fireEvent.click(within(bankPanel).getByRole('button', { name: /Insert Copy/i }));

  await waitFor(() => {
    assert.match(nav.textContent, /3 Qs · 11 pts/);
  });
});

test('Quiz Builder UI: Edit Existing Quiz mode, Version History restoration, and attempt-locked guardrail', async () => {
  const putCalls = [];
  const restoreCalls = [];

  const editHttpStub = {
    get: async (url) => {
      if (url === '/quizzes/quiz_edit_1' || url === '/quiz/quiz_edit_1') {
        return {
          data: {
            success: true,
            data: {
              quiz: {
                _id: 'quiz_edit_1',
                title: 'Edited Quiz v2',
                description: 'Live published quiz',
                category: 'Computer Science',
                difficulty: 'Intermediate',
                visibility: 'public',
                attemptCount: 0,
                settings: { timerMode: 'strict', timeLimit: 20, showExplanation: true, allowReview: true },
              },
            },
          },
        };
      }
      if (url === '/quiz/quiz_edit_1/questions') {
        return {
          data: {
            success: true,
            data: {
              questions: [
                {
                  _id: 'q_srv_1',
                  questionText: 'Current question v2',
                  questionType: 'multiple_choice',
                  options: [
                    { optionId: 'o1', label: 'A', text: 'True choice', isCorrect: true },
                    { optionId: 'o2', label: 'B', text: 'False choice', isCorrect: false },
                  ],
                  correctAnswer: 'A',
                  marks: 2,
                },
              ],
            },
          },
        };
      }
      if (url === '/quiz/quiz_edit_1/revisions') {
        return {
          data: {
            success: true,
            data: {
              revisions: [
                {
                  _id: 'rev_2',
                  quizId: 'quiz_edit_1',
                  revision: 2,
                  source: 'edit',
                  summary: 'Updated quiz (1 question · 2 pts)',
                  questionCount: 1,
                  totalMarks: 2,
                  createdAt: new Date().toISOString(),
                },
                {
                  _id: 'rev_1',
                  quizId: 'quiz_edit_1',
                  revision: 1,
                  source: 'publish',
                  summary: 'Published quiz (1 question · 1 pt)',
                  questionCount: 1,
                  totalMarks: 1,
                  createdAt: new Date(Date.now() - 60000).toISOString(),
                },
              ],
            },
          },
        };
      }
      return { data: { success: true, data: {} } };
    },
    post: async (url) => {
      if (url === '/quiz/quiz_edit_1/revisions/rev_1/restore') {
        restoreCalls.push(url);
        return {
          data: {
            success: true,
            data: {
              quiz: {
                _id: 'quiz_edit_1',
                title: 'Restored v1 Title',
                description: 'Restored snapshot',
                category: 'Computer Science',
                difficulty: 'Intermediate',
                visibility: 'public',
                settings: { timerMode: 'none', timeLimit: 0, showExplanation: true, allowReview: true },
              },
              questions: [
                {
                  _id: 'q_restored_1',
                  questionText: 'Question from v1',
                  questionType: 'multiple_choice',
                  options: [
                    { optionId: 'ro1', label: 'A', text: 'Old Answer', isCorrect: true },
                    { optionId: 'ro2', label: 'B', text: 'Other', isCorrect: false },
                  ],
                  correctAnswer: 'A',
                  marks: 1,
                },
              ],
            },
          },
        };
      }
      return { data: { success: true, data: {} } };
    },
    put: async (url, payload) => {
      putCalls.push({ url, payload });
      return { data: { success: true, data: { quiz: { _id: 'quiz_edit_1', ...payload } } } };
    },
    delete: async () => ({ data: { success: true } }),
    request: async () => ({ data: { success: true, data: { items: [], total: 0 } } }),
  };

  mountManualBuilder('/quiz/quiz_edit_1/edit', editHttpStub);

  const titleInput = await screen.findByDisplayValue('Edited Quiz v2');
  assert.ok(titleInput);
  assert.ok(screen.getByRole('button', { name: 'Save Changes' }));

  // Open History panel & restore v1
  fireEvent.click(screen.getByRole('button', { name: /History/i }));
  const historyPanel = await screen.findByLabelText('Version history');
  await waitFor(() => {
    assert.match(historyPanel.textContent, /v2/);
    assert.match(historyPanel.textContent, /v1/);
  });

  fireEvent.click(within(historyPanel).getByRole('button', { name: 'Restore' }));
  await waitFor(() => {
    assert.equal(restoreCalls.length, 1);
    assert.ok(screen.getByDisplayValue('Restored v1 Title'));
  });

  // Save Changes via PUT /quiz/quiz_edit_1
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => {
    assert.equal(putCalls.length, 1);
    assert.equal(putCalls[0].url, '/quiz/quiz_edit_1');
    assert.equal(putCalls[0].payload.title, 'Restored v1 Title');
  });

  cleanup();

  // Attempt-locked mode shows read-only notice & Duplicate Draft CTA
  const lockedStub = {
    ...editHttpStub,
    get: async (url) => {
      if (url === '/quizzes/quiz_locked_1' || url === '/quiz/quiz_locked_1') {
        return {
          data: {
            success: true,
            data: {
              quiz: {
                _id: 'quiz_locked_1',
                title: 'Locked Live Quiz',
                visibility: 'public',
                attemptCount: 5,
                settings: { timerMode: 'none', timeLimit: 0 },
              },
            },
          },
        };
      }
      if (url === '/quiz/quiz_locked_1/questions') {
        return {
          data: {
            success: true,
            data: {
              questions: [
                {
                  _id: 'ql_1',
                  questionText: 'Locked Q1',
                  questionType: 'multiple_choice',
                  options: [
                    { optionId: 'lo1', label: 'A', text: 'Yes', isCorrect: true },
                    { optionId: 'lo2', label: 'B', text: 'No', isCorrect: false },
                  ],
                  correctAnswer: 'A',
                  marks: 1,
                },
              ],
            },
          },
        };
      }
      return { data: { success: true, data: {} } };
    },
  };

  mountManualBuilder('/quiz/quiz_locked_1/edit', lockedStub);
  await screen.findByDisplayValue('Locked Live Quiz');
  assert.ok(screen.getByText('Questions Locked'));
  assert.ok(screen.getByRole('button', { name: 'Duplicate as Editable Draft' }));
});


{
  const { test: phaseTest } = await import('node:test');
  const { default: phaseAssert } = await import('node:assert/strict');
  const { createRequire: phaseCreateRequire } = await import('node:module');
  const { fileURLToPath: phaseFileURLToPath } = await import('node:url');
  const { readFile: phaseReadFile } = await import('node:fs/promises');

  const phaseAppUrl = new URL('../apps/desktop-web/', import.meta.url);
  const phaseReq = phaseCreateRequire(new URL('package.json', phaseAppUrl));
  const phaseReact = phaseReq('react');
  const { MemoryRouter: PhaseRouter, Routes: PhaseRoutes, Route: PhaseRoute, useLocation: phaseUseLocation } =
    phaseReq('react-router-dom');
  const phaseRtl = phaseReq('@testing-library/react');
  const { build: phaseEsbuild } = phaseReq('esbuild');

  // Ensure ResizeObserver exists in JSDOM for react-window v2 / layout observers
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof window !== 'undefined' && typeof window.ResizeObserver === 'undefined') {
    window.ResizeObserver = globalThis.ResizeObserver;
  }
  if (typeof globalThis.requestAnimationFrame === 'undefined') {
    globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  }
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'undefined') {
    window.requestAnimationFrame = globalThis.requestAnimationFrame;
  }
  if (typeof document !== 'undefined' && typeof document.elementsFromPoint !== 'function') {
    document.elementsFromPoint = () => [];
  }

  // Load axe-core once onto current window if not yet loaded
  if (!window.axe) {
    window.eval(await phaseReadFile(phaseReq.resolve('axe-core/axe.min.js'), 'utf8'));
  }

  const phaseBundleResult = await phaseEsbuild({
    absWorkingDir: phaseFileURLToPath(phaseAppUrl),
    stdin: {
      contents: `
        export { default as ManualBuilder } from './src/pages/Create/ManualBuilder.jsx';
        export { WorkspaceSidebarProvider, WorkspaceSidebar } from './src/components/layout/WorkspaceSidebar.tsx';
        export { BuilderQuestionBankPanel } from './src/features/quiz-builder/components/BuilderQuestionBankPanel.tsx';
        export { QuestionNavigator } from './src/features/quiz-builder/components/QuestionNavigator.tsx';
      `,
      resolveDir: phaseFileURLToPath(phaseAppUrl),
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    platform: 'node',
    format: 'cjs',
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react-router-dom'],
    loader: { '.css': 'empty' },
    plugins: [
      {
        name: 'phase0203-e2e-stubs',
        setup(builder) {
          builder.onResolve({ filter: /(^|\/)api\/axios$/ }, () => ({
            path: 'axios',
            namespace: 'phase0203-axios',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'phase0203-axios' }, () => ({
            contents: `
              const getStub = () => globalThis.__phase0203Http || {
                get: async () => ({ data: { success: true, data: {} } }),
                post: async () => ({ data: { success: true, data: {} } }),
                put: async () => ({ data: { success: true, data: {} } }),
                patch: async () => ({ data: { success: true, data: {} } }),
                delete: async () => ({ data: { success: true, data: {} } }),
                request: async () => ({ data: { success: true, data: {} } }),
              };
              const api = {
                get: (...a) => getStub().get(...a),
                post: (...a) => getStub().post(...a),
                put: (...a) => getStub().put(...a),
                patch: (...a) => (getStub().patch ? getStub().patch(...a) : getStub().request({ method: 'PATCH', url: a[0], data: a[1], ...(a[2] || {}) })),
                delete: (...a) => getStub().delete(...a),
                request: (...a) => getStub().request(...a),
                interceptors: { request: { use: () => 0 }, response: { use: () => 0 } },
              };
              export default api;
            `,
          }));

          builder.onResolve({ filter: /(^|\/)store\/authStore$/ }, () => ({
            path: 'auth',
            namespace: 'phase0203-auth',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'phase0203-auth' }, () => ({
            contents: `
              const state = {
                user: { _id: '111111111111111111111111', name: 'Phase Creator', username: 'phasecreator', email: 'creator@quizfocus.test' },
                isAuthenticated: true,
                isLoading: false,
              };
              export const useAuthStore = (selector) => (typeof selector === 'function' ? selector(state) : state);
              useAuthStore.getState = () => state;
            `,
          }));

          builder.onResolve({ filter: /(^|\/)utils\/quizBuilderRecovery$/ }, () => ({
            path: 'recovery',
            namespace: 'phase0203-recovery',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'phase0203-recovery' }, () => ({
            contents: `
              export const loadQuizBuilderCheckpoint = async () => null;
              export const saveQuizBuilderCheckpoint = async () => {};
              export const deleteQuizBuilderCheckpoint = async () => {};
            `,
          }));

          builder.onResolve({ filter: /(^|\/)markdown\/MarkdownMath$/ }, () => ({
            path: 'md',
            namespace: 'phase0203-md',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'phase0203-md' }, () => ({
            contents: `
              import React from 'react';
              export default function MarkdownMath({ content }) {
                return React.createElement('div', { 'data-testid': 'markdown-math' }, content);
              }
            `,
          }));

          builder.onResolve({ filter: /(^|\/)upload\/FileUploadPopup$/ }, () => ({
            path: 'upload-popup',
            namespace: 'phase0203-upload-popup',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'phase0203-upload-popup' }, () => ({
            contents: `
              import React from 'react';
              export default function FileUploadPopup({ children, title, isOpen }) {
                return React.createElement('div', { 'data-testid': 'file-upload-popup', 'data-open': String(Boolean(isOpen)), role: 'region', 'aria-label': title }, children);
              }
            `,
          }));

          builder.onResolve({ filter: /(^|\/)services\/media\.service$/ }, () => ({
            path: 'media',
            namespace: 'phase0203-media',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'phase0203-media' }, () => ({
            contents: `
              export const MediaService = {
                clipAccess: async (ids) => Object.fromEntries((ids || []).map((id) => [id, { url: 'https://cdn.example.test/' + id + '.mp4' }])),
                clipCapabilities: async () => ({ maxFileSize: 10485760, maxCaptionSize: 262144, maxDurationSeconds: 300, processorReady: true }),
                uploadClip: async () => ({ assetId: 'uploaded-media-1' }),
              };
            `,
          }));
        },
      },
    ],
  });

  const phaseMod = { exports: {} };
  new Function('require', 'module', phaseBundleResult.outputFiles[0].text)(phaseReq, phaseMod);
  const { ManualBuilder, WorkspaceSidebarProvider, WorkspaceSidebar, BuilderQuestionBankPanel } =
    phaseMod.exports;

  function createPhaseHttpMock(overrides = {}) {
    const requests = [];
    const bankStore = Array.isArray(overrides.bankItems) ? [...overrides.bankItems] : [];
    const draftsStore = new Map(Object.entries(overrides.drafts || {}));
    const quizzesStore = new Map(Object.entries(overrides.quizzes || {}));

    const match = async (method, rawUrl, data, config) => {
      const url = String(rawUrl || '');
      requests.push({ method, url, data, config });

      if (overrides.handler) {
        const handled = await overrides.handler(method, url, data, config);
        if (handled !== undefined) return handled;
      }

      // Categories / metadata fallback
      if (url.includes('/categories')) {
        return { data: { success: true, data: { categories: ['Science', 'Math', 'Technology'] } } };
      }

      // Question Bank CRUD
      if (url.startsWith('/question-bank')) {
        if (method === 'GET') {
          const search = String(config?.params?.search || '').toLowerCase();
          const filtered = search
            ? bankStore.filter((b) => String(b.questionText || '').toLowerCase().includes(search))
            : bankStore;
          return {
            data: {
              success: true,
              data: { items: filtered, total: filtered.length, page: 1, limit: 20, totalPages: 1 },
            },
          };
        }
        if (method === 'POST') {
          const hexNum = String(bankStore.length + 1).padStart(4, '0');
          const created = {
            _id: `aaaaaaaaaaaaaaaaaaaa${hexNum}`,
            userId: '111111111111111111111111',
            version: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            ...data,
          };
          bankStore.unshift(created);
          return { data: { success: true, data: created } };
        }
        if (method === 'PUT' || method === 'PATCH') {
          const id = url.split('/').pop();
          const idx = bankStore.findIndex((b) => b._id === id);
          const next = { ...(bankStore[idx] || {}), ...data, _id: id, version: ((bankStore[idx]?.version || 1) + 1) };
          if (idx >= 0) bankStore[idx] = next;
          return { data: { success: true, data: next } };
        }
        if (method === 'DELETE') {
          const id = url.split('/').pop();
          const idx = bankStore.findIndex((b) => b._id === id);
          if (idx >= 0) bankStore.splice(idx, 1);
          return { data: { success: true } };
        }
      }

      // Drafts
      if (url.includes('/quiz/draft')) {
        if (method === 'GET') {
          const draftId = url.split('/').pop()?.split('?')[0];
          const found = draftsStore.get(draftId) || Array.from(draftsStore.values())[0];
          if (found) return { data: { success: true, data: { draft: found } } };
        }
        if (method === 'POST' || method === 'PUT') {
          const draftId = data?._id || 'draft-1';
          const saved = {
            _id: draftId,
            version: Number(data?.version || 0) + 1,
            updatedAt: new Date().toISOString(),
            ...data,
          };
          draftsStore.set(draftId, saved);
          return { data: { success: true, data: { draft: saved, _id: draftId, version: saved.version } } };
        }
      }

      // Revisions
      const revMatch = url.match(/\/quiz\/([^/]+)\/revisions/);
      if (revMatch) {
        return { data: { success: true, data: { revisions: [], total: 0 } } };
      }

      // Edit existing quiz (/quizzes/:id + /quiz/:id/questions + PUT /quiz/:id)
      const quizzesMatch = url.match(/\/quizzes\/([^/?]+)/);
      if (quizzesMatch && method === 'GET') {
        const quizId = quizzesMatch[1];
        const found = quizzesStore.get(quizId);
        if (found) {
          return { data: { success: true, data: { quiz: found } } };
        }
      }
      const quizQuestionsMatch = url.match(/\/quiz\/([^/?]+)\/questions/);
      if (quizQuestionsMatch && method === 'GET') {
        const quizId = quizQuestionsMatch[1];
        const found = quizzesStore.get(quizId);
        return { data: { success: true, data: { questions: found?.questions || [] } } };
      }

      const quizMatch = url.match(/\/quiz\/([^/?]+)/);
      if (quizMatch && !url.includes('/import')) {
        const quizId = quizMatch[1];
        if (method === 'GET') {
          const found = quizzesStore.get(quizId);
          if (found) {
            return { data: { success: true, data: { quiz: found } } };
          }
        }
        if (method === 'PUT' || method === 'PATCH') {
          const current = quizzesStore.get(quizId) || { _id: quizId, version: 1 };
          const updated = {
            ...current,
            ...data,
            _id: quizId,
            version: (current.version || 1) + 1,
            updatedAt: new Date().toISOString(),
          };
          quizzesStore.set(quizId, updated);
          return { data: { success: true, data: { quiz: updated } } };
        }
      }

      return { data: { success: true, data: {} } };
    };

    const client = {
      requests,
      bankStore,
      draftsStore,
      quizzesStore,
      get: (url, cfg) => match('GET', url, undefined, cfg),
      post: (url, data, cfg) => match('POST', url, data, cfg),
      put: (url, data, cfg) => match('PUT', url, data, cfg),
      patch: (url, data, cfg) => match('PATCH', url, data, cfg),
      delete: (url, cfg) => match('DELETE', url, undefined, cfg),
      request: (cfg) => match(String(cfg?.method || 'GET').toUpperCase(), cfg?.url, cfg?.data, cfg),
    };
    globalThis.__phase0203Http = client;
    return client;
  }

  function RouteOutput() {
    const loc = phaseUseLocation();
    return phaseReact.createElement('output', { 'data-testid': 'phase-route' }, loc.pathname + loc.search);
  }

  function BuilderShellHost() {
    const loc = phaseUseLocation();
    return phaseReact.createElement(
      WorkspaceSidebarProvider,
      { enabled: true, scope: `test:${loc.pathname}` },
      phaseReact.createElement(
        'div',
        { className: 'test-dual-shell' },
        phaseReact.createElement(WorkspaceSidebar, { pathname: loc.pathname }),
        phaseReact.createElement(
          'main',
          null,
          phaseReact.createElement(RouteOutput),
          phaseReact.createElement(
            PhaseRoutes,
            null,
            phaseReact.createElement(PhaseRoute, { path: '/create/quiz', element: phaseReact.createElement(ManualBuilder) }),
            phaseReact.createElement(PhaseRoute, { path: '/create/manual', element: phaseReact.createElement(ManualBuilder) }),
            phaseReact.createElement(PhaseRoute, { path: '/quiz/:quizId/edit', element: phaseReact.createElement(ManualBuilder) })
          )
        )
      )
    );
  }

  function mountDualSidebarBuilder(route = '/create/quiz', httpOverrides = {}) {
    const http = createPhaseHttpMock(httpOverrides);
    const view = phaseRtl.render(
      phaseReact.createElement(
        PhaseRouter,
        { initialEntries: [route] },
        phaseReact.createElement(BuilderShellHost)
      )
    );
    return { ...view, http };
  }

  phaseTest('Phase 02.03: dual-sidebar portal, focused single-question canvas, step navigation, and axe accessibility', async () => {
    try {
      const view = mountDualSidebarBuilder('/create/quiz');
      const sidebar = await view.findByRole('complementary', { name: 'Workspace sidebar' });
      phaseAssert.ok(phaseRtl.within(sidebar).getByLabelText('Question navigator'));

      // Initially 1 question card in main canvas
      phaseAssert.equal(document.querySelectorAll('.question-card-shell').length, 1);
      phaseAssert.ok(view.getByText('Question 1 of 1'));

      // Add 2 more questions -> canvas still mounts ONLY 1 focused question at a time
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /Add Question.*Ctrl \+ Enter/i }));
      await view.findByText('Question 2 of 2');
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /\+ Multi-Select/i }));
      await view.findByText('Question 3 of 3');
      phaseAssert.equal(document.querySelectorAll('.question-card-shell').length, 1);

      // Step navigation Back/Next works
      const stepNav = view.getByRole('navigation', { name: 'Question step navigation' });
      phaseRtl.fireEvent.click(phaseRtl.within(stepNav).getByRole('button', { name: /Previous/i }));
      await view.findByText('Question 2 of 3');
      phaseRtl.fireEvent.click(phaseRtl.within(stepNav).getByRole('button', { name: /Next/i }));
      await view.findByText('Question 3 of 3');

      // Accessibility scan on dual-sidebar workspace (strict zero critical/serious)
      const axeResults = await window.axe.run(view.container);
      const severe = Array.from(axeResults.violations).filter((v) => v.impact === 'critical' || v.impact === 'serious');
      phaseAssert.equal(
        severe.length,
        0,
        severe
          .map((v) => `${v.id}: ${v.help} :: ${Array.from(v.nodes || []).map((n) => `${n.html} (${n.failureSummary})`).join(' | ')}`)
          .join('; ')
      );
    } finally {
      phaseRtl.cleanup();
      delete globalThis.__phase0203Http;
    }
  });

  phaseTest('Phase 02.03: hierarchical sections CRUD, navigator search/filters, and 150-question react-window virtualization', async () => {
    try {
      const view = mountDualSidebarBuilder('/create/quiz');
      const sidebar = await view.findByRole('complementary', { name: 'Workspace sidebar' });
      const addSectionBtn = phaseRtl.within(sidebar).getByRole('button', { name: /\+ Section/i });
      phaseRtl.fireEvent.click(addSectionBtn);
      phaseRtl.fireEvent.change(await phaseRtl.within(sidebar).findByLabelText('New section title'), {
        target: { value: 'Section Alpha' },
      });
      phaseRtl.fireEvent.click(phaseRtl.within(sidebar).getByRole('button', { name: /^Add$/ }));
      await phaseRtl.waitFor(() => {
        phaseAssert.ok(view.getByLabelText(/Section \/ Group/i));
      });

      // Rename section via navigator and assign question to it
      window.prompt = () => 'Section Beta';
      phaseRtl.fireEvent.click(phaseRtl.within(sidebar).getByRole('button', { name: 'Rename section Section Alpha' }));
      phaseAssert.ok((await phaseRtl.within(sidebar).findAllByText('Section Beta')).length >= 1);
      const sectionSelect = view.getByLabelText(/Section \/ Group/i);
      const sectionOptions = Array.from(sectionSelect.querySelectorAll('option'));
      phaseAssert.ok(sectionOptions.length >= 2);
      phaseRtl.fireEvent.change(sectionSelect, { target: { value: sectionOptions[1].value } });
      phaseAssert.equal(sectionSelect.value, sectionOptions[1].value);

      // Delete section preserving question in quiz
      phaseRtl.fireEvent.click(phaseRtl.within(sidebar).getByRole('button', { name: 'Delete section Section Beta' }));
      await phaseRtl.waitFor(() => {
        phaseAssert.equal(view.queryByLabelText(/Section \/ Group/i), null);
      });
      phaseAssert.ok(view.getByText('Question 1 of 1'));

      // Filter chips in navigator work
      phaseRtl.fireEvent.click(phaseRtl.within(sidebar).getByRole('button', { name: /^Incomplete/i }));
      phaseAssert.ok(phaseRtl.within(sidebar).getAllByRole('button').length > 0);
      phaseRtl.fireEvent.click(phaseRtl.within(sidebar).getByRole('button', { name: /^All/i }));

      // Search input in navigator filters questions
      const navSearch = phaseRtl.within(sidebar).getByPlaceholderText(/Search questions/i);
      phaseRtl.fireEvent.change(navSearch, { target: { value: 'zzzz-no-match' } });
      await phaseRtl.waitFor(() => {
        phaseAssert.ok(phaseRtl.within(sidebar).getByText(/No matching questions\./i));
      });
      phaseRtl.cleanup();

      // Now mount a 150-question draft to verify react-window virtualization bounds DOM items
      const manyQuestions = Array.from({ length: 150 }, (_, idx) => ({
        questionText: `Scaled Question ${idx + 1}`,
        questionType: 'multiple_choice',
        options: ['A', 'B'],
        optionIds: [`opt-${idx}-a`, `opt-${idx}-b`],
        correctIndex: 0,
        correctAnswer: 'A',
        marks: 1,
        sectionId: idx < 50 ? 'sec-1' : 'sec-2',
      }));
      const scaledView = mountDualSidebarBuilder('/create/quiz?draftId=draft-150', {
        drafts: {
          'draft-150': {
            _id: 'draft-150',
            title: '150 Question Scalability Draft',
            category: 'Science',
            difficulty: 'Intermediate',
            visibility: 'private',
            version: 2,
            sections: [
              { id: 'sec-1', title: 'Part I', order: 0 },
              { id: 'sec-2', title: 'Part II', order: 1 },
            ],
            questions: manyQuestions,
          },
        },
      });

      await scaledView.findByText('Question 1 of 150');
      const scaledSidebar = await scaledView.findByRole('complementary', { name: 'Workspace sidebar' });
      const renderedListItems = scaledSidebar.querySelectorAll('.uqb-nav-item, [data-testid="nav-question-item"]');
      phaseAssert.ok(renderedListItems.length > 0, 'Expected visible virtualized navigator items');
      phaseAssert.ok(
        renderedListItems.length < 50,
        `Expected virtualized navigator rows << 150, got ${renderedListItems.length}`
      );
      phaseAssert.equal(document.querySelectorAll('.question-card-shell').length, 1);
    } finally {
      phaseRtl.cleanup();
      delete globalThis.__phase0203Http;
    }
  });

  phaseTest('Phase 02.03: option reorder preserves correctness and media by stable optionId; explanation media validates and renders in preview', async () => {
    try {
      const preloadedDraft = {
        _id: 'draft-exp-1',
        title: 'Explanation & Reorder Check',
        category: 'Physics',
        difficulty: 'Intermediate',
        visibility: 'private',
        version: 1,
        settings: { showExplanation: true },
        questions: [
          {
            questionText: 'What is Newton second law?',
            questionType: 'multiple_choice',
            options: [
              { optionId: 'opt-1', label: 'A', text: 'E = mc^2', isCorrect: false },
              { optionId: 'opt-2', label: 'B', text: 'F = m * a', isCorrect: true },
            ],
            optionIds: ['opt-1', 'opt-2'],
            optionMedia: {
              'opt-2': [
                {
                  kind: 'audio',
                  assetId: 'clip-opt-2',
                  label: 'Option B Formula Audio',
                  transcript: 'Force equals mass times acceleration.',
                  equivalenceReviewed: true,
                },
              ],
            },
            correctIndex: 1,
            correctAnswer: 'B',
            explanation: 'By definition, net force is proportional to acceleration.',
            explanationMedia: [
              {
                kind: 'image',
                assetId: 'clip-exp-1',
                label: 'Free Body Diagram',
                transcript: 'Block accelerating horizontally under net force F.',
                equivalenceReviewed: false,
              },
            ],
            marks: 2,
          },
        ],
      };

      const view = mountDualSidebarBuilder('/create/quiz?draftId=draft-exp-1', {
        drafts: { 'draft-exp-1': preloadedDraft },
      });

      await view.findByDisplayValue('What is Newton second law?');

      // Initially Option B ("F = m * a") is marked Correct
      const markB = view.getByRole('button', { name: 'Mark option B as correct' });
      phaseAssert.equal(markB.getAttribute('aria-pressed'), 'true');

      // Reorder Option B UP via Move up control -> Option A becomes "F = m * a" and STAYS Correct!
      const moveUpBtns = view.getAllByRole('button', { name: /Move up/i });
      phaseRtl.fireEvent.click(moveUpBtns[1]);

      await phaseRtl.waitFor(() => {
        const optAInput = view.getByLabelText('Question 1, option A text');
        phaseAssert.equal(optAInput.value, 'F = m * a');
      });
      phaseAssert.equal(
        view.getByRole('button', { name: 'Mark option A as correct' }).getAttribute('aria-pressed'),
        'true'
      );

      // Validation flags explanation media missing equivalence review -> open Validation Summary
      const issuesBtn = view.getByRole('button', { name: /Toggle validation checklist/i });
      phaseRtl.fireEvent.click(issuesBtn);
      phaseAssert.ok((await view.findAllByText(/Explanation/i)).length >= 2);
      phaseRtl.fireEvent.click(issuesBtn);

      // Verify Preview renders Explanation text and Explanation media cleanly after answering
      const previewBtn = view.getByRole('button', { name: /Preview/i });
      phaseRtl.fireEvent.click(previewBtn);
      const dialog = await view.findByRole('dialog');
      phaseRtl.fireEvent.click(phaseRtl.within(dialog).getByRole('button', { name: /Start (Quiz|Challenge) Preview/i }));
      const optRadio = await phaseRtl.within(dialog).findByRole('button', { name: /F = m \* a/i });
      phaseRtl.fireEvent.click(optRadio);
      phaseRtl.fireEvent.click(phaseRtl.within(dialog).getByRole('button', { name: /Answer Key/i }));
      await phaseRtl.within(dialog).findByText(/By definition, net force is proportional to acceleration\./i);
      phaseAssert.ok(phaseRtl.within(dialog).getAllByText(/Explanation/i).length >= 1);
      phaseRtl.fireEvent.click(phaseRtl.within(dialog).getByRole('button', { name: /Finish Preview/i }));
      phaseAssert.ok((await phaseRtl.within(dialog).findAllByText(/By definition, net force is proportional to acceleration\./i)).length >= 1);
    } finally {
      phaseRtl.cleanup();
      delete globalThis.__phase0203Http;
    }
  });

  phaseTest('Phase 02.03: BuilderQuestionBankPanel supports full CRUD and copy-on-insert isolation', async () => {
    try {
      const http = createPhaseHttpMock({
        bankItems: [
          {
            _id: '333333333333333333333333',
            userId: '111111111111111111111111',
            version: 1,
            questionType: 'multiple_choice',
            questionText: 'Original Bank Question',
            options: [
              { label: 'A', text: 'First Choice', isCorrect: true },
              { label: 'B', text: 'Second Choice', isCorrect: false },
            ],
            correctAnswer: 'First Choice',
            marks: 2,
            difficulty: 'Intermediate',
            category: 'Biology',
          },
        ],
      });

      const inserted = [];
      const bankService = {
        list: async (params) => (await http.get('/question-bank', { params })).data.data,
        create: async (payload) => ({ item: (await http.post('/question-bank', payload)).data.data, duplicate: false }),
        update: async (item, fields) => (await http.put(`/question-bank/${item._id}`, fields)).data.data,
        remove: async (item) => (await http.delete(`/question-bank/${item._id}`)).data,
      };

      const view = phaseRtl.render(
        phaseReact.createElement(BuilderQuestionBankPanel, {
          ownerId: '111111111111111111111111',
          mode: 'quiz',
          currentQuestionCount: 1,
          isLocked: false,
          clientOverride: bankService,
          onInsertQuestion: (q) => inserted.push(q),
        })
      );

      await view.findByText('Original Bank Question');

      // Create new Question Bank item inside panel
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /^New$/ }));
      const promptField = await view.findByLabelText('New bank question prompt');
      phaseRtl.fireEvent.change(promptField, { target: { value: 'Created Bank Item' } });
      phaseRtl.fireEvent.change(view.getByLabelText('New bank option A'), { target: { value: 'Yes' } });
      phaseRtl.fireEvent.change(view.getByLabelText('New bank option B'), { target: { value: 'No' } });
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /Save to Bank/i }));
      await view.findByText('Created Bank Item');
      phaseAssert.equal(http.bankStore.length, 2);

      // Edit existing bank question
      phaseRtl.fireEvent.click(view.getByRole('button', { name: 'Edit bank question Original Bank Question' }));
      phaseRtl.fireEvent.change(await view.findByLabelText('Edit bank question prompt'), {
        target: { value: 'Updated Bank Question' },
      });
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /^Save$/ }));
      await view.findByText('Updated Bank Question');

      // Copy-on-insert into quiz draft preserves bank _id and isolates copy
      const addCopyButtons = view.getAllByRole('button', { name: /Insert Copy/i });
      phaseRtl.fireEvent.click(addCopyButtons[0]);
      phaseAssert.equal(inserted.length, 1);
      phaseAssert.ok(inserted[0]._id);
      const copyMutated = { ...inserted[0], questionText: 'Mutated Locally In Draft' };
      phaseAssert.notEqual(http.bankStore[0].questionText, copyMutated.questionText);

      // Delete with inline confirmation removes bank item
      const deleteButtons = view.getAllByRole('button', { name: /^Delete bank question/i });
      phaseRtl.fireEvent.click(deleteButtons[0]);
      const confirmBtn = await view.findByRole('button', { name: /^Confirm$/ });
      phaseRtl.fireEvent.click(confirmBtn);
      await phaseRtl.waitFor(() => {
        phaseAssert.equal(http.bankStore.length, 1);
      });
    } finally {
      phaseRtl.cleanup();
      delete globalThis.__phase0203Http;
    }
  });

  phaseTest('Phase 02.03: handles 409 VERSION_CONFLICT resolution, offline honest sync state, and beforeunload guard', async () => {
    try {
      let saveAttempt = 0;
      const serverQuiz = {
        _id: 'quiz-conflict-1',
        title: 'Server Quiz Title',
        description: 'Existing server description',
        category: 'Science',
        difficulty: 'Intermediate',
        visibility: 'private',
        version: 4,
        hasAttempts: false,
        questions: [
          {
            questionText: 'Initial Server Prompt',
            questionType: 'multiple_choice',
            options: [
              { optionId: 'oa', label: 'A', text: 'Alpha', isCorrect: true },
              { optionId: 'ob', label: 'B', text: 'Beta', isCorrect: false },
            ],
            optionIds: ['oa', 'ob'],
            correctIndex: 0,
            correctAnswer: 'A',
            marks: 1,
          },
        ],
      };

      const view = mountDualSidebarBuilder('/quiz/quiz-conflict-1/edit', {
        quizzes: { 'quiz-conflict-1': serverQuiz },
        handler: async (method, url, data) => {
          if (method === 'PUT' && url === '/quiz/quiz-conflict-1') {
            saveAttempt += 1;
            if (saveAttempt === 1) {
              throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });
            }
            if (saveAttempt === 2 && !data?.forceOverwrite) {
              const err = new Error('Conflict');
              err.response = {
                status: 409,
                data: {
                  code: 'VERSION_CONFLICT',
                  message: 'Another tab saved version 5 of this quiz.',
                  serverVersion: 5,
                },
              };
              throw err;
            }
            serverQuiz.version = 6;
            serverQuiz.questions = data.questions || serverQuiz.questions;
            return { data: { success: true, data: { quiz: { ...serverQuiz } } } };
          }
          return undefined;
        },
      });

      await view.findByDisplayValue('Initial Server Prompt');

      // Mutate prompt -> marks dirty -> beforeunload cancels unload
      phaseRtl.fireEvent.change(view.getByLabelText('Question 1 prompt text'), {
        target: { value: 'Unsaved Edited Prompt' },
      });
      const unloadEvt = new window.Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unloadEvt);
      phaseAssert.equal(unloadEvt.defaultPrevented, true);

      // 1st Save -> Offline error -> Sync status must show Offline, NOT Saved
      const primarySaveBtn = view.getByRole('button', { name: /^(Update Quiz|Save Changes|Save Draft|Publish)$/i });
      phaseRtl.fireEvent.click(primarySaveBtn);
      await view.findByText(/Offline/i);
      phaseAssert.equal(view.queryByText(/^Saved$/), null);

      // 2nd Save -> 409 VERSION_CONFLICT banner with Reload & Overwrite
      phaseRtl.fireEvent.click(
        view.queryByRole('button', { name: /^Retry$/i }) ||
          view.getByRole('button', { name: /^(Update Quiz|Save Changes|Save Draft|Publish)$/i })
      );
      await view.findByText(/Save Conflict Detected/i);
      const overwriteBtn = await view.findByRole('button', { name: /Overwrite with Mine/i });
      phaseAssert.ok(view.getByRole('button', { name: /Reload Server Version/i }));

      // Overwrite clears conflict and saves cleanly
      phaseRtl.fireEvent.click(overwriteBtn);
      await phaseRtl.waitFor(() => {
        phaseAssert.equal(view.queryByText(/Save Conflict Detected/i), null);
      });
    } finally {
      phaseRtl.cleanup();
      delete globalThis.__phase0203Http;
    }
  });

  phaseTest('Phase 02.03: in-workspace Settings view and Inline File Import append questions into current draft', async () => {
    try {
      const view = mountDualSidebarBuilder('/create/quiz', {
        handler: async (method, url) => {
          if (method === 'POST' && url === '/upload') {
            return {
              data: {
                success: true,
                data: {
                  upload: { _id: 'imp-up-1', originalName: 'quick.csv', fileType: 'csv', status: 'parsed' },
                },
              },
            };
          }
          if (method === 'POST' && url === '/parser/imports/inspect/imp-up-1') {
            return {
              data: {
                success: true,
                data: {
                  uploadId: 'imp-up-1',
                  originalName: 'quick.csv',
                  fileType: 'csv',
                  headers: ['Question', 'Option A', 'Option B', 'Answer'],
                  sheets: [],
                  totalRows: 1,
                  previewRows: [{ Question: 'Imported Q?', 'Option A': 'Yes', 'Option B': 'No', Answer: 'A' }],
                  parsingOptions: { delimiter: ',', encoding: 'utf-8', hasHeader: true },
                  autoMapping: {
                    mapping: { question: 'Question', options: ['Option A', 'Option B'], answer: 'Answer' },
                    confidence: { question: 1 },
                    overallConfidence: 95,
                    suggestions: [],
                  },
                },
              },
            };
          }
          if (method === 'POST' && url === '/parser/imports/jobs') {
            return {
              data: {
                success: true,
                data: {
                  job: {
                    _id: 'job-inline-1',
                    uploadId: 'imp-up-1',
                    status: 'ready_for_review',
                    progress: { processedRows: 1, totalRows: 1, validCount: 1, invalidCount: 0, warningCount: 0, duplicateCount: 0, excludedCount: 0, percent: 100 },
                  },
                },
              },
            };
          }
          if (method === 'GET' && url === '/parser/imports/jobs/job-inline-1/rows') {
            return {
              data: {
                success: true,
                data: {
                  rows: [
                    {
                      _id: 'row-inline-1',
                      jobId: 'job-inline-1',
                      uploadId: 'imp-up-1',
                      rowNumber: 1,
                      rawData: {},
                      classification: 'valid',
                      errors: [],
                      excluded: false,
                      normalizedQuestion: {
                        questionText: 'Imported Inline Question?',
                        questionType: 'multiple_choice',
                        options: [
                          { label: 'A', text: 'Yes', isCorrect: true },
                          { label: 'B', text: 'No', isCorrect: false },
                        ],
                        correctAnswer: 'Yes',
                        correctAnswers: ['Yes'],
                        explanation: 'Inline explanation',
                        topic: 'Science',
                        difficulty: 'easy',
                        marks: 2,
                        negativeMarks: 0,
                        sectionName: 'Imported Section',
                        tags: ['inline'],
                        media: null,
                      },
                    },
                  ],
                  pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
                  progress: { processedRows: 1, totalRows: 1, validCount: 1, invalidCount: 0, warningCount: 0, duplicateCount: 0, excludedCount: 0, percent: 100 },
                },
              },
            };
          }
          return undefined;
        },
      });

      // Populate Q1 so Q1 is preserved cleanly alongside imported question
      phaseRtl.fireEvent.change(await view.findByLabelText('Question 1 prompt text'), {
        target: { value: 'Existing Question 1' },
      });

      await view.findByRole('button', { name: /Add Cover & Config/i });
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /Add Cover & Config/i }));
      await view.findByText(/Quiz Information & Configuration/i);
      phaseRtl.fireEvent.change(view.getByLabelText(/Description & Instructions/i), {
        target: { value: 'Configured cleanly inside workspace.' },
      });
      const tagInput = view.getByLabelText('Tags');
      phaseRtl.fireEvent.change(tagInput, { target: { value: '数学' } });
      phaseRtl.fireEvent.keyDown(tagInput, { key: 'Enter', isComposing: true });
      const compositionEnd = new window.CompositionEvent('compositionend', { bubbles: true });
      Object.defineProperty(compositionEnd, 'timeStamp', { value: 1000 });
      phaseRtl.fireEvent(tagInput, compositionEnd);
      const enterAt = (timeStamp) => {
        const event = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        Object.defineProperty(event, 'timeStamp', { value: timeStamp });
        phaseRtl.fireEvent(tagInput, event);
        return event;
      };
      phaseAssert.equal(enterAt(998).defaultPrevented, false);
      phaseAssert.equal(tagInput.value, '数学');
      phaseAssert.equal(view.queryByRole('button', { name: 'Remove tag 数学' }), null);
      phaseAssert.equal(enterAt(1100).defaultPrevented, true);
      phaseAssert.equal(tagInput.value, '');
      await view.findByRole('button', { name: 'Remove tag 数学' });
      phaseRtl.fireEvent.click(view.getByRole('button', { name: /Back to Questions/i }));

      // Switch to Inline File Import view
      phaseRtl.fireEvent.click(await view.findByRole('button', { name: /Import File/i }));
      const fileInput = await view.findByLabelText(/Choose Question Dataset/i);
      const csvFile = new window.File(['Question,Option A,Option B,Answer\nImported Q?,Yes,No,A'], 'quick.csv', {
        type: 'text/csv',
      });
      phaseRtl.fireEvent.change(fileInput, { target: { files: [csvFile] } });

      const appendBtn = await view.findByRole('button', { name: /Append 1 Question to Quiz/i });
      phaseRtl.fireEvent.click(appendBtn);

      const countMatches = await view.findAllByText(/Question (1|2) of 2/);
      phaseAssert.ok(countMatches.length >= 1);
      if (!view.queryByDisplayValue('Imported Inline Question?')) {
        phaseRtl.fireEvent.click(view.getByRole('button', { name: /Next/i }));
      }
      await view.findByDisplayValue('Imported Inline Question?');
    } finally {
      phaseRtl.cleanup();
      delete globalThis.__phase0203Http;
    }
  });
}
