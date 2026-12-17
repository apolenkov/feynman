import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, type TestContext } from 'node:test';

import { cmdBootstrap } from '../../bin/commands/bootstrap.ts';
import { createExitSignal, isExitSignal } from './test-utils.ts';

function readExportedVersion(home: string, out: string): string {
  const cli = path.join(out, 'bin/feynman.ts');
  const result = spawnSync(process.execPath, [cli, 'version'], {
    cwd: home,
    env: { PATH: process.env['PATH'], HOME: home },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

export function priorExport(
  t: TestContext,
  bootstrap: (args: string[]) => number,
): {
  readonly home: string;
  readonly out: string;
  readonly args: string[];
  readonly keep: string;
  readonly version: () => string;
} {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-bootstrap-'));
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
  const out = path.join(home, 'out');
  const args = ['--out', out];
  assert.equal(bootstrap(args), 0);
  const keep = path.join(out, 'keep');
  fs.writeFileSync(keep, 'prior bytes');
  return { home, out, args, keep, version: () => readExportedVersion(home, out) };
}

export function trackOutCreation(t: TestContext, out: string): () => boolean {
  const mkdir = fs.mkdirSync;
  let created = false;
  t.mock.method(fs, 'mkdirSync', (file: string, options?: fs.MakeDirectoryOptions) => {
    const result = mkdir(file, options);
    if (file === out) created = true;
    return result;
  });
  return () => created;
}

export function failNewDirectoryRead(t: TestContext, out: string, onFailure?: () => void): Error {
  const lstat = fs.lstatSync;
  const failure = Object.assign(new Error('injected directory identity read failure'), {
    code: 'EIO',
  });
  const isCreated = trackOutCreation(t, out);
  let fired = false;
  t.mock.method(fs, 'lstatSync', (file: string, options?: fs.BigIntOptions) => {
    if (file === out && isCreated() && !fired) {
      fired = true;
      onFailure?.();
      throw failure;
    }
    return lstat(file, options);
  });
  return failure;
}

export function bootstrapExitCode(args: string[]): number {
  const exitMock = mock.method(process, 'exit', (code?: number) => {
    throw createExitSignal(code ?? 0);
  });
  const logMock = mock.method(console, 'log', () => undefined);
  const errorMock = mock.method(console, 'error', () => undefined);
  try {
    cmdBootstrap(args);
  } catch (error) {
    if (!isExitSignal(error)) throw error;
    return error.exitCode;
  } finally {
    exitMock.mock.restore();
    logMock.mock.restore();
    errorMock.mock.restore();
  }
  return 0;
}
