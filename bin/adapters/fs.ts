// bin/adapters/fs.ts — filesystem operations used by application commands.

import fs from 'node:fs';
import path from 'node:path';

// Read one byte beyond the limit so growth after opening cannot bypass the cap.
/* eslint-disable feynman/no-local-mutation -- An offset tracks short reads into a size-capped local
   buffer on the same descriptor. Test: tests/bounded-file.test.ts. */
export function readLimitedFile(file: string, limit: number, tooLarge: () => never): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    if (fs.fstatSync(fd).size > limit) return tooLarge();
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length <= limit) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) return bytes.subarray(0, length);
      length += count;
    }
    return tooLarge();
  } finally {
    fs.closeSync(fd);
  }
}
/* eslint-enable feynman/no-local-mutation */

/** Replace complete file contents only after the new bytes are safely written. */
export function atomicWrite(filePath: string, content: string): void {
  const destination = fs.existsSync(filePath) ? fs.realpathSync(filePath) : filePath;
  const parent = path.dirname(destination);
  fs.mkdirSync(parent, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(parent, '.feynman-write-'));
  const staged = path.join(temporary, 'content');
  try {
    const mode = fs.existsSync(destination) ? fs.statSync(destination).mode & 0o777 : 0o600;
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

export function copyMarkdownDir(src: string, dest: string): number {
  if (fs.lstatSync(src, { throwIfNoEntry: false }) === undefined) return 0;
  return fs
    .readdirSync(src, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .reduce((copied, entry) => {
      const sourcePath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) return copied + copyMarkdownDir(sourcePath, destPath);
      if (!entry.isFile() || !entry.name.endsWith('.md')) return copied;
      ensureDir(path.dirname(destPath));
      fs.copyFileSync(sourcePath, destPath);
      return copied + 1;
    }, 0);
}

/** Copy every regular file in a directory tree and return the copied-file count. */
export function copyDirectory(src: string, dest: string): number {
  return fs
    .readdirSync(src, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .reduce((copied, entry) => {
      const sourcePath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) return copied + copyDirectory(sourcePath, destPath);
      if (!entry.isFile()) return copied;
      ensureDir(path.dirname(destPath));
      fs.copyFileSync(sourcePath, destPath);
      return copied + 1;
    }, 0);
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

export function closePublicationDirectory(
  fd: number,
  out: string,
  staging: string,
  identity: fs.BigIntStats,
): void {
  try {
    fs.closeSync(fd);
  } catch (error) {
    failPublication(error, () => {
      removePartialDirectory(out, staging, identity);
    });
  }
}

export function abortPublication(out: string, staging: string, fd: number, error: unknown): never {
  failPublication(
    error,
    () => {
      removePartialDirectory(out, staging, fs.fstatSync(fd, { bigint: true }));
    },
    () => {
      fs.closeSync(fd);
    },
  );
}
