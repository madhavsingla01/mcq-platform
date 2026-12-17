import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.join(root, 'docs/maintenance');
const required = ['PROJECT_STATUS.md', 'RULES.md', 'ERRORS.md', 'TEST_COMMANDS.md', 'VERIFICATION.md', 'PAGE_DESIGN.md'];
const problems = [];
for (const name of ['../README.md', ...required]) {
  const filename = path.resolve(folder, name), content = await readFile(filename, 'utf8').catch(() => '');
  if (!content.trim()) { problems.push(`Missing ${name}`); continue; }
  for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
    let target = match[1].replace(/^<|>$/g, '').split('#')[0];
    if (!target || /^(?:[a-z]+:|\/)/i.test(target)) continue;
    try { target = decodeURIComponent(target); await access(path.resolve(path.dirname(filename), target)); }
    catch { problems.push(`${name}: missing link ${match[1]}`); }
  }
}
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const commands = await readFile(path.join(folder, 'TEST_COMMANDS.md'), 'utf8');
for (const match of commands.matchAll(/npm run ([\w:-]+)/g)) if (!pkg.scripts[match[1]]) problems.push(`Unknown documented command ${match[1]}`);
const statuses = await readFile(path.join(folder, 'PROJECT_STATUS.md'), 'utf8');
const ids = [...statuses.matchAll(/^\| ([A-Z]+-\d+) \|/gm)].map(match => match[1]);
if (new Set(ids).size !== ids.length) problems.push('Duplicate phase/workstream IDs');
for (const requiredId of ['TS-01', 'AI-01', 'STUDIO-01', 'SELLER-01', 'CORE-01', 'CHAT-01', 'SEARCH-01', 'THEME-01', 'CRUD-01', 'OPS-01']) if (!ids.includes(requiredId)) problems.push(`Phase register lost ${requiredId}`);
const states = ['VERIFIED SLICE', 'IN PROGRESS', 'IMPLEMENTED / ACCEPTANCE OPEN', 'PLANNED', 'EXTERNAL GATE', 'HISTORICAL / RECHECK'];
for (const row of statuses.split('\n').filter(line => /^\| [A-Z]+-\d+ \|/.test(line))) {
  const cells = row.split('|').slice(1, -1).map(cell => cell.trim());
  if (cells.length !== 4 || !states.some(state => cells[3].startsWith(state))) problems.push(`Unrecognized phase record: ${cells[0]}`);
}
const inventory = JSON.parse(await readFile(path.join(folder, 'document-inventory.json'), 'utf8'));
const links = [];
for (const doc of inventory.documents) {
  const absolute = path.resolve(root, doc.path), content = await readFile(absolute, 'utf8');
  for (const match of content.matchAll(/\]\(([^)\n]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, '').split('#')[0];
    if (!target || /^(?:[a-z]+:|\/)/i.test(target)) continue;
    try { await access(path.resolve(path.dirname(absolute), decodeURIComponent(target))); }
    catch { links.push({ source: doc.path, target: match[1] }); }
  }
}
// Historical reports intentionally retain obsolete code paths. Report them without calling current docs broken.
console.log(`Reviewed ${inventory.documents.length} source documents; ${links.length} legacy/missing relative targets outside the current maintenance gate.`);
if (links.length) console.log(JSON.stringify(links.slice(0, 12), null, 2));
if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
else console.log(`Maintenance gate passed (${required.length} current documents, ${ids.length} phase IDs, documented commands resolve).`);
