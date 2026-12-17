import { constants } from 'node:fs';
import { open, realpath, mkdir, lstat, link, unlink } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../middleware/error.middleware.js';

export interface ResourceByteCapture {
  storageRoot: string; ownerId: string; assetId: string; sourcePath: string;
  expectedHash: string; expectedBytes: number; maximumBytes: number;
}
export interface SealedResourceBytes { ownerId: string; hash: string; bytes: number }
const ownerPattern = /^[a-f\d]{24}$/;
const hashPattern = /^[a-f\d]{64}$/;
const assetPattern = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

function samePath(first: string, second: string): boolean { return path.relative(first, second) === ''; }
function bounds(bytes: number, maximumBytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || !Number.isSafeInteger(maximumBytes) || maximumBytes < 1 || maximumBytes > 1024 ** 3)
    throw new AppError('Invalid resource release size', 400);
  if (bytes > maximumBytes) throw new AppError('Resource release exceeds the configured file limit', 413);
}
function failure(error: unknown, status: number, message: string): AppError {
  return new AppError(typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
    ? 'Resource release file is unavailable' : message, status);
}
async function privateRoot(storageRoot: string): Promise<string> {
  try { return await realpath(storageRoot); }
  catch (error) { throw failure(error, 503, 'Resource release storage is unavailable'); }
}
async function releaseDirectory(storageRoot: string, ownerId: string, create: boolean): Promise<string> {
  if (!ownerPattern.test(ownerId)) throw new AppError('Invalid resource release owner', 400);
  const root = await privateRoot(storageRoot), directory = path.join(root, '.source-releases', ownerId);
  try {
    // Check each existing parent before creating a child so junctions cannot redirect writes.
    for (const current of [path.dirname(directory), directory]) {
      if (create) {
        try { await mkdir(current, { mode: 0o700 }); }
        catch (error) { if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST')) throw error; }
      }
      const stat = await lstat(current);
      if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(await realpath(current), current))
        throw new AppError('Unsafe resource release storage', 503);
    }
    return directory;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw failure(error, create ? 503 : 404, 'Resource release storage is unavailable');
  }
}
async function digestFile(file: FileHandle, expectedBytes: number, maximumBytes: number, target?: FileHandle): Promise<string> {
  const hash = createHash('sha256'), buffer = Buffer.alloc(64 * 1024);
  let position = 0;
  while (true) {
    const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
    if (!bytesRead) break;
    if (position + bytesRead > maximumBytes || position + bytesRead > expectedBytes)
      throw new AppError('Resource release file changed or exceeds its limit', 409);
    hash.update(buffer.subarray(0, bytesRead));
    if (target) {
      let offset = 0;
      while (offset < bytesRead) {
        const { bytesWritten } = await target.write(buffer, offset, bytesRead - offset, position + offset);
        if (!bytesWritten) throw new AppError('Resource release storage write failed', 503);
        offset += bytesWritten;
      }
    }
    position += bytesRead;
  }
  if (position !== expectedBytes) throw new AppError('Resource release file size changed', 409);
  return hash.digest('hex');
}

/** Private storage primitive, not an authorization or malware-scan boundary. Caller must validate the owned ready asset. */
export async function captureResourceReleaseBytes(input: ResourceByteCapture): Promise<SealedResourceBytes> {
  bounds(input.expectedBytes, input.maximumBytes);
  if (!assetPattern.test(input.assetId) || !ownerPattern.test(input.ownerId) || !hashPattern.test(input.expectedHash))
    throw new AppError('Invalid resource release reference', 400);
  const root = await privateRoot(input.storageRoot), source = path.resolve(input.sourcePath);
  const assetDirectory = path.join(root, input.assetId);
  // Existing educational uploads store their original directly under <storage>/<asset UUID>.
  if (!samePath(path.dirname(source), assetDirectory)) throw new AppError('Invalid resource release source', 400);
  let file: FileHandle;
  try {
    const stat = await lstat(source);
    if (!stat.isFile() || stat.isSymbolicLink() || !samePath(await realpath(source), source)) throw new AppError('Unsafe resource release source', 409);
    file = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw failure(error, 409, 'Resource release source is unavailable');
  }
  let temporary: string | undefined;
  let target: FileHandle | undefined;
  try {
    const before = await file.stat();
    if (!before.isFile() || before.size !== input.expectedBytes) throw new AppError('Resource release source size changed', 409);
    const directory = await releaseDirectory(root, input.ownerId, true);
    temporary = path.join(directory, `.capture-${randomUUID()}`);
    target = await open(temporary, 'wx', 0o600);
    const hash = await digestFile(file, input.expectedBytes, input.maximumBytes, target);
    const after = await file.stat();
    if (hash !== input.expectedHash || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs)
      throw new AppError('Resource release source integrity check failed', 409);
    await target.sync(); await target.close(); target = undefined;
    const sealed = { ownerId: input.ownerId, hash, bytes: input.expectedBytes };
    try { await link(temporary, path.join(directory, hash)); }
    catch (error) {
      if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST')) throw error;
      // Another capture may have won. Never overwrite or repair an existing release silently.
      const existing = await openResourceReleaseBytes(root, sealed, input.maximumBytes); await existing.close();
    }
    return sealed;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw failure(error, 503, 'Resource release storage is unavailable');
  } finally {
    const closed = await Promise.allSettled([target?.close(), file.close()]);
    if (closed.some(result => result.status === 'rejected')) console.warn('Resource release file handle cleanup requires retry');
    if (temporary) await unlink(temporary).catch(error => {
      if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'))
        console.warn('Resource release staging cleanup requires retry');
    });
  }
}

/** Recheck bytes before delivery; caller owns the returned handle and must still enforce current license/takedown policy. */
export async function openResourceReleaseBytes(storageRoot: string, sealed: SealedResourceBytes, maximumBytes: number): Promise<FileHandle> {
  bounds(sealed.bytes, maximumBytes);
  if (!hashPattern.test(sealed.hash)) throw new AppError('Invalid resource release hash', 400);
  const directory = await releaseDirectory(storageRoot, sealed.ownerId, false), filename = path.join(directory, sealed.hash);
  let file: FileHandle | undefined;
  try {
    const stat = await lstat(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || !samePath(await realpath(filename), filename)) throw new AppError('Unsafe resource release file', 503);
    file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    if (await digestFile(file, sealed.bytes, maximumBytes) !== sealed.hash) throw new AppError('Resource release integrity check failed', 503);
    return file;
  } catch (error) {
    await file?.close();
    if (error instanceof AppError) throw new AppError('Resource release integrity check failed', 503);
    throw failure(error, 503, 'Resource release file is unavailable');
  }
}

/** Existence only: callers must still open/verify before recording a successful capture. */
export async function resourceReleaseBytesExist(storageRoot: string, sealed: SealedResourceBytes): Promise<boolean> {
  if (!hashPattern.test(sealed.hash)) throw new AppError('Invalid resource release hash', 400);
  let directory: string;
  try { directory = await releaseDirectory(storageRoot, sealed.ownerId, false); }
  catch (error) { if (error instanceof AppError && error.statusCode === 404) return false; throw error; }
  try {
    const filename = path.join(directory, sealed.hash), stat = await lstat(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || !samePath(await realpath(filename), filename))
      throw new AppError('Unsafe resource release file', 503);
    return true;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return false;
    if (error instanceof AppError) throw error;
    throw new AppError('Resource release storage is unavailable', 503);
  }
}
