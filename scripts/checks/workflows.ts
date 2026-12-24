import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type * as WorkflowParser from '@actions/workflow-parser';
import { createJiti } from 'jiti';

// The official package imports JSON without Node's required attribute; use the standard loader.
const { isMapping, NoOperationTraceWriter, parseWorkflow } = await createJiti(import.meta.url, {
  tryNative: false,
}).import<typeof WorkflowParser>('@actions/workflow-parser');

const RELEASE = '1.7.12';
const ARCHIVE_DIGESTS: Readonly<Record<string, string>> = Object.freeze({
  darwin_arm64: 'aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f',
  darwin_amd64: '5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644',
  linux_amd64: '8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8',
  linux_arm64: '325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6',
});

const FETCH_TIMEOUT_MS = 30_000;
const MAX_DOWNLOAD_ATTEMPTS = 3;
const HTTP_SERVER_ERROR = 500;
const MAX_ARCHIVE_BUFFER = 20_000_000;
const EXECUTABLE_FILE_MODE = 0o700;

export function validateWorkflowSchema(content: string, name: string): void {
  const result = parseWorkflow({ name, content }, new NoOperationTraceWriter());
  result.context.errors.check('Official workflow parser');
  if (result.value === undefined || !isMapping(result.value))
    throw new Error('Workflow mapping absent');
}
const verified: { binary?: Promise<string> | undefined; directory?: string | undefined } = {};
// The tools root holds the private per-process directory and the verified archive cache.
// FEYNMAN_WORKFLOW_TOOLS_DIR points checks at an empty directory when the download path itself is under test.
function toolsRoot(): string {
  return (
    process.env.FEYNMAN_WORKFLOW_TOOLS_DIR ??
    path.resolve(import.meta.dirname, '../..', '.build', 'workflow-tools')
  );
}

// shortcut: disposal does not wait for an in-flight download; callers dispose after their last validation.
export function disposeActionlint(): void {
  verified.binary = undefined;
  if (verified.directory !== undefined)
    fs.rmSync(verified.directory, { recursive: true, force: true });
  verified.directory = undefined;
}
process.once('exit', disposeActionlint);
// One verified download per process, reused from the archive cache across runs;
// the private tool directory is removed by disposeActionlint or at exit.
export function actionlintBinary(): Promise<string> {
  verified.binary ??= downloadActionlint().catch((error: unknown) => {
    verified.binary = undefined;
    throw error;
  });
  return verified.binary;
}

async function requestArchive(url: string, isFinalAttempt: boolean): Promise<Response | undefined> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (error: unknown) {
    if (isFinalAttempt) throw error;
    return undefined;
  }
}

async function fetchArchiveOnce(url: string, isFinalAttempt: boolean): Promise<Buffer | undefined> {
  const response = await requestArchive(url, isFinalAttempt);
  if (response === undefined) return undefined;
  if (response.ok) return Buffer.from(await response.arrayBuffer());
  if (response.status < HTTP_SERVER_ERROR || isFinalAttempt)
    throw new Error('Pinned upstream actionlint download failed');
  await response.body?.cancel();
  return undefined;
}

async function fetchPinnedArchive(url: string): Promise<Buffer> {
  // A network stall or a 5xx is retried; any answer is still checked against the pinned digest below.
  const attempts = Array.from({ length: MAX_DOWNLOAD_ATTEMPTS }, (_, index) => index + 1);
  for (const attempt of attempts) {
    const bytes = await fetchArchiveOnce(url, attempt === MAX_DOWNLOAD_ATTEMPTS);
    if (bytes !== undefined) return bytes;
  }
  throw new Error('Pinned upstream actionlint download failed');
}

function readArchive(file: string): Buffer | undefined {
  try {
    return fs.readFileSync(file);
  } catch {
    return undefined;
  }
}

// The cache is only an optimization: a stored archive must still hash to the pinned digest.
function cachedArchive(file: string, expected: string): Buffer | undefined {
  const bytes = readArchive(file);
  return bytes !== undefined && crypto.hash('sha256', bytes, 'hex') === expected
    ? bytes
    : undefined;
}

function storeArchive(file: string, bytes: Buffer): void {
  // Any cache failure must not fail an already verified check; the next run downloads again.
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const staging = fs.mkdtempSync(path.join(path.dirname(file), 'incoming-'));
    const staged = path.join(staging, 'archive.tar.gz');
    fs.writeFileSync(staged, bytes);
    fs.renameSync(staged, file);
    fs.rmSync(staging, { recursive: true, force: true });
  } catch {
    /* a cache directory that cannot be written leaves the check verified and the cache empty */
  }
}

function writeVerifiedActionlint(bytes: Buffer, expected: string, archive: string): string {
  if (crypto.hash('sha256', bytes, 'hex') !== expected)
    throw new Error('Pinned upstream actionlint checksum mismatch');
  storeArchive(archive, bytes);
  const executable = execFileSync('tar', ['-xzOf', '-', 'actionlint'], {
    input: bytes,
    maxBuffer: MAX_ARCHIVE_BUFFER,
  });
  const directory = toolsRoot();
  fs.mkdirSync(directory, { recursive: true });
  const privateDirectory = fs.mkdtempSync(path.join(directory, 'actionlint-'));
  verified.directory = privateDirectory;
  const binary = path.join(privateDirectory, 'actionlint');
  fs.writeFileSync(binary, executable, { flag: 'wx', mode: EXECUTABLE_FILE_MODE });
  return binary;
}

function archiveName(platform: string): string {
  return `actionlint_${RELEASE}_${platform}.tar.gz`;
}

async function downloadActionlint(): Promise<string> {
  const platform = `${process.platform}_${process.arch === 'x64' ? 'amd64' : process.arch}`;
  const expected = ARCHIVE_DIGESTS[platform];
  if (expected === undefined)
    throw new Error('Unsupported actionlint platform; no unverified fallback');
  const archive = path.join(toolsRoot(), 'archives', archiveName(platform));
  const bytes =
    cachedArchive(archive, expected) ??
    (await fetchPinnedArchive(
      `https://github.com/rhysd/actionlint/releases/download/v${RELEASE}/${archiveName(platform)}`,
    ));
  return writeVerifiedActionlint(bytes, expected, archive);
}
export async function validateNativeWorkflow(content: string, name: string): Promise<void> {
  validateWorkflowSchema(content, name);
  const result = spawnSync(
    await actionlintBinary(),
    ['-no-color', '-oneline', '-stdin-filename', name, '-'],
    { input: content, encoding: 'utf8' },
  );
  if (result.status !== 0 || result.signal !== null || result.error !== undefined)
    throw new Error(
      `Upstream actionlint rejected ${name}: status=${String(result.status)} signal=${String(result.signal)} error=${result.error?.name ?? 'none'} ${result.stdout}${result.stderr}`,
    );
}

export async function checkWorkflows(
  directory: string,
  validate: (content: string, name: string) => void | Promise<void> = validateNativeWorkflow,
): Promise<void> {
  for (const file of fs
    .readdirSync(directory)
    .filter((name) => /\.ya?ml$/.test(name))
    .toSorted()) {
    await validate(fs.readFileSync(path.join(directory, file), 'utf8'), file);
  }
}

async function workflowMain(): Promise<void> {
  try {
    await checkWorkflows(path.resolve(import.meta.dirname, '../..', '.github', 'workflows'));
    console.log('Official schema + pinned upstream actionlint passed');
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : 'Workflow validation failed');
    process.exitCode = 1;
  } finally {
    disposeActionlint();
  }
}

if (process.argv[1] === import.meta.filename) await workflowMain();
