import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const appUrl = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', appUrl));
const { JSDOM } = require('jsdom');
const { build } = require('esbuild');

const dom = new JSDOM(
  '<!doctype html><html lang="en"><head><title>QuizFocus Import Test</title></head><body><div id="root"></div></body></html>',
  {
    url: 'http://localhost:5173',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
  }
);

for (const [key, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  FormData: dom.window.FormData,
  File: dom.window.File,
  Blob: dom.window.Blob,
  Event: dom.window.Event,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.CSS ??= { escape: (v) => v };
dom.window.HTMLCanvasElement.prototype.getContext = () => null;
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
dom.window.ResizeObserver = globalThis.ResizeObserver;

const createdUrls = [];
const downloadedAnchors = [];
dom.window.URL.createObjectURL = globalThis.URL.createObjectURL = (blob) => {
  const url = `blob:test/${createdUrls.length + 1}`;
  createdUrls.push({ url, blob });
  return url;
};
dom.window.URL.revokeObjectURL = globalThis.URL.revokeObjectURL = () => {};
dom.window.HTMLAnchorElement.prototype.click = function () {
  downloadedAnchors.push({ href: this.href, download: this.download });
};

const React = require('react');
const { MemoryRouter, Route, Routes, useLocation } = require('react-router-dom');
const { render, fireEvent, within, waitFor, cleanup } = require('@testing-library/react');

dom.window.eval(await readFile(require.resolve('axe-core/axe.min.js'), 'utf8'));

const bundleResult = await build({
  absWorkingDir: fileURLToPath(appUrl),
  stdin: {
    contents: `
      export { default as Upload } from './src/pages/Upload/Upload.jsx';
      export { default as Mapping } from './src/pages/Mapping/Mapping.jsx';
      export { WorkspaceSidebarProvider, WorkspaceSidebar } from './src/components/layout/WorkspaceSidebar.tsx';
    `,
    resolveDir: fileURLToPath(appUrl),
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
      name: 'import-ui-test-stubs',
      setup(builder) {
        builder.onResolve({ filter: /(^|\/)api\/axios$/ }, () => ({
          path: 'axios',
          namespace: 'import-ui-axios',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'import-ui-axios' }, () => ({
          contents: `
            const stub = () => globalThis.__importUiHttp;
            const api = {
              get: (...a) => stub().get(...a),
              post: (...a) => stub().post(...a),
              put: (...a) => stub().put(...a),
              patch: (...a) => stub().patch(...a),
              delete: (...a) => stub().delete(...a),
              request: (...a) => stub().request(...a),
              interceptors: { request: { use: () => 0 }, response: { use: () => 0 } },
            };
            export default api;
          `,
        }));
      },
    },
  ],
});

const mod = { exports: {} };
new Function('require', 'module', bundleResult.outputFiles[0].text)(require, mod);
const { Upload, Mapping, WorkspaceSidebarProvider, WorkspaceSidebar } = mod.exports;

afterEach(() => {
  cleanup();
  createdUrls.length = 0;
  downloadedAnchors.length = 0;
  delete globalThis.__importUiHttp;
});

after(() => {
  dom.window.close();
});

function LocationTracker() {
  const location = useLocation();
  return React.createElement('output', { 'data-testid': 'location-display' }, location.pathname + location.search);
}

function SidebarHost() {
  const location = useLocation();
  return React.createElement(WorkspaceSidebar, { pathname: location.pathname });
}

function createImportHttpStub(handler) {
  const requests = [];
  const invoke = async (method, url, dataOrConfig, maybeConfig) => {
    const isBodyMethod = method === 'POST' || method === 'PUT' || method === 'PATCH';
    const data = isBodyMethod ? dataOrConfig : undefined;
    const config = isBodyMethod ? maybeConfig : dataOrConfig;
    requests.push({ method, url, data, config });
    return handler(method, url, data, config);
  };
  const stub = {
    requests,
    get: (url, cfg) => invoke('GET', url, cfg),
    post: (url, data, cfg) => invoke('POST', url, data, cfg),
    put: (url, data, cfg) => invoke('PUT', url, data, cfg),
    patch: (url, data, cfg) => invoke('PATCH', url, data, cfg),
    delete: (url, cfg) => invoke('DELETE', url, cfg),
    request: (cfg) => invoke(String(cfg.method || 'GET').toUpperCase(), cfg.url, cfg.data, cfg),
  };
  globalThis.__importUiHttp = stub;
  return stub;
}

function ImportShell() {
  const location = useLocation();
  return React.createElement(
    WorkspaceSidebarProvider,
    { enabled: true, scope: `test:${location.pathname}` },
    React.createElement(
      'div',
      { className: 'import-dual-shell' },
      React.createElement(SidebarHost, null),
      React.createElement(
        'main',
        null,
        React.createElement(LocationTracker, null),
        React.createElement(
          Routes,
          null,
          React.createElement(Route, { path: '/create/upload', element: React.createElement(Upload) }),
          React.createElement(Route, { path: '/mapping/:uploadId', element: React.createElement(Mapping) }),
          React.createElement(
            Route,
            { path: '/create/quiz', element: React.createElement('div', null, 'Unified Quiz Builder Draft Loaded') }
          ),
          React.createElement(
            Route,
            { path: '/quiz/:id/edit', element: React.createElement('div', null, 'Existing Quiz Opened') }
          )
        )
      )
    )
  );
}

function mountImportApp(initialRoute, handler) {
  const http = createImportHttpStub(handler);
  const view = render(
    React.createElement(
      MemoryRouter,
      { initialEntries: [initialRoute] },
      React.createElement(ImportShell)
    )
  );
  return { ...view, http };
}

test('Phase 02.04 Upload UI: dual-sidebar samples, security rejection, Level 1 duplicate, upload cancel, and staging history', async () => {
  let jobs = [
    {
      _id: 'job-failed-1',
      uploadId: 'up-old-1',
      sourceFile: { name: 'broken.csv', originalName: 'broken.csv', size: 1200, type: 'csv' },
      status: 'failed',
      progress: { totalRows: 4, validCount: 2, invalidCount: 2, processedRows: 4, warningCount: 0, duplicateCount: 0, excludedCount: 0, percent: 100 },
    },
    {
      _id: 'job-active-1',
      uploadId: 'up-old-2',
      sourceFile: { name: 'running.xlsx', originalName: 'running.xlsx', size: 5400, type: 'xlsx' },
      status: 'parsing',
      progress: { totalRows: 100, validCount: 50, invalidCount: 0, processedRows: 50, warningCount: 0, duplicateCount: 0, excludedCount: 0, percent: 50 },
    },
  ];
  let uploadAttempt = 0;

  const view = mountImportApp('/create/upload', async (method, url, _data, config) => {
    if (method === 'GET' && url.startsWith('/parser/samples/')) {
      const fmt = url.split('/').pop();
      return { data: new Blob([`sample-${fmt}`], { type: 'text/plain' }) };
    }
    if (method === 'POST' && url === '/upload') {
      uploadAttempt += 1;
      if (uploadAttempt === 1) {
        const err = new Error('Macro detected');
        err.response = { status: 400, data: { failureCode: 'MACRO_DETECTED', message: 'VBA macro project rejected.' } };
        throw err;
      }
      if (uploadAttempt === 2) {
        return {
          data: {
            success: true,
            data: {
              upload: { _id: 'up-dup-1', originalName: 'physics.csv' },
              isDuplicate: true,
              existingQuiz: { _id: 'quiz-existing-7', title: 'Physics Midterm' },
            },
          },
        };
      }
      return await new Promise((_resolve, reject) => {
        if (config?.signal) {
          config.signal.addEventListener('abort', () => reject(new Error('Aborted')));
        }
      });
    }
    if (method === 'GET' && url === '/parser/imports/jobs') {
      return { data: { success: true, data: { jobs, pagination: { page: 1, limit: 25, total: jobs.length, totalPages: 1 } } } };
    }
    if (method === 'GET' && url === '/upload/my') {
      return { data: { success: true, data: { uploads: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } } } };
    }
    if (method === 'POST' && url === '/parser/imports/jobs/job-active-1/cancel') {
      jobs = jobs.map((j) => (j._id === 'job-active-1' ? { ...j, status: 'cancelled' } : j));
      return { data: { success: true, data: { job: jobs.find((j) => j._id === 'job-active-1') } } };
    }
    if (method === 'POST' && url === '/parser/imports/jobs/job-failed-1/retry') {
      jobs = jobs.map((j) => (j._id === 'job-failed-1' ? { ...j, status: 'ready_for_review' } : j));
      return { data: { success: true, data: { job: jobs.find((j) => j._id === 'job-failed-1') } } };
    }
    if (method === 'DELETE' && url === '/parser/imports/jobs/job-failed-1') {
      jobs = jobs.filter((j) => j._id !== 'job-failed-1');
      return { data: { success: true, data: { deleted: true } } };
    }
    return { data: { success: true, data: {} } };
  });

  const sidebar = await view.findByRole('complementary');
  assert.ok(within(sidebar).getByText(/Starter Sample Files/i));

  // Download starter DOCX and TSV samples cleanly
  fireEvent.click(within(sidebar).getByRole('button', { name: /Word \(\.docx\)/i }));
  fireEvent.click(within(sidebar).getByRole('button', { name: /TSV Starter/i }));
  await waitFor(() => {
    assert.equal(downloadedAnchors.length, 2);
  });
  assert.equal(downloadedAnchors[0].download, 'quizfocus-sample.docx');
  assert.equal(downloadedAnchors[1].download, 'quizfocus-sample.tsv');

  const fileInput = view.getByLabelText('Choose quiz dataset file');

  // 1) Security macro rejection
  fireEvent.change(fileInput, {
    target: { files: [new window.File(['macro'], 'evil.xlsm', { type: 'application/vnd.ms-excel' })] },
  });
  await view.findByText(/File Rejected by Security Inspection/i);
  assert.ok(view.getByText(/VBA macro project rejected\./i));

  // 2) Level 1 binary duplicate detection card
  fireEvent.change(fileInput, {
    target: { files: [new window.File(['q,a,b,ans'], 'physics.csv', { type: 'text/csv' })] },
  });
  await view.findByText(/Exact File Already Imported/i);
  assert.ok(view.getByText(/Physics Midterm/i));
  assert.ok(view.getByRole('button', { name: /Open Existing Quiz/i }));
  assert.ok(view.getByRole('button', { name: /Inspect & Map Anyway/i }));

  // 3) Upload cancellation aborts cleanly
  fireEvent.change(fileInput, {
    target: { files: [new window.File(['huge'], 'huge.csv', { type: 'text/csv' })] },
  });
  const cancelUploadBtn = await view.findByRole('button', { name: /Cancel Upload/i });
  fireEvent.click(cancelUploadBtn);
  await view.findByRole('button', { name: /Select File/i });

  // 4) Switch to Import History in secondary sidebar -> Retry, Cancel, Delete Staging
  fireEvent.click(within(sidebar).getByRole('button', { name: /Import History/i }));
  await view.findByText('broken.csv');
  assert.ok(view.getByText('running.xlsx'));

  fireEvent.click(view.getByRole('button', { name: /^Cancel$/ }));
  await waitFor(() => {
    assert.equal(view.http.requests.some((r) => r.url === '/parser/imports/jobs/job-active-1/cancel'), true);
  });

  fireEvent.click(view.getAllByRole('button', { name: /^Retry$/ })[0]);
  await waitFor(() => {
    assert.equal(view.http.requests.some((r) => r.url === '/parser/imports/jobs/job-failed-1/retry'), true);
  });

  fireEvent.click(view.getByRole('button', { name: 'Delete import job broken.csv' }));
  fireEvent.click(await view.findByRole('button', { name: /Confirm Delete/i }));
  await waitFor(() => {
    assert.equal(view.queryByText('broken.csv') === null, true);
  });

  // Axe accessibility check (color-contrast disabled in JSDOM like sibling UI tests)
  const axeRes = await window.axe.run(view.container, { rules: { 'color-contrast': { enabled: false } } });
  const severe = Array.from(axeRes.violations).filter((v) => v.impact === 'critical' || v.impact === 'serious');
  assert.equal(
    severe.length,
    0,
    severe.map((v) => `${v.id}: ${v.help}`).join('; ')
  );
  view.unmount();
});

test('Phase 02.04 Mapping UI: parse options, templates, inline row fix, duplicate badges, partial confirm, and idempotent commit into Quiz Builder', async () => {
  let inspectCount = 0;
  const templates = [
    {
      _id: 'tpl-1',
      name: 'Standard Quiz CSV',
      fileType: 'csv',
      parsingOptions: { sheetName: 'Physics', delimiter: ',', encoding: 'utf-8', hasHeader: true },
      columnMapping: { question: 'Prompt', options: ['Choice A', 'Choice B'], answer: 'Key', section: 'Module' },
    },
  ];
  let rowsState = [
    {
      _id: 'row-1',
      jobId: 'job-stage-1',
      uploadId: 'up-xlsx-1',
      rowNumber: 1,
      rawData: {},
      classification: 'valid',
      errors: [],
      excluded: false,
      duplicateInfo: { isDuplicate: false, matchLevel: 'none' },
      normalizedQuestion: {
        questionText: 'What is Ohm law?',
        questionType: 'multiple_choice',
        options: [
          { label: 'A', text: 'V = I * R', isCorrect: true },
          { label: 'B', text: 'P = I / V', isCorrect: false },
        ],
        correctAnswer: 'V = I * R',
        correctAnswers: ['V = I * R'],
        explanation: 'Voltage equals current times resistance.',
        topic: 'Circuits',
        difficulty: 'easy',
        marks: 2,
        negativeMarks: 0,
        sectionName: 'Electricity',
        tags: ['circuits'],
        media: null,
      },
    },
    {
      _id: 'row-2',
      jobId: 'job-stage-1',
      uploadId: 'up-xlsx-1',
      rowNumber: 2,
      rawData: {},
      classification: 'error',
      errors: [{ field: 'correctAnswer', code: 'MISSING_ANSWER', message: 'Missing valid correct answer.', severity: 'error' }],
      excluded: false,
      duplicateInfo: { isDuplicate: false, matchLevel: 'none' },
      normalizedQuestion: {
        questionText: 'SI unit of resistance?',
        questionType: 'multiple_choice',
        options: [
          { label: 'A', text: 'Ohm', isCorrect: false },
          { label: 'B', text: 'Volt', isCorrect: false },
        ],
        correctAnswer: '',
        correctAnswers: [],
        explanation: '',
        topic: 'Circuits',
        difficulty: 'easy',
        marks: 1,
        negativeMarks: 0,
        sectionName: 'Electricity',
        tags: [],
        media: null,
      },
    },
    {
      _id: 'row-3',
      jobId: 'job-stage-1',
      uploadId: 'up-xlsx-1',
      rowNumber: 3,
      rawData: {},
      classification: 'error',
      errors: [{ field: 'questionText', code: 'EMPTY_PROMPT', message: 'Question prompt is empty.', severity: 'error' }],
      excluded: false,
      duplicateInfo: { isDuplicate: true, matchLevel: 'within_file', duplicateOfRow: 1 },
      normalizedQuestion: {
        questionText: '',
        questionType: 'multiple_choice',
        options: [
          { label: 'A', text: 'A1', isCorrect: true },
          { label: 'B', text: 'B1', isCorrect: false },
        ],
        correctAnswer: 'A1',
        correctAnswers: ['A1'],
        explanation: '',
        topic: 'Circuits',
        difficulty: 'easy',
        marks: 1,
        negativeMarks: 0,
        sectionName: 'Electricity',
        tags: [],
        media: null,
      },
    },
  ];

  const computeProgress = () => ({
    processedRows: rowsState.length,
    totalRows: rowsState.length,
    validCount: rowsState.filter((r) => !r.excluded && r.classification === 'valid').length,
    warningCount: rowsState.filter((r) => !r.excluded && r.classification === 'warning').length,
    invalidCount: rowsState.filter((r) => !r.excluded && r.classification === 'error').length,
    duplicateCount: rowsState.filter((r) => r.duplicateInfo?.isDuplicate).length,
    excludedCount: rowsState.filter((r) => r.excluded).length,
    percent: 100,
  });

  const makeJob = () => ({
    _id: 'job-stage-1',
    uploadId: 'up-xlsx-1',
    sourceFile: { name: 'midterm.xlsx', originalName: 'midterm.xlsx', size: 8192, type: 'xlsx' },
    status: 'ready_for_review',
    progress: computeProgress(),
    duplicateSummary: {
      exactFileDuplicate: null,
      identicalContentDuplicate: { quizId: 'quiz-prev-9', title: 'Prior Electricity Bank', source: 'quiz' },
      questionDuplicateCount: 0,
      withinFileDuplicateCount: 1,
    },
  });

  const view = mountImportApp('/mapping/up-xlsx-1', async (method, url, data, config) => {
    if (method === 'POST' && url === '/parser/imports/inspect/up-xlsx-1') {
      inspectCount += 1;
      const sheet = data?.parsingOptions?.sheetName || 'Chemistry';
      return {
        data: {
          success: true,
          data: {
            uploadId: 'up-xlsx-1',
            originalName: 'midterm.xlsx',
            fileType: 'xlsx',
            sheets: ['Chemistry', 'Physics'],
            headers: ['Prompt', 'Choice A', 'Choice B', 'Key', 'Module'],
            totalRows: 3,
            previewRows: [{ Prompt: `${sheet} Sample?`, 'Choice A': '1', 'Choice B': '2', Key: 'A', Module: sheet }],
            parsingOptions: { sheetName: sheet, sheetIndex: sheet === 'Physics' ? 1 : 0, hasHeader: true },
            autoMapping: {
              mapping: { question: 'Prompt', options: ['Choice A', 'Choice B'], answer: 'Key', section: 'Module' },
              confidence: { question: 0.96, answer: 0.95 },
              overallConfidence: 96,
              suggestions: [],
            },
            exactFileDuplicate: { quizId: 'quiz-exact-1', title: 'Archived Midterm' },
          },
        },
      };
    }
    if (method === 'GET' && url === '/parser/templates') {
      return { data: { success: true, data: { templates: [...templates] } } };
    }
    if (method === 'POST' && url === '/parser/templates') {
      const tpl = { _id: `tpl-${templates.length + 1}`, ...data };
      templates.unshift(tpl);
      return { data: { success: true, data: { template: tpl } } };
    }
    if (method === 'POST' && url === '/parser/imports/jobs') {
      return { data: { success: true, data: { job: makeJob() } } };
    }
    if (method === 'GET' && url === '/parser/imports/jobs/job-stage-1/rows') {
      const filter = config?.params?.filter || 'all';
      const filtered = rowsState.filter((r) => {
        if (filter === 'error') return !r.excluded && r.classification === 'error';
        if (filter === 'valid') return !r.excluded && r.classification === 'valid';
        if (filter === 'duplicate') return r.duplicateInfo?.isDuplicate;
        if (filter === 'excluded') return r.excluded;
        return true;
      });
      return {
        data: {
          success: true,
          data: {
            rows: filtered,
            pagination: { page: 1, limit: 25, total: filtered.length, totalPages: 1 },
            progress: computeProgress(),
          },
        },
      };
    }
    if (method === 'PATCH' && url === '/parser/imports/jobs/job-stage-1/rows/row-2') {
      rowsState = rowsState.map((r) =>
        r._id === 'row-2'
          ? {
              ...r,
              classification: 'valid',
              errors: [],
              normalizedQuestion: {
                ...r.normalizedQuestion,
                correctAnswer: 'Ohm',
                correctAnswers: ['Ohm'],
                options: [
                  { label: 'A', text: 'Ohm', isCorrect: true },
                  { label: 'B', text: 'Volt', isCorrect: false },
                ],
              },
            }
          : r
      );
      return {
        data: { success: true, data: { row: rowsState.find((r) => r._id === 'row-2'), job: makeJob() } },
      };
    }
    if (method === 'GET' && url === '/parser/imports/jobs/job-stage-1/errors.csv') {
      return { data: new Blob(['"Row","Issue"\n"3","Question prompt is empty."'], { type: 'text/csv' }) };
    }
    if (method === 'POST' && url === '/parser/imports/jobs/job-stage-1/commit') {
      return {
        data: {
          success: true,
          data: {
            draftId: 'draft-imported-88',
            quizId: 'draft-imported-88',
            insertedCount: 2,
            skippedCount: 1,
            excludedCount: 0,
            idempotentReplay: false,
            version: 1,
          },
        },
      };
    }
    return { data: { success: true, data: {} } };
  });

  // Step 1: Parse Options inside dual sidebar workspace + multi-sheet re-parse
  await view.findByText(/1\. Inspect & Configure Parsing Options/i);
  const sidebar = await view.findByRole('complementary');
  assert.ok(within(sidebar).getByText(/Level 1 File Duplicate/i));

  fireEvent.change(view.getByLabelText('Worksheet'), { target: { value: 'Physics' } });
  fireEvent.click(view.getByRole('button', { name: /Re-Parse with Options/i }));
  await view.findByText(/Physics Sample\?/i);
  assert.equal(inspectCount, 2);

  // Step 2: Column Mapping & Save Template
  fireEvent.click(view.getByRole('button', { name: /Continue to Mapping/i }));
  await view.findByText(/2\. Map Source Columns & Templates/i);

  // Verify duplicate column collision validation blocks staging
  fireEvent.change(view.getByLabelText('Correct Answer (Required)'), { target: { value: 'Prompt' } });
  await view.findByText(/Each mapped field must point to a distinct column\./i);
  assert.equal(view.getByRole('button', { name: /Validate & Stage Rows/i }).disabled, true);
  fireEvent.change(view.getByLabelText('Correct Answer (Required)'), { target: { value: 'Key' } });

  // Save reusable MappingTemplate
  fireEvent.click(view.getByRole('button', { name: /Save Template/i }));
  fireEvent.change(await view.findByLabelText('Template Name'), { target: { value: 'Physics Lab Sheet' } });
  fireEvent.click(view.getByRole('button', { name: /^Save$/ }));
  await waitFor(() => {
    assert.equal(view.http.requests.some((r) => r.url === '/parser/templates' && r.method === 'POST'), true);
  });

  // Stage rows into ImportJob
  fireEvent.click(view.getByRole('button', { name: /Validate & Stage Rows/i }));
  await view.findByText(/3\. Review Validated & Duplicate Rows/i);
  assert.ok(within(sidebar).getByText(/Level 2 Content Duplicate/i));
  assert.ok(view.getByText(/Duplicate of Row #1/i));

  // Inline Edit & Fix Row #2 (missing answer -> valid)
  const editButtons = view.getAllByRole('button', { name: /Edit Row/i });
  fireEvent.click(editButtons[1]);
  fireEvent.change(await view.findByLabelText('Edit row 2 correct answer'), { target: { value: 'A' } });
  fireEvent.click(view.getByRole('button', { name: /Save & Re-validate Row/i }));
  await view.findByText(/Continue to Commit \(2\)/i);

  // Export formula-safe errors CSV
  fireEvent.click(view.getByRole('button', { name: /Export Issues CSV/i }));
  await waitFor(() => {
    assert.equal(downloadedAnchors.some((d) => d.download.endsWith('-issues.csv')), true);
  });

  // Step 4: Commit gated behind Partial Import Confirmation when 1 unresolved error (row-3) remains
  fireEvent.click(view.getByRole('button', { name: /Continue to Commit \(2\)/i }));
  await view.findByText(/4\. Commit Into Private Quiz Draft/i);
  const commitBtn = view.getByRole('button', { name: /Create Private Draft & Open in Quiz Builder/i });
  assert.equal(commitBtn.disabled, true);

  fireEvent.click(view.getByRole('checkbox', { name: /Partial Import Confirmation/i }));
  assert.equal(commitBtn.disabled, false);

  fireEvent.change(view.getByLabelText('Draft Quiz Title'), { target: { value: 'Physics Final Prep' } });
  fireEvent.click(commitBtn);

  // Verify idempotencyKey sent and navigated to /create/quiz?draftId=draft-imported-88
  await view.findByText('Unified Quiz Builder Draft Loaded');
  assert.equal(view.getByTestId('location-display').textContent, '/create/quiz?draftId=draft-imported-88');
  const commitReq = view.http.requests.find((r) => r.url === '/parser/imports/jobs/job-stage-1/commit');
  assert.ok(commitReq?.data?.idempotencyKey);
  assert.equal(commitReq?.data?.allowPartialImport, true);
  assert.equal(commitReq?.data?.title, 'Physics Final Prep');

  // Axe accessibility audit on Mapping workspace (color-contrast disabled in JSDOM like sibling UI tests)
  const axeRes = await window.axe.run(view.container, { rules: { 'color-contrast': { enabled: false } } });
  const severe = Array.from(axeRes.violations).filter((v) => v.impact === 'critical' || v.impact === 'serious');
  assert.equal(
    severe.length,
    0,
    severe.map((v) => `${v.id}: ${v.help}`).join('; ')
  );
  view.unmount();
});
