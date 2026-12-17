import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, unlink, readdir, rm, symlink, realpath } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { captureResourceReleaseBytes, openResourceReleaseBytes } from '../src/services/resourceReleaseStorage.js';

test('private resource byte releases preserve exact content, recover concurrent capture and deny unsafe/corrupt files', async t => {
  const tempRoot = await realpath(tmpdir()), storageRoot = await mkdtemp(path.join(tempRoot, 'qf-resource-release-'));
  t.after(async () => {
    const resolved = await realpath(storageRoot);
    assert.equal(path.dirname(resolved), tempRoot); assert.match(path.basename(resolved), /^qf-resource-release-/);
    await rm(resolved, { recursive: true, force: true });
  });
  const ownerId = 'a'.repeat(24), assetId = randomUUID(), assetDirectory = path.join(storageRoot, assetId);
  await mkdir(assetDirectory);
  const data = Buffer.from('Original private PDF/CSV/JSON bytes\n'), sourcePath = path.join(assetDirectory, 'source.pdf');
  const expectedHash = createHash('sha256').update(data).digest('hex');
  await writeFile(sourcePath, data);
  const input = { storageRoot, ownerId, assetId, sourcePath, expectedHash, expectedBytes: data.length, maximumBytes: 1024 * 1024 };
  const sealed = { ownerId, hash: expectedHash, bytes: data.length };
  await t.test('concurrent capture produces one owner-private content address and no temporary leftovers', async () => {
    const rows = await Promise.all(Array.from({ length: 6 }, () => captureResourceReleaseBytes(input)));
    assert.equal(new Set(rows.map(row => row.hash)).size, 1);
    assert.deepEqual(rows[0], sealed);
    assert.deepEqual(await readdir(path.join(storageRoot, '.source-releases', ownerId)), [expectedHash]);
  });
  await t.test('changing and deleting a live source cannot replace the sealed bytes', async () => {
    await writeFile(sourcePath, 'Edited source'); await unlink(sourcePath);
    const handle = await openResourceReleaseBytes(storageRoot, sealed, input.maximumBytes);
    try { assert.deepEqual(await handle.readFile(), data); } finally { await handle.close(); }
    await writeFile(sourcePath, data);
  });
  await t.test('owner storage namespaces do not allow cross-owner reads', async () => {
    await assert.rejects(openResourceReleaseBytes(storageRoot, { ...sealed, ownerId: 'b'.repeat(24) }, input.maximumBytes), { statusCode: 404 });
  });
  await t.test('source paths and identifiers cannot escape the registered asset directory', async () => {
    for (const change of [{ sourcePath: path.join(storageRoot, '..', 'private.pdf') }, { sourcePath: path.join(storageRoot, 'other.pdf') },
      { ownerId: '../owner' }, { assetId: '../asset' }, { expectedHash: '../hash' }])
      await assert.rejects(captureResourceReleaseBytes({ ...input, ...change }), { statusCode: 400 });
  });
  await t.test('wrong checksums, incorrect sizes and configured limits leave existing releases untouched', async () => {
    await assert.rejects(captureResourceReleaseBytes({ ...input, expectedHash: 'c'.repeat(64) }), { statusCode: 409 });
    await assert.rejects(captureResourceReleaseBytes({ ...input, expectedBytes: data.length + 1 }), { statusCode: 409 });
    await assert.rejects(captureResourceReleaseBytes({ ...input, maximumBytes: 1 }), { statusCode: 413 });
    assert.deepEqual(await readdir(path.join(storageRoot, '.source-releases', ownerId)), [expectedHash]);
  });
  await t.test('directory links cannot redirect source reads or release-directory creation', async () => {
    const anotherAsset = randomUUID(), redirect = path.join(storageRoot, anotherAsset);
    await symlink(assetDirectory, redirect, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(captureResourceReleaseBytes({ ...input, assetId: anotherAsset, sourcePath: path.join(redirect, 'source.pdf') }), { statusCode: 409 });
    const unsafeOwner = 'd'.repeat(24), ownerDirectory = path.join(storageRoot, '.source-releases', unsafeOwner);
    await symlink(assetDirectory, ownerDirectory, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(captureResourceReleaseBytes({ ...input, ownerId: unsafeOwner }), { statusCode: 503 });
    assert.deepEqual(await readdir(assetDirectory), ['source.pdf']);
  });
  await t.test('corrupt sealed content fails closed and is never silently overwritten by replay', async () => {
    const filename = path.join(storageRoot, '.source-releases', ownerId, expectedHash);
    await writeFile(filename, Buffer.alloc(data.length, 'x'));
    await assert.rejects(openResourceReleaseBytes(storageRoot, sealed, input.maximumBytes), { statusCode: 503 });
    await assert.rejects(captureResourceReleaseBytes(input), { statusCode: 503 });
    assert.deepEqual(await readFile(filename), Buffer.alloc(data.length, 'x'));
    assert.deepEqual(await readdir(path.dirname(filename)), [expectedHash]);
  });
});
