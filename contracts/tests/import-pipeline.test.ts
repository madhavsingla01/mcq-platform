import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ImportCommitRequestContract,
  ImportCommitResultContract,
  ImportJobContract,
  ImportRowContract,
  MappingTemplateContract,
  ParsingOptionsContract,
} from '../v1/import-pipeline.js';

const OBJECT_ID = '507f1f77bcf86cd799439011';

test('import pipeline contracts validate parsing options, templates, staged rows, and idempotent commits', () => {
  const opts = ParsingOptionsContract.parse({ delimiter: '\t', encoding: 'utf-8', hasHeader: true });
  assert.equal(opts.delimiter, '\t');

  const tpl = MappingTemplateContract.parse({
    name: 'Standard Exam CSV',
    fileTypes: ['csv', 'xlsx'],
    columnMapping: {
      question: 'Prompt',
      options: ['OptA', 'OptB', 'OptC', 'OptD'],
      answer: 'Key',
      explanation: 'Rationale',
      topic: 'Unit',
    },
  });
  assert.equal(tpl.columnMapping.options.length, 4);

  const row = ImportRowContract.parse({
    jobId: 'job_123',
    rowNumber: 4,
    classification: 'duplicate_candidate',
    duplicateMatch: { scope: 'quiz', title: 'Linear Algebra', quizId: OBJECT_ID },
    normalized: {
      questionText: 'What is det(I)?',
      questionType: 'multiple_choice',
      options: [
        { label: 'A', text: '1', isCorrect: true },
        { label: 'B', text: '0', isCorrect: false },
      ],
      correctAnswer: 'A',
    },
  });
  assert.equal(row.classification, 'duplicate_candidate');

  const job = ImportJobContract.parse({
    _id: 'job_123',
    uploadId: OBJECT_ID,
    status: 'awaiting_review',
    progress: 100,
    summary: { totalRows: 10, validCount: 8, invalidCount: 1, duplicateCount: 1, excludedCount: 0 },
  });
  assert.equal(job.status, 'awaiting_review');

  const commitReq = ImportCommitRequestContract.parse({
    idempotencyKey: 'import_commit_12345678',
    confirmPartialImport: true,
    excludeRowNumbers: [2],
    title: 'Imported Quiz',
  });
  assert.equal(commitReq.visibility, 'private');

  const commitRes = ImportCommitResultContract.parse({
    success: true,
    message: 'Committed draft',
    data: {
      draftId: OBJECT_ID,
      quizId: OBJECT_ID,
      insertedCount: 8,
      skippedCount: 1,
      excludedCount: 1,
      idempotentReplay: false,
      version: 2,
    },
  });
  assert.equal(commitRes.data.version, 2);
});
