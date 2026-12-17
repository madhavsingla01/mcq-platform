import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const app = new URL('../apps/desktop-web/', import.meta.url);
const require = createRequire(new URL('package.json', app));
const { JSDOM } = require('jsdom');
const { build } = require('esbuild');
const dom = new JSDOM('<!doctype html><html lang="en"><title>Marketplace viewer</title><body></body></html>', {
  url: 'http://localhost:5173', pretendToBeVisual: true, runScripts: 'outside-only',
});
for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
  navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLCanvasElement.prototype.getContext = () => null;
const React = require('react');
const { render, screen, fireEvent, cleanup } = require('@testing-library/react');
const built = await build({ absWorkingDir: fileURLToPath(app),
  entryPoints: ['src/components/marketplace/MarketplaceDocumentViewer.jsx'], write: false, bundle: true,
  jsx: 'automatic', platform: 'node', format: 'cjs', external: ['react', 'react/jsx-runtime'],
  loader: { '.css': 'empty' } });
const module = { exports: {} };
new Function('require', 'module', built.outputFiles[0].text)(require, module);
const Viewer = module.exports.default;
dom.window.eval(await readFile(require.resolve('axe-core/axe.min.js'), 'utf8'));
afterEach(cleanup);
after(() => dom.window.close());

test('PDF preview navigation and zoom remain keyboard-operable and accessible', async () => {
  render(React.createElement('main', null, React.createElement('h1', null, 'Sample listing'),
    React.createElement(Viewer, { item: { preview: { pdf: { pages: [
      { pageNumber: 1, textSnippet: 'Preview one', watermark: 'Licensed to Buyer' },
      { pageNumber: 2, textSnippet: 'Preview two', watermark: 'Licensed to Buyer' },
    ] } } } })));
  assert.equal(screen.getByRole('button', { name: 'Previous page' }).disabled, true);
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  assert.match(screen.getByText('Page 2 of 2 preview pages').textContent, /Page 2/);
  assert.equal(screen.getByRole('button', { name: 'Next page' }).disabled, true);
  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
  assert.equal(screen.getByLabelText('Zoom level').textContent, '125%');
  assert.equal(screen.getByText('Preview two').closest('article').style.fontSize, '125%');
  const audit = await dom.window.axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  assert.deepEqual(Array.from(audit.violations, issue => issue.id), []);
});

test('spreadsheet samples use column headers and do not show answer columns', () => {
  render(React.createElement(Viewer, { item: { preview: { spreadsheet: {
    sheetName: 'Practice', headers: ['Topic', 'Question'], sampleRows: [{ Topic: 'Math', Question: 'What is two plus two?' }],
  } }, metadata: { rowCount: 1, columnCount: 2 } } }));
  assert.equal(screen.getByRole('table', { name: 'Sample rows from Practice' }).querySelectorAll('th[scope="col"]').length, 2);
  assert.ok(screen.getByText('What is two plus two?'));
  assert.equal(screen.queryByText('Correct Answer'), null);
});
