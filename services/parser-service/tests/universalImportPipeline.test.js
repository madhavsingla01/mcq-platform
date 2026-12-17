import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import XLSX from 'xlsx';
import mongoose from 'mongoose';

import { validateAndInspectFile } from '../src/services/security/fileInspection.service.js';
import { parseCsv } from '../src/services/parser/csvParser.js';
import { parseExcel } from '../src/services/parser/excelParser.js';
import { parseTextDocument } from '../src/services/parser/textParser.js';
import { parseDocxDocument } from '../src/services/parser/docxParser.js';
import { validateColumnMapping } from '../src/services/parser/validateColumnMapping.js';
import {
  suggestImportColumnMapping,
  normalizeAndValidateImportRow,
  computeContentFingerprint,
  generateImportErrorCsv,
  processImportJob,
  recoverStalledImportJobs,
  commitImportJobToQuizService,
  applyThreeLevelDuplicateDetection,
} from '../src/services/parser/importPipeline.service.js';

function createStoredZip(entries) {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf) => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');
    const crc = crc32(dataBuf);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localChunks.push(local, dataBuf);
    centralChunks.push(central);
    offset += local.length + dataBuf.length;
  }
  const cd = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localChunks, cd, eocd]);
}

describe('Phase 02.04 — Universal File Import Engine', () => {
  let tmpDir;
  let originalFetch;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qf-universal-import-'));
    originalFetch = global.fetch;
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  it('keeps existing content fingerprints independent of row order', () => {
    const fingerprints = Object.freeze(['zeta', null, 'alpha', 'alpha']);
    expect(computeContentFingerprint(fingerprints)).toBe('5a5dbd0859fb54abb25d2174d9741fe822431ea56ee0e49dcc7095d1014e9271');
    expect(computeContentFingerprint(['alpha', 'alpha', 'zeta'])).toBe(computeContentFingerprint(fingerprints));
    expect(computeContentFingerprint([null, ''])).toBeNull();
  });

  it('parses CSV/TSV with custom delimiter, UTF-16LE encoding, and headerless rows', async () => {
    const tsvPath = path.join(tmpDir, 'quiz.tsv');
    const tsvContent = 'What is 1+1?\t1\t2\t3\t2\nWhat is 2+2?\t2\t4\t6\tB';
    const bom = Buffer.from([0xff, 0xfe]);
    const payload = Buffer.concat([bom, Buffer.from(tsvContent, 'utf16le')]);
    await fs.writeFile(tsvPath, payload);

    const inspection = await validateAndInspectFile(payload, 'quiz.tsv', 'text/tab-separated-values');
    expect(inspection.ok).toBe(true);
    expect(inspection.detectedType).toBe('tsv');

    const parsed = parseCsv(tsvPath, {
      delimiter: '\t',
      encoding: 'utf-16le',
      hasHeader: false,
    });
    expect(parsed.headers).toEqual(['Column 1', 'Column 2', 'Column 3', 'Column 4', 'Column 5']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]['Column 1']).toBe('What is 1+1?');
    expect(parsed.rows[1]['Column 5']).toBe('B');
  });

  it('selects specific worksheet by name or index in multi-sheet Excel workbooks', async () => {
    const xlsxPath = path.join(tmpDir, 'multi.xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Question', 'A', 'B', 'Answer'], ['Q1?', '1', '2', 'A']]), 'SheetA');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Question', 'A', 'B', 'Answer'], ['Physics?', 'Force', 'Mass', 'B']]), 'Physics');
    await fs.writeFile(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

    const parsed = parseExcel(xlsxPath, { sheetName: 'Physics' });
    expect(parsed.sheetNames).toEqual(['SheetA', 'Physics']);
    expect(parsed.metadata.selectedSheet).toBe('Physics');
    expect(parsed.rows[0].Question).toBe('Physics?');
  });

  it('parses structured TXT Q&A blocks with checkboxes, true_false, marks, topic, and explanation', async () => {
    const txtPath = path.join(tmpDir, 'questions.txt');
    await fs.writeFile(
      txtPath,
      [
        '1. Select all primes:',
        'A) 2',
        'B) 4',
        'C) 5',
        'Answer: A;C',
        'Type: checkboxes',
        'Topic: Math',
        'Difficulty: easy',
        'Marks: 3',
        '',
        '2. The sun orbits Earth.',
        '*B) False',
        'A) True',
        'Type: true_false',
        'Explanation: Earth orbits the Sun.',
      ].join('\n'),
      'utf8'
    );

    const inspection = await validateAndInspectFile(await fs.readFile(txtPath), 'questions.txt', 'text/plain');
    expect(inspection.ok).toBe(true);
    expect(inspection.detectedType).toBe('txt');

    const parsed = parseTextDocument(txtPath);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].Question).toContain('Select all primes');
    expect(parsed.rows[0]['Correct Answer']).toBe('A;C');
    expect(parsed.rows[1].Explanation).toContain('Earth orbits the Sun');
  });

  it('parses safe DOCX XML safely and blocks XXE DOCTYPE/ENTITY payloads and .docm macros', async () => {
    const safeDocxXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:tbl>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Question</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Option A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Option B</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Answer</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Capital of France?</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Paris</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Lyon</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl></w:body></w:document>';

    const safeDocxPath = path.join(tmpDir, 'quiz.docx');
    const safeBuf = createStoredZip([{ name: 'word/document.xml', content: safeDocxXml }]);
    await fs.writeFile(safeDocxPath, safeBuf);

    const inspectOk = await validateAndInspectFile(safeBuf, 'quiz.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(inspectOk.ok).toBe(true);
    expect(inspectOk.detectedType).toBe('docx');

    const docxParsed = parseDocxDocument(safeDocxPath);
    expect(docxParsed.rows).toHaveLength(1);
    expect(docxParsed.rows[0].Question).toBe('Capital of France?');

    // Reject .docm macro extension
    const macroCheck = await validateAndInspectFile(safeBuf, 'malicious.docm');
    expect(macroCheck.ok).toBe(false);
    expect(macroCheck.failureCode).toBe('MACRO_STREAM_DETECTED');

    // Reject XXE DOCTYPE inside word/document.xml
    const xxeXml = '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document/>';
    const xxeDocxPath = path.join(tmpDir, 'xxe.docx');
    await fs.writeFile(xxeDocxPath, createStoredZip([{ name: 'word/document.xml', content: xxeXml }]));
    expect(() => parseDocxDocument(xxeDocxPath)).toThrow(/DOCTYPE|ENTITY/i);
  });

  it('auto-maps optional columns, validates rows without inventing answers, and neutralizes formula injection in error CSV', () => {
    const headers = ['Prompt', 'Opt 1', 'Opt 2', 'Answer', 'Topic', 'Marks', 'Question Type', 'Section'];
    const sampleRows = [
      { Prompt: '=cmd|"/C calc"!A0', 'Opt 1': 'Alpha', 'Opt 2': 'Beta', Answer: '', Topic: 'Sec', Marks: '2', 'Question Type': 'mcq', Section: 'Part 1' },
      { Prompt: 'Select letters', 'Opt 1': 'X', 'Opt 2': 'Y', Answer: 'A;B', Topic: 'Logic', Marks: '3', 'Question Type': 'checkboxes', Section: 'Part 1' },
    ];

    const auto = suggestImportColumnMapping(headers, sampleRows);
    expect(auto.mapping.question).toBe('Prompt');
    expect(auto.mapping.topic).toBe('Topic');
    expect(auto.mapping.marks).toBe('Marks');
    expect(auto.mapping.section).toBe('Section');
    expect(validateColumnMapping(headers, auto.mapping)).toBeNull();

    const row1 = normalizeAndValidateImportRow(sampleRows[0], 1, auto.mapping);
    expect(row1.classification).toBe('error');
    expect(row1.normalizedQuestion.correctAnswer).toBe(''); // Never invented!
    expect(row1.errors.some((e) => e.code === 'MISSING_ANSWER')).toBe(true);

    const row2 = normalizeAndValidateImportRow(sampleRows[1], 2, auto.mapping);
    expect(row2.classification).toBe('valid');
    expect(row2.normalizedQuestion.questionType).toBe('checkboxes');
    expect(row2.normalizedQuestion.correctAnswers).toEqual(['X', 'Y']);

    // Formula neutralization in error CSV export
    const csvOut = generateImportErrorCsv([row1]);
    expect(csvOut).not.toMatch(/^=cmd/m);
    expect(csvOut).toContain("'=cmd");
  });

  it('enforces strict owner-scoped 3-level duplicate detection (zero cross-user leakage)', async () => {
    const Quiz = (await import('../src/models/Quiz.model.js')).default;
    const ownerA = new mongoose.Types.ObjectId();
    const quizFindOneSpy = jest.spyOn(Quiz, 'findOne').mockImplementation(() => ({
      sort: jest.fn().mockReturnThis(),
      select: jest.fn().mockResolvedValue(null),
    }));
    jest.spyOn(Quiz, 'find').mockReturnValue({
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue([]),
    });

    const rowA = normalizeAndValidateImportRow(
      { Q: 'Unique Q?', A: '1', B: '2', Ans: 'A' },
      1,
      { question: 'Q', options: ['A', 'B'], answer: 'Ans' }
    );
    const rowB = normalizeAndValidateImportRow(
      { Q: 'Unique Q?', A: '1', B: '2', Ans: 'A' },
      2,
      { question: 'Q', options: ['A', 'B'], answer: 'Ans' }
    );

    const dupResult = await applyThreeLevelDuplicateDetection({
      job: { _id: new mongoose.Types.ObjectId() },
      upload: { fileHash: 'hash-123' },
      stagedRows: [rowA, rowB],
      userId: ownerA,
    });

    // Level 1 & Level 2 always filter by uploader: ownerA
    expect(quizFindOneSpy).toHaveBeenCalledWith(expect.objectContaining({ uploader: ownerA }));
    expect(dupResult.duplicateSummary.withinFileDuplicateCount).toBe(1);
    expect(rowB.duplicateInfo.matchLevel).toBe('within_file');
    expect(rowB.duplicateInfo.duplicateOfRow).toBe(1);

    // Anonymous guest call does NOT query Quizzes table
    quizFindOneSpy.mockClear();
    await applyThreeLevelDuplicateDetection({
      job: { _id: new mongoose.Types.ObjectId() },
      upload: { fileHash: 'hash-123' },
      stagedRows: [rowA],
      userId: null,
    });
    expect(quizFindOneSpy).not.toHaveBeenCalled();
  });

  it('commits staged rows idempotently into a private draft via quiz-service without creating duplicates on replay', async () => {
    const mockJob = {
      _id: new mongoose.Types.ObjectId(),
      uploadId: new mongoose.Types.ObjectId(),
      status: 'ready_for_review',
      contentFingerprint: 'fp_content_abc',
      duplicateSummary: { questionDuplicateCount: 0 },
      sourceFile: { originalName: 'deck.csv', type: 'csv', size: 100, hash: 'h1' },
      commitResult: null,
      save: jest.fn(async function () { return this; }),
    };
    const mockUpload = {
      _id: mockJob.uploadId,
      originalName: 'deck.csv',
      fileType: 'csv',
      fileSize: 100,
      fileHash: 'h1',
      generatedQuizIds: [],
      save: jest.fn(async function () { return this; }),
    };

    const rowValid = normalizeAndValidateImportRow(
      { Q: 'What is Rust?', A: 'Systems language', B: 'Markup', Ans: 'A', Sec: 'Langs' },
      1,
      { question: 'Q', options: ['A', 'B'], answer: 'Ans', section: 'Sec' }
    );
    const rowExcluded = { ...rowValid, rowNumber: 2, excluded: true };
    const rowInvalid = normalizeAndValidateImportRow(
      { Q: 'Broken?', A: 'One', B: 'Two', Ans: '' },
      3,
      { question: 'Q', options: ['A', 'B'], answer: 'Ans' }
    );

    const stagedRows = [
      { ...rowValid, excluded: false },
      rowExcluded,
      { ...rowInvalid, excluded: false },
    ];

    // Without allowPartialImport, committing when invalid unexcluded rows remain rejects safely
    await expect(
      commitImportJobToQuizService({
        job: mockJob,
        upload: mockUpload,
        stagedRows,
        body: { title: 'My Draft', allowPartialImport: false },
      })
    ).rejects.toThrow(/validation errors/i);

    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({
        success: true,
        data: {
          draftId: 'quiz_private_draft_1',
          quizId: 'quiz_private_draft_1',
          insertedCount: 1,
          version: 1,
          quiz: { _id: 'quiz_private_draft_1', visibility: 'private', version: 1 },
        },
      }),
    }));

    const firstCommit = await commitImportJobToQuizService({
      job: mockJob,
      upload: mockUpload,
      stagedRows,
      body: { idempotencyKey: 'commit-key-1', title: 'My Draft', allowPartialImport: true },
    });

    expect(firstCommit.draftId).toBe('quiz_private_draft_1');
    expect(firstCommit.insertedCount).toBe(1);
    expect(firstCommit.excludedCount).toBe(1);
    expect(firstCommit.skippedCount).toBe(2);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Same idempotency key replays immediately without hitting quiz-service again
    const replay = await commitImportJobToQuizService({
      job: mockJob,
      upload: mockUpload,
      stagedRows,
      body: { idempotencyKey: 'commit-key-1', title: 'My Draft', allowPartialImport: true },
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('recovers stalled jobs cleanly or marks failed when maxAttempts exhausted', async () => {
    const ImportJob = (await import('../src/models/ImportJob.model.js')).default;
    const stalledJob = {
      _id: new mongoose.Types.ObjectId(),
      attemptCount: 3,
      maxAttempts: 3,
      status: 'parsing',
      save: jest.fn(async function () { return this; }),
    };

    jest.spyOn(ImportJob, 'find').mockReturnValue({
      limit: jest.fn().mockResolvedValue([stalledJob]),
    });

    const recoveredCount = await recoverStalledImportJobs({ staleMs: 1000 });
    expect(recoveredCount).toBe(1);
    expect(stalledJob.status).toBe('failed');
    expect(stalledJob.save).toHaveBeenCalled();
  });

  it('generates downloadable sample files (csv, tsv, xlsx, json, txt, docx) that round-trip cleanly', async () => {
    const { downloadSampleFormat } = await import('../src/controllers/importWorkspace.controller.js');
    const mkRes = () => {
      const headers = {};
      return {
        headers,
        body: null,
        setHeader: jest.fn((k, v) => { headers[k.toLowerCase()] = v; }),
        send: jest.fn(function (payload) { this.body = payload; return this; }),
      };
    };

    for (const fmt of ['csv', 'tsv', 'xlsx', 'json', 'txt', 'docx']) {
      const res = mkRes();
      const next = jest.fn();
      await downloadSampleFormat({ params: { format: fmt } }, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.body).toBeTruthy();

      if (fmt === 'docx') {
        const samplePath = path.join(tmpDir, 'sample.docx');
        await fs.writeFile(samplePath, res.body);
        const inspected = await validateAndInspectFile(res.body, 'sample.docx');
        expect(inspected.ok).toBe(true);
        expect(inspected.detectedType).toBe('docx');
        const parsedDocx = parseDocxDocument(samplePath);
        expect(parsedDocx.rows.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('supports MappingTemplate CRUD with strict owner authorization and deletes staging without touching Quizzes', async () => {
    const MappingTemplate = (await import('../src/models/MappingTemplate.model.js')).default;
    const ImportJob = (await import('../src/models/ImportJob.model.js')).default;
    const ImportRow = (await import('../src/models/ImportRow.model.js')).default;
    const Quiz = (await import('../src/models/Quiz.model.js')).default;
    const {
      createTemplate,
      updateTemplate,
      deleteTemplate,
      updateImportRow,
      deleteImportJob,
    } = await import('../src/controllers/importWorkspace.controller.js');

    const ownerId = new mongoose.Types.ObjectId();
    const attackerId = new mongoose.Types.ObjectId();
    const tplId = new mongoose.Types.ObjectId();

    const tplDoc = {
      _id: tplId,
      userId: ownerId,
      name: 'Standard Quiz CSV',
      columnMapping: { question: 'Q', options: ['A', 'B'], answer: 'Ans' },
      save: jest.fn(async function () { return this; }),
    };

    jest.spyOn(MappingTemplate, 'create').mockResolvedValue(tplDoc);
    jest.spyOn(MappingTemplate, 'findById').mockResolvedValue(tplDoc);
    jest.spyOn(MappingTemplate, 'findByIdAndDelete').mockResolvedValue(tplDoc);

    const createRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await createTemplate(
      { user: { _id: ownerId }, body: { name: 'Standard Quiz CSV', columnMapping: tplDoc.columnMapping } },
      createRes,
      jest.fn()
    );
    expect(createRes.status).toHaveBeenCalledWith(201);

    // Attacker blocked with 403
    const attackNext = jest.fn();
    await updateTemplate(
      { user: { _id: attackerId }, params: { templateId: String(tplId) }, body: { name: 'Hacked' } },
      { json: jest.fn() },
      attackNext
    );
    expect(attackNext.mock.calls[0][0].statusCode).toBe(403);

    // Owner updates and deletes
    const okRes = { json: jest.fn() };
    await updateTemplate(
      { user: { _id: ownerId }, params: { templateId: String(tplId) }, body: { name: 'Updated CSV' } },
      okRes,
      jest.fn()
    );
    expect(tplDoc.name).toBe('Updated CSV');

    await deleteTemplate(
      { user: { _id: ownerId }, params: { templateId: String(tplId) } },
      { json: jest.fn() },
      jest.fn()
    );
    expect(MappingTemplate.findByIdAndDelete).toHaveBeenCalledWith(tplId);

    // Inline row fix converts error -> valid
    const jobId = new mongoose.Types.ObjectId();
    const rowId = new mongoose.Types.ObjectId();
    const jobDoc = {
      _id: jobId,
      userId: ownerId,
      uploadId: new mongoose.Types.ObjectId(),
      save: jest.fn(async function () { return this; }),
    };
    const rowDoc = {
      _id: rowId,
      jobId,
      rowNumber: 1,
      excluded: false,
      normalizedQuestion: {
        questionText: '2 + 2 = ?',
        questionType: 'multiple_choice',
        options: [{ label: 'A', text: '4', isCorrect: false }, { label: 'B', text: '5', isCorrect: false }],
        correctAnswer: '',
        correctAnswers: [],
      },
      errors: [{ field: 'correctAnswer', code: 'MISSING_ANSWER', message: 'Missing', severity: 'error' }],
      classification: 'error',
      questionFingerprint: null,
      duplicateInfo: { isDuplicate: false, matchLevel: 'none' },
      save: jest.fn(async function () { return this; }),
    };

    const Upload = (await import('../src/models/Upload.model.js')).default;
    jest.spyOn(ImportJob, 'findById').mockResolvedValue(jobDoc);
    jest.spyOn(ImportRow, 'findOne').mockResolvedValue(rowDoc);
    jest.spyOn(ImportRow, 'find').mockReturnValue({ sort: jest.fn().mockResolvedValue([rowDoc]) });
    jest.spyOn(ImportRow, 'updateOne').mockResolvedValue({ acknowledged: true });
    jest.spyOn(ImportRow, 'findById').mockReturnValue({ lean: jest.fn().mockResolvedValue(rowDoc) });
    jest.spyOn(ImportRow, 'deleteMany').mockResolvedValue({ deletedCount: 1 });
    jest.spyOn(ImportJob, 'findByIdAndDelete').mockResolvedValue(jobDoc);
    jest.spyOn(Upload, 'findById').mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    const quizDeleteSpy = jest.spyOn(Quiz, 'findByIdAndDelete').mockResolvedValue(null);

    await updateImportRow(
      { user: { _id: ownerId }, params: { jobId: String(jobId), rowId: String(rowId) }, body: { correctAnswer: 'A' } },
      { json: jest.fn() },
      jest.fn()
    );
    expect(rowDoc.classification).toBe('valid');
    expect(rowDoc.normalizedQuestion.correctAnswer).toBe('4');

    // Deleting an import job leaves independent Quizzes completely untouched
    await deleteImportJob(
      { user: { _id: ownerId }, params: { jobId: String(jobId) } },
      { json: jest.fn() },
      jest.fn()
    );
    expect(ImportRow.deleteMany).toHaveBeenCalledWith({ jobId: jobDoc._id });
    expect(quizDeleteSpy).not.toHaveBeenCalled();
  });
});
