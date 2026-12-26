// bin/adapters/fs.ts — filesystem operations used by application commands.

import fs from 'node:fs';
import path from 'node:path';

const FILE_PERMISSION_MASK = 0o777;
const DEFAULT_FILE_MODE = 0o600;
const MAX_STDIN_BYTES = 16_777_216;

function readFileBytes(fd: number, limit: number, tooLarge: () => never): Buffer {
  if (fs.fstatSync(fd).size > limit) return tooLarge();
  const bytes = Buffer.alloc(limit + 1);
  let length = 0;
  while (length <= limit) {
    const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
    if (count === 0) return bytes.subarray(0, length);
    length += count;
  }
  return tooLarge();
}

// Read one byte beyond the limit so growth after opening cannot bypass the cap.
export function readLimitedFile(file: string, limit: number, tooLarge: () => never): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    return readFileBytes(fd, limit, tooLarge);
  } finally {
    fs.closeSync(fd);
  }
}

/** Replace complete file contents only after the new bytes are safely written. */
export function atomicWrite(filePath: string, content: string): void {
  const destination = fs.existsSync(filePath) ? fs.realpathSync(filePath) : filePath;
  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(parent, '.feynman-write-'));
  const staged = path.join(temporary, 'content');
  try {
    const mode = fs.existsSync(destination)
      ? fs.statSync(destination).mode & FILE_PERMISSION_MASK
      : DEFAULT_FILE_MODE;
    const descriptor = fs.openSync(staged, 'wx', mode);
    try {
      fs.fchmodSync(descriptor, mode);
      fs.writeFileSync(descriptor, content, 'utf8');
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(staged, destination);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function copyFileIfExists(src: string, dest: string): boolean {
  if (fs.lstatSync(src, { throwIfNoEntry: false }) === undefined) return false;
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
  return true;
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

export function readStdin(onEnd: (contents: string) => void): void {
  let inputBuffer = '';
  let received = 0;
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    received += Buffer.byteLength(chunk, 'utf8');
    if (received > MAX_STDIN_BYTES) {
      process.stderr.write('feynman: stdin exceeds the 16 MiB limit\n');
      process.exit(2);
    }
    inputBuffer += chunk;
  });
  process.stdin.on('end', () => {
    onEnd(inputBuffer);
  });
}

function copyMatchingFiles(
  src: string,
  dest: string,
  includeFile: (name: string) => boolean,
): number {
  return fs
    .readdirSync(src, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .reduce((copied, entry) => {
      const sourcePath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) return copied + copyMatchingFiles(sourcePath, destPath, includeFile);
      if (!entry.isFile() || !includeFile(entry.name)) return copied;
      ensureDir(path.dirname(destPath));
      fs.copyFileSync(sourcePath, destPath);
      return copied + 1;
    }, 0);
}

export function copyMarkdownDir(src: string, dest: string): number {
  if (fs.lstatSync(src, { throwIfNoEntry: false }) === undefined) return 0;
  return copyMatchingFiles(src, dest, (name) => name.endsWith('.md'));
}

/** Copy every regular file in a directory tree and return the copied-file count. */
export function copyDirectory(src: string, dest: string): number {
  return copyMatchingFiles(src, dest, () => true);
}

export function sameDirectory(file: string, identity: fs.BigIntStats): boolean {
  const current = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  return (
    current?.isDirectory() === true && current.dev === identity.dev && current.ino === identity.ino
  );
}

function removePartialDirectory(out: string, staging: string, identity: fs.BigIntStats): void {
  const partial = path.join(staging, 'partial');
  if (!sameDirectory(out, identity)) throw new Error(`Bootstrap destination changed at ${out}`);
  fs.renameSync(out, partial);
  if (!sameDirectory(partial, identity)) {
    throw new Error(`Bootstrap destination changed. Displaced entry preserved at ${partial}`);
  }
  fs.rmSync(partial, { recursive: true });
}

function failPublication(cause: unknown, ...cleanup: readonly (() => void)[]): never {
  const failures = cleanup.flatMap((action) => {
    try {
      action();
      return [];
    } catch (error) {
      return [error];
    }
  });
  if (failures.length > 0) {
    throw new AggregateError([cause, ...failures], 'Bootstrap transfer and cleanup failed', {
      cause,
    });
  }
  throw cause;
}

export function openPublicationDirectory(out: string, staging: string): number {
  try {
    return fs.openSync(
      out,
      fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW,
    );
  } catch (error) {
    // Without a handle there is no inode to compare. Preserve the empty entry
    // in staging so restoration can reclaim the public name without deleting it.
    failPublication(error, () => {
      if (!fs.lstatSync(out).isDirectory() || fs.readdirSync(out).length !== 0) {
        throw new Error(`Bootstrap destination changed at ${out}`);
      }
      fs.renameSync(out, path.join(staging, 'unidentified'));
    });
  }
}

export interface PublicationHandle {
  readonly fd: number;
  readonly out: string;
  readonly staging: string;
}

export function closePublicationDirectory(
  handle: PublicationHandle,
  identity: fs.BigIntStats,
): void {
  try {
    fs.closeSync(handle.fd);
  } catch (error) {
    failPublication(error, () => {
      removePartialDirectory(handle.out, handle.staging, identity);
    });
  }
}

export function abortPublication(handle: PublicationHandle, error: unknown): never {
  failPublication(
    error,
    () => {
      removePartialDirectory(handle.out, handle.staging, fs.fstatSync(handle.fd, { bigint: true }));
    },
    () => {
      fs.closeSync(handle.fd);
    },
  );
}
