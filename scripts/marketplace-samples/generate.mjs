import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildSamples, SAMPLE_BATCH } from './content.mjs';
const require = createRequire(new URL('../../services/parser-service/package.json', import.meta.url));
const XLSX = require('xlsx');
const output = fileURLToPath(new URL(`../../.runtime/${SAMPLE_BATCH}/`, import.meta.url));
await mkdir(output, { recursive: true });
const samples = buildSamples().map(sample => ({ ...sample, files: [] }));
for (const sample of samples) {
  if (sample.format === 'pdf' || sample.format === 'bundle') sample.files.push({ name: `${sample.key}.pdf`, type: 'pdf', mime: 'application/pdf' });
  if (sample.format === 'json') {
    const name = `${sample.key}.json`;
    await writeFile(path.join(output, name), JSON.stringify({ title: sample.title, sampleBatch: SAMPLE_BATCH, questions: sample.topic.questions }, null, 2));
    sample.files.push({ name, type: 'json', mime: 'application/json' });
  }
  if (sample.format === 'spreadsheet') {
    const name = `${sample.key}.${sample.extension}`;
    // Worksheets contain study tasks, not exposed quiz answer keys.
    const rows = sample.topic.questions.map((question, index) => ({ Task: index + 1, Topic: sample.topic.title,
      Question: question.prompt, 'Your response': '', Confidence: '', 'Practice date': '' }));
    const notes = sample.topic.notes.map((note, index) => ({ Topic: sample.topic.title, Note: index + 1, Explanation: note }));
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet['!cols'] = [{ wch: 7 }, { wch: 25 }, { wch: 65 }, { wch: 35 }, { wch: 15 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(workbook, sheet, 'Practice');
    if (sample.extension === 'xlsx') XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(notes), 'Study notes');
    const bytes = XLSX.write(workbook, { type: 'buffer', bookType: sample.extension });
    await writeFile(path.join(output, name), bytes);
    sample.files.push({ name, type: sample.extension, mime: sample.extension === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
}
await writeFile(path.join(output, 'plan.json'), JSON.stringify({ batch: SAMPLE_BATCH, generatedAt: new Date().toISOString(), samples }, null, 2));
console.log(`Prepared ${samples.length} sample listings and ${samples.reduce((n, sample) => n + sample.files.length, 0)} file slots. PDF generation is the next step.`);
