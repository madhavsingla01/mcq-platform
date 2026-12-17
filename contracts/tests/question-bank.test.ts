import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BankQuestionCreateRequest, BankQuestionUpdateRequest, BankQuestionListQuery, BankQuestionCopyRequest, BankQuestionDraftFields, BankQuestionDeleteRequest } from '../v1/question-bank.js';

test('bank inputs preserve incomplete questions and JSON answers but reject malformed or privileged fields', () => {
  assert.equal(BankQuestionCreateRequest.safeParse({ questionText: 'Draft question' }).success, true);
  assert.equal(BankQuestionCreateRequest.safeParse({ questionText: 'Grid', correctAnswer: { row: ['A', 'B'] } }).success, true);
  assert.equal(BankQuestionUpdateRequest.safeParse({ explanation: '', accessibilityMedia: [], version: 2 }).success, true);
  assert.equal(BankQuestionUpdateRequest.safeParse({ questionType: 'short_answer' }).data?.options, undefined);
  let deep: unknown = 'value'; for (let index = 0; index < 15; index++) deep = { child: deep };
  for (const input of [{}, { questionText: '' }, { questionText: 'Question', userId: 'foreign-owner' },
    { questionText: 'Question', options: [null] }, { questionText: 'Question', options: [{ isCorrect: 'false' }] },
    { questionText: 'Question', options: 'invalid' }, { questionText: 'Question', correctAnswer: deep },
    { questionText: 'Question', correctAnswer: 'x'.repeat(65537) }, { questionText: 'Question', tags: [{}] }])
    assert.equal(BankQuestionCreateRequest.safeParse(input).success, false);
  for (const input of [{}, { version: 2 }, { questionText: null }, { version: -1, explanation: '' }])
    assert.equal(BankQuestionUpdateRequest.safeParse(input).success, false);
});

test('local draft recovery permits unfinished text while API saves and revision-bound deletes remain strict', () => {
  const unfinished = { questionText: '', options: [{ label: '', text: '  in progress  ' }] };
  assert.equal(BankQuestionDraftFields.parse(unfinished).options[0]?.text, '  in progress  ');
  assert.equal(BankQuestionCreateRequest.safeParse(unfinished).success, false);
  assert.deepEqual(BankQuestionDeleteRequest.parse({}), {});
  assert.deepEqual(BankQuestionDeleteRequest.parse({ version: 3 }), { version: 3 });
  for (const invalid of [{ version: 0 }, { version: '3' }, { version: 1.5 }, { userId: 'owner' }])
    assert.equal(BankQuestionDeleteRequest.safeParse(invalid).success, false);
});

test('bank list and copy inputs bound search, filters, pagination and target identity', () => {
  assert.deepEqual(BankQuestionListQuery.parse({}), { page: 1, limit: 20 });
  for (const input of [{ page: 'bad' }, { page: '-1' }, { limit: '101' }, { search: ['term'] }, { search: 'x'.repeat(201) }, { difficulty: 'unknown' }])
    assert.equal(BankQuestionListQuery.safeParse(input).success, false);
  assert.equal(BankQuestionCopyRequest.safeParse({ targetQuizId: '111111111111111111111111' }).success, true);
  assert.equal(BankQuestionCopyRequest.safeParse({ targetQuizId: { $ne: null } }).success, false);
});
