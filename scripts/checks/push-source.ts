// Pre-push checks must inspect exactly the outgoing commit, not a different checkout or filtered bytes.
import { execFileSync } from 'node:child_process';
import { hash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_GIT_OUTPUT = 67_108_864;
const EXECUTABLE_BIT = 0o100;
const OBJECT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const DELETION = /^0+$/u;
const NORMAL_INDEX_ENTRY = 'H ';
const REF_SUFFIX_FIELDS = 3;

interface TreeEntry {
  readonly mode: string;
  readonly objectId: string;
  readonly file: string;
}

function git(root: string, ...args: readonly string[]): string {
  // Local replacement refs must not change the meaning of the outgoing object ID.
  return execFileSync('git', ['--no-replace-objects', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_GIT_OUTPUT,
  });
}

function records(value: string): readonly string[] {
  return value.split('\0').filter((record) => record !== '');
}

function refuse(message: string): never {
  throw new Error(message);
}

function sourceRefs(input: string): readonly string[] {
  if (input === '') return [];
  const lines = input.replace(/\n$/u, '').split('\n');
  return lines.flatMap((line) => {
    // A local revision such as HEAD@{0 days ago} may contain spaces.
    const fields = line.split(' ');
    const local = fields.slice(0, -REF_SUFFIX_FIELDS).join(' ');
    const [objectId = '', remote = '', remoteObjectId = ''] = fields.slice(-REF_SUFFIX_FIELDS);
    if (local === '' || local.trim() !== local || remote === '')
      return refuse('Malformed pre-push ref input');
    if (!OBJECT_ID.test(objectId) || !OBJECT_ID.test(remoteObjectId)) {
      return refuse('Invalid pre-push object ID');
    }
    return DELETION.test(objectId) ? [] : [objectId];
  });
}

function verifyRefs(root: string, refs: readonly string[], head: string): void {
  for (const objectId of refs) {
    if (git(root, 'rev-parse', '--verify', `${objectId}^{commit}`).trim() !== head) {
      refuse(`Outgoing commit differs from HEAD: ${objectId}`);
    }
  }
}

function treeEntry(record: string): TreeEntry {
  const tab = record.indexOf('\t');
  const [mode, kind, objectId] = record.slice(0, tab).split(' ');
  if (tab < 0 || mode === undefined || kind !== 'blob' || objectId === undefined) {
    return refuse('Unsupported or malformed tree entry');
  }
  return { mode, objectId, file: record.slice(tab + 1) };
}

function verifyIndex(root: string, entries: readonly TreeEntry[]): void {
  const flags = records(git(root, 'ls-files', '-v', '-z'));
  if (flags.some((flag) => !flag.startsWith(NORMAL_INDEX_ENTRY))) {
    refuse('Index contains hidden or non-normal entries; clear assume-unchanged and skip-worktree');
  }
  const actual = records(git(root, 'ls-files', '--stage', '-z')).toSorted();
  const expected = entries
    .map(({ mode, objectId, file }) => `${mode} ${objectId} 0\t${file}`)
    .toSorted();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) refuse('Index differs from HEAD');
  if (git(root, 'status', '--porcelain=v1', '-z', '--untracked-files=all') !== '') {
    refuse('Working tree is dirty');
  }
}

function diskBytes(root: string, entry: TreeEntry): Buffer {
  const full = path.join(root, entry.file);
  const stat = fs.lstatSync(full);
  const parent = path.dirname(full);
  if (fs.realpathSync(parent) !== parent) return refuse(`Symlinked parent: ${entry.file}`);
  if (entry.mode === '120000' && stat.isSymbolicLink()) {
    return fs.readlinkSync(full, { encoding: 'buffer' });
  }
  const mode = (stat.mode & EXECUTABLE_BIT) !== 0 ? '100755' : '100644';
  if (!stat.isFile() || mode !== entry.mode)
    return refuse(`File type or mode differs: ${entry.file}`);
  return fs.readFileSync(full);
}

function verifyTree(root: string, entries: readonly TreeEntry[]): void {
  const algorithm = git(root, 'rev-parse', '--show-object-format').trim();
  if (algorithm !== 'sha1' && algorithm !== 'sha256') refuse('Unknown Git object format');
  for (const entry of entries) {
    const contents = diskBytes(root, entry);
    const prefix = Buffer.from(`blob ${String(contents.length)}\0`);
    if (hash(algorithm, Buffer.concat([prefix, contents])) !== entry.objectId) {
      refuse(`File bytes differ from HEAD: ${entry.file}`);
    }
  }
}

export function verifyPushSource(cwd: string, input: string): string | undefined {
  const refs = sourceRefs(input);
  // Up-to-date pushes and deletions send no commit to compare with the checkout.
  if (refs.length === 0) return undefined;
  const root = fs.realpathSync(git(cwd, 'rev-parse', '--show-toplevel').trim());
  const head = git(root, 'rev-parse', '--verify', 'HEAD^{commit}').trim();
  verifyRefs(root, refs, head);
  const entries = records(git(root, 'ls-tree', '-r', '-z', '--full-tree', head)).map(treeEntry);
  verifyIndex(root, entries);
  verifyTree(root, entries);
  return head;
}

// Lefthook passes stdin to jobs, but not to their skip conditions.
function runChecks(input: string, scripts: readonly string[]): void {
  if (sourceRefs(input).length === 0) return;
  for (const script of scripts) {
    execFileSync(process.execPath, ['--run', script], { stdio: ['ignore', 'inherit', 'inherit'] });
  }
}

function main(): void {
  try {
    const input = fs.readFileSync(0, 'utf8');
    const [mode, ...scripts] = process.argv.slice(2);
    if (mode === '--run') {
      runChecks(input, scripts);
      return;
    }
    const head = verifyPushSource(process.cwd(), input);
    if (head !== undefined) process.stdout.write(`Push source verified: ${head}\n`);
  } catch (error: unknown) {
    process.stderr.write(
      `Push source rejected: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  }
}

if (import.meta.main) main();
