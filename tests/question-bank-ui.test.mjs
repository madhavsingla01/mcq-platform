import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createRequire } from 'node:module';
import { React, render, fireEvent, cleanup, waitFor, act, MemoryRouter, loadComponent, closeTestDOM } from './theme-test-helper.mjs';
const require = createRequire(new URL('../apps/desktop-web/package.json', import.meta.url));
const { useLocation, useNavigate } = require('react-router-dom');
const { Workspace, Form, Page, QuestionBankClient, BankClientError, blankBankQuestion, recoveredBankDraft, bankFields, bankTypes } = await loadComponent('../../tests/fixtures/question-bank-entry.tsx');
const h = React.createElement, owner = '111111111111111111111111', other = '222222222222222222222222', id = '333333333333333333333333', quiz = '444444444444444444444444';
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: window.sessionStorage });
Object.defineProperty(globalThis, 'FormData', { configurable: true, value: window.FormData });
const record = (overrides = {}) => ({ ...blankBankQuestion(), _id: id, userId: owner, version: 3, questionText: 'Reusable prompt', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...overrides });
const envelope = data => ({ success: true, data });
const listing = (items = [], page = 1, totalPages = 1) => envelope({ items, total: items.length, page, limit: 20, totalPages });
const signal = () => new AbortController().signal;
const button = (view, name) => view.getByRole('button', { name, exact: true });
function Location() { const location = useLocation(), navigate = useNavigate(); return h(React.Fragment, null,
  h('output', { 'data-testid': 'location' }, location.pathname + location.search),
  h('button', { onClick: () => navigate('/question-bank?edit=new&category=Science') }, 'Concurrent navigation')); }
function workspace(send, path = '/question-bank', props = {}) {
  const client = new QuestionBankClient(owner, send);
  const content = search => h(MemoryRouter, { initialEntries: [path] }, h(Location), h(Workspace, { client, isCurrent: () => true, search, ...props }));
  const view = render(content(''));
  return { ...view, client, search: text => view.rerender(content(text)) };
}
afterEach(() => { cleanup(); sessionStorage.clear(); delete globalThis.__testAxios; delete globalThis.__testAuth; });
after(closeTestDOM);

test('typed bank client rejects malformed, foreign-owner and wrong-resource responses', async () => {
  for (const response of [{}, envelope(record({ userId: other })), envelope(record({ _id: other }))]) {
    const client = new QuestionBankClient(owner, async () => response);
    await assert.rejects(client.get(id, signal()), error => error instanceof BankClientError && error.status === 502);
  }
  const client = new QuestionBankClient(owner, async () => listing([record()], 2));
  await assert.rejects(client.list({ page: 1 }, signal()), /wrong page/);
  await assert.rejects(new QuestionBankClient(owner, async () => listing([record({ userId: other })])).list({}, signal()), /account/);
});

test('typed client sends revisions, explicit answer clearing and cancellation; validates import/copy destinations', async () => {
  const requests = [], item = record({ correctAnswer: 'A' }), fields = bankFields(item); delete fields.correctAnswer;
  const abort = signal();
  const client = new QuestionBankClient(owner, async request => { requests.push(request); return request.method === 'DELETE' ? { success: true } : envelope(record({ correctAnswer: null, version: 4 })); });
  await client.update(item, fields, abort); await client.remove(item, abort);
  assert.equal(requests[0].data.version, 3); assert.equal(requests[0].data.correctAnswer, null); assert.equal(requests[0].signal, abort);
  assert.deepEqual(requests[1].data, { version: 3 });
  assert.deepEqual(await new QuestionBankClient(owner, async () => ({ success: true, addedCount: 0, duplicateCount: 0 })).importQuiz(quiz, signal()), { addedCount: 0, duplicateCount: 0, totalExamined: 0 });
  await assert.rejects(new QuestionBankClient(owner, async () => envelope({ _id: id, quizId: other })).copy(item, quiz, signal()), /selected quiz/);
  await assert.rejects(new QuestionBankClient(owner, async () => envelope({ quizzes: [{ _id: quiz, title: 'Foreign', uploader: other }], pagination: { page: 1, pages: 1 } })).quizzes(1, signal()), /account/);
});

test('local recovery preserves blank prompt, unfinished labels and whitespace, and rejects foreign records', () => {
  const fields = blankBankQuestion(); fields.options[0].label = ''; fields.explanation = '  unfinished  ';
  sessionStorage.setItem(`quizfocus:bank-draft:${owner}`, JSON.stringify({ fields }));
  assert.deepEqual(recoveredBankDraft(owner)?.fields, fields);
  sessionStorage.setItem(`quizfocus:bank-draft:${owner}`, JSON.stringify({ fields, item: record({ userId: other }) }));
  assert.equal(recoveredBankDraft(owner), null);
});

test('non-objective bank types keep structured answers when removing a choice', () => {
  for (const [questionType] of bankTypes.filter(([type]) => !['multiple_choice', 'checkboxes', 'dropdown'].includes(type))) {
    let changed;
    const fields = { ...blankBankQuestion(), questionType, correctAnswer: { row: ['A', 'B'] } };
    const view = render(h(Form, { value: fields, busy: false, onChange: value => { changed = value; }, onSubmit() {}, service: {} }));
    fireEvent.click(button(view, 'Remove choice 1'));
    assert.deepEqual(changed.correctAnswer, fields.correctAnswer, questionType);
    cleanup();
  }
});

test('renaming a selected objective choice keeps its expected answer aligned', () => {
  let changed; const fields = { ...blankBankQuestion(), correctAnswer: 'A' }; fields.options[0].isCorrect = true;
  const view = render(h(Form, { value: fields, busy: false, onChange: value => { changed = value; }, onSubmit() {}, service: {} }));
  fireEvent.change(view.getByLabelText('Choice 1 label'), { target: { value: 'First' } });
  assert.equal(changed.correctAnswer, 'First');
});

test('switching among all fourteen supported types preserves expected answers and media', () => {
  let changed;
  const fields = { ...blankBankQuestion(), correctAnswer: { row: ['A'] }, accessibilityMedia: [{ kind: 'audio', assetId: 'private-media' }] };
  const view = render(h(Form, { value: fields, busy: false, onChange: value => { changed = value; }, onSubmit() {}, service: {} }));
  for (const [type] of bankTypes) {
    fireEvent.change(view.getByLabelText('Question type'), { target: { value: type } });
    if (type === fields.questionType) continue;
    assert.equal(changed.questionType, type); assert.deepEqual(changed.correctAnswer, fields.correctAnswer);
    assert.deepEqual(changed.accessibilityMedia, fields.accessibilityMedia);
  }
});

test('opening media uses the supplied service', async () => {
  let reads = 0;
  const service = { clipCapabilities: async () => { reads++; return { maxFileSize: 10485760, maxCaptionSize: 262144, maxDurationSeconds: 300, processorReady: true }; } };
  const view = render(h(Form, { value: blankBankQuestion(), busy: false, onChange() {}, onSubmit() {}, service }));
  const disclosure = document.querySelector('.bank-attachments'); disclosure.open = true;
  fireEvent(disclosure, new window.Event('toggle'));
  await view.findByRole('button', { name: 'Audio', exact: true });
  await waitFor(() => assert.equal(reads, 1));
});

test('saving from a quiz reports canonical import counts and reloads the bank', async () => {
  let imports = 0, lists = 0;
  const view = workspace(async request => {
    if (request.url.includes('/quiz/my')) return envelope({ quizzes: [{ _id: quiz, title: 'My source', uploader: owner }], pagination: { page: 1, pages: 1 } });
    if (request.url.includes('/bank/from-quiz/')) { imports++; return envelope({ addedCount: 2, duplicateCount: 1, totalExamined: 3 }); }
    lists++; return listing();
  });
  fireEvent.click(button(view, 'Save from a quiz'));
  fireEvent.change(await view.findByLabelText('Source quiz'), { target: { value: quiz } });
  fireEvent.click(button(view, 'Save quiz questions'));
  await view.findByText('2 questions saved; 1 already in your bank.'); assert.equal(imports, 1); assert.ok(lists >= 2);
});

test('deleting the final item on a later page clamps pagination to an existing page', async () => {
  let removed = false;
  const view = workspace(async request => {
    if (request.method === 'DELETE') { removed = true; return { success: true }; }
    const page = Number(new URL(request.url, 'http://local').searchParams.get('page'));
    return listing(removed ? [] : [record()], page, removed ? 1 : 2);
  }, '/question-bank?page=2');
  fireEvent.click(await view.findByRole('button', { name: 'Delete Reusable prompt' }));
  fireEvent.click(button(view, 'Delete bank question'));
  await view.findByText('Page 1 of 1'); assert.match(view.getByTestId('location').textContent, /page=1/);
});

test('failed create retains edits and backup; manual retry saves once without duplicate submit', async () => {
  let saves = 0, finish, stored = record();
  const view = workspace(async request => {
    if (request.method === 'GET') return request.url.includes('/bank/') ? envelope(stored) : listing();
    saves++; if (saves === 1) throw { status: 503, message: 'Temporarily unavailable' };
    return new Promise(resolve => { finish = () => { stored = record({ ...request.data, version: 1 }); resolve(envelope(stored)); }; });
  }, '/question-bank?edit=new');
  fireEvent.change(await view.findByLabelText(/Question text/), { target: { value: 'Keep my draft' } });
  fireEvent.submit(document.querySelector('.bank-editor'));
  await view.findByRole('alert'); assert.equal(view.getByLabelText(/Question text/).value, 'Keep my draft');
  assert.match(sessionStorage.getItem(`quizfocus:bank-draft:${owner}`), /Keep my draft/);
  fireEvent.submit(document.querySelector('.bank-editor')); fireEvent.submit(document.querySelector('.bank-editor'));
  assert.equal(saves, 2);
  await act(async () => finish());
  await view.findByText('Question saved to your private bank.');
  assert.equal(sessionStorage.getItem(`quizfocus:bank-draft:${owner}`), null);
});

test('starting another new question discards only after confirmation and resets the existing new editor', async () => {
  const view = workspace(async () => listing(), '/question-bank?edit=new');
  fireEvent.change(await view.findByLabelText(/Question text/), { target: { value: 'Replace this draft' } });
  fireEvent.click(button(view, 'New bank question'));
  await view.findByRole('dialog', { name: 'Discard unsaved bank changes?' });
  assert.equal(view.getByLabelText(/Question text/).value, 'Replace this draft');
  fireEvent.click(button(view, 'Discard changes'));
  await waitFor(() => assert.equal(view.getByLabelText(/Question text/).value, ''));
  assert.equal(sessionStorage.getItem(`quizfocus:bank-draft:${owner}`), null);
});

test('version conflict preserves the edited question and requires explicit discard before reload', async () => {
  const view = workspace(async request => {
    if (request.method === 'PUT') throw { status: 409, message: 'Question changed. Reload.' };
    return request.url.includes('/bank/') ? envelope(record()) : listing([record()]);
  }, `/question-bank?edit=${id}`);
  fireEvent.change(await view.findByLabelText(/Question text/), { target: { value: 'Unsaved revision' } });
  fireEvent.submit(document.querySelector('.bank-editor'));
  await view.findByRole('alert'); assert.equal(view.getByLabelText(/Question text/).value, 'Unsaved revision');
  fireEvent.click(button(view, 'Reload saved question'));
  await view.findByRole('dialog', { name: 'Discard unsaved bank changes?' });
  fireEvent.click(button(view, 'Keep editing')); assert.equal(view.getByLabelText(/Question text/).value, 'Unsaved revision');
});

test('confirmed deletion carries revision and preserves an unrelated recoverable draft', async () => {
  let removed = false, body;
  sessionStorage.setItem(`quizfocus:bank-draft:${owner}`, JSON.stringify({ fields: blankBankQuestion() }));
  const view = workspace(async request => {
    if (request.method === 'DELETE') { removed = true; body = request.data; return { success: true }; }
    return listing(removed ? [] : [record()]);
  });
  fireEvent.click(await view.findByRole('button', { name: 'Delete Reusable prompt' }));
  fireEvent.click(button(view, 'Delete bank question'));
  await view.findByText('Your question bank is empty'); assert.deepEqual(body, { version: 3 });
  assert.ok(recoveredBankDraft(owner));
});

test('header search cannot overwrite a newer editor/filter route', async () => {
  const view = workspace(async () => listing());
  view.search('algebra'); fireEvent.click(button(view, 'Concurrent navigation'));
  await waitFor(() => assert.match(view.getByTestId('location').textContent, /q=algebra/));
  assert.match(view.getByTestId('location').textContent, /edit=new/); assert.match(view.getByTestId('location').textContent, /category=Science/);
});

test('uncertain copy requires checking its target before manual retry', async () => {
  let copies = 0;
  const view = workspace(async request => {
    if (request.url.includes('/quiz/my')) return envelope({ quizzes: [{ _id: quiz, title: 'My draft', uploader: owner }], pagination: { page: 1, pages: 1 } });
    if (request.url.includes('/bank/use/')) { copies++; throw { status: 503, message: 'Connection interrupted' }; }
    return listing([record()]);
  });
  fireEvent.click(await view.findByRole('button', { name: 'Copy Reusable prompt' }));
  fireEvent.change(await view.findByLabelText('Target quiz'), { target: { value: quiz } });
  fireEvent.click(button(view, 'Copy saved question'));
  await view.findByRole('alert'); assert.equal(copies, 1); assert.equal(button(view, 'Copy saved question').disabled, true);
  fireEvent.click(view.getByLabelText('I checked the target quiz and still need another copy'));
  assert.equal(button(view, 'Copy saved question').disabled, false);
});

test('changing accounts unmounts old editor, aborts work and ignores its late response', async () => {
  let resolveOld, oldSignal;
  globalThis.__testAuth = { isAuthenticated: true, user: { _id: owner } };
  globalThis.__testAxios = { request: async request => {
    if (globalThis.__testAuth.user._id === owner) { oldSignal = request.signal; return new Promise(resolve => { resolveOld = resolve; }); }
    return { data: listing() };
  } };
  const view = render(h(MemoryRouter, null, h(Page)));
  globalThis.__testAuth = { isAuthenticated: true, user: { _id: other } };
  view.rerender(h(MemoryRouter, null, h(Page)));
  await view.findByText('Your question bank is empty'); assert.equal(oldSignal.aborted, true);
  await act(async () => resolveOld({ data: listing([record()]) }));
  assert.equal(view.queryByText('Reusable prompt'), null);
});
