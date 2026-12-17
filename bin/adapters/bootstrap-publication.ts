import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  abortPublication,
  closePublicationDirectory,
  openPublicationDirectory,
  type PublicationHandle,
  sameDirectory,
} from './fs.ts';

export const OWNERSHIP_MARKER = 'feynman-bootstrap.json';
const PERMISSION_BITS_MASK = 0o777;

export type Destination =
  | { readonly kind: 'new' | 'skip' | 'refuse' }
  | { readonly kind: 'replace'; readonly identity: fs.BigIntStats };

export interface PromotionTarget {
  readonly bundle: string;
  readonly out: string;
  readonly previous: string;
  readonly destination: Destination;
}

function containsProtectedPath(out: string, rootDir: string): boolean {
  const canonical = fs.realpathSync(out);
  const protectedPaths = [process.cwd(), os.homedir(), rootDir].map((directory) =>
    fs.realpathSync(directory),
  );
  return protectedPaths.some((directory) => {
    const relative = path.relative(canonical, directory);
    return (
      relative === '' ||
      (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
    );
  });
}

export function checkDestination(out: string, force: boolean, rootDir: string): Destination {
  const info = fs.lstatSync(out, { bigint: true, throwIfNoEntry: false });
  if (info === undefined) return { kind: 'new' };
  if (!force) return { kind: 'skip' };
  if (!info.isDirectory()) return { kind: 'refuse' };

  return containsProtectedPath(out, rootDir) || !ownsBootstrapDirectory(out, out)
    ? { kind: 'refuse' }
    : { kind: 'replace', identity: info };
}

function linkDirectoryEntry(source: string, destination: string, entry: fs.Dirent): void {
  const from = path.join(source, entry.name);
  const to = path.join(destination, entry.name);
  if (entry.isDirectory()) {
    fs.mkdirSync(to, { mode: 0o700 });
    linkDirectoryContents(from, to);
    return;
  }
  fs.linkSync(from, to);
}

// Node's directory rename can replace an empty directory. Claim each name
// exclusively and keep the source tree intact until the whole transfer succeeds.
function linkDirectoryContents(source: string, destination: string, root = false): void {
  const entries = fs
    .readdirSync(source, { withFileTypes: true })
    .filter((entry) => !(root && entry.name === OWNERSHIP_MARKER));
  for (const entry of entries) linkDirectoryEntry(source, destination, entry);
  // Publish the ownership marker only once every runtime file is available.
  if (root) {
    fs.linkSync(path.join(source, OWNERSHIP_MARKER), path.join(destination, OWNERSHIP_MARKER));
  }
  fs.chmodSync(destination, fs.statSync(source).mode & PERMISSION_BITS_MASK);
}

function transferDirectory(source: string, handle: PublicationHandle): fs.BigIntStats {
  try {
    const identity = fs.fstatSync(handle.fd, { bigint: true });
    if (!sameDirectory(handle.out, identity)) {
      throw new Error(`Bootstrap destination changed at ${handle.out}`);
    }
    linkDirectoryContents(source, handle.out, true);
    return identity;
  } catch (error) {
    abortPublication(handle, error);
  }
}

function publishDirectory(source: string, out: string, staging: string): void {
  fs.mkdirSync(out, { mode: 0o700 });
  const handle: PublicationHandle = { fd: openPublicationDirectory(out, staging), out, staging };
  closePublicationDirectory(handle, transferDirectory(source, handle));
}

function restorePreviousExport(previous: string, out: string, staging: string): Error | undefined {
  try {
    publishDirectory(previous, out, staging);
    return undefined;
  } catch (rollbackError) {
    return rollbackError instanceof Error
      ? rollbackError
      : new Error(String(rollbackError), { cause: rollbackError });
  }
}

function displaceExistingExport(out: string, previous: string, identity: fs.BigIntStats): void {
  fs.renameSync(out, previous);
  if (!sameDirectory(previous, identity) || !ownsBootstrapDirectory(previous, out)) {
    throw new Error(`Bootstrap destination changed. Displaced entry preserved at ${previous}`);
  }
}

function rollbackPreviousExport(error: unknown, previous: string, out: string): never {
  const rollbackError = restorePreviousExport(previous, out, path.dirname(previous));
  if (rollbackError !== undefined) {
    throw new AggregateError(
      [error, rollbackError],
      `Bootstrap promotion and restoration failed. Prior export remains at ${previous}`,
      { cause: error },
    );
  }
  fs.rmSync(previous, { recursive: true });
  throw error;
}

export function promoteBootstrap({ bundle, out, previous, destination }: PromotionTarget): void {
  const replacing = destination.kind === 'replace';
  if (replacing) displaceExistingExport(out, previous, destination.identity);
  try {
    publishDirectory(bundle, out, path.dirname(previous));
  } catch (error) {
    if (replacing) rollbackPreviousExport(error, previous, out);
    throw error;
  }
  if (replacing) fs.rmSync(previous, { recursive: true });
}

function matchesOpenFile(markerPath: string, info: fs.BigIntStats): boolean {
  // Where O_NOFOLLOW is unavailable, verify that the entry names the open file.
  if (fs.constants.O_NOFOLLOW !== 0) return true;
  const entry = fs.lstatSync(markerPath, { bigint: true });
  return entry.isFile() && entry.dev === info.dev && entry.ino === info.ino;
}

function verifyMarkerFile(fd: number, markerPath: string, out: string): boolean {
  const info = fs.fstatSync(fd, { bigint: true });
  if (!info.isFile() || !matchesOpenFile(markerPath, info)) return false;
  const marker: unknown = JSON.parse(fs.readFileSync(fd, 'utf8'));
  return (
    typeof marker === 'object' &&
    marker !== null &&
    'outputDir' in marker &&
    typeof marker.outputDir === 'string' &&
    path.resolve(marker.outputDir) === out
  );
}

function ownsBootstrapDirectory(directory: string, out: string): boolean {
  try {
    const markerPath = path.join(directory, OWNERSHIP_MARKER);
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(markerPath, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      return verifyMarkerFile(fd, markerPath, out);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}
