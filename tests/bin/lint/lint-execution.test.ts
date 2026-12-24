import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { test } from 'node:test';

import { lint } from '../../../lib/lint/index.ts';

function isIncludesFunction(value: unknown): value is typeof String.prototype.includes {
  return typeof value === 'function';
}

function isTestFunction(value: unknown): value is typeof RegExp.prototype.test {
  return typeof value === 'function';
}

test('lint rule execution failures: turns a per-node rule exception into a failed result at the node line', () => {
  const includesDescriptor = Object.getOwnPropertyDescriptor(String.prototype, 'includes');
  const originalIncludes: unknown = includesDescriptor?.value;
  assert.ok(includesDescriptor !== undefined && isIncludesFunction(originalIncludes));
  String.prototype.includes = new Proxy(originalIncludes, {
    apply(target, thisArg: unknown, args: [string, number?]): boolean {
      if (thisArg === '┌──┐\n│ x│\n└──┘' && args[0] === '┌') {
        throw new Error('injected per-node failure');
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
  try {
    const result = lint('before\n```\n┌──┐\n│ x│\n└──┘\n```', { rules: ['L01'] });
    assert.equal(result.passed, false);
    assert.deepEqual(result.issues, [
      {
        rule: 'L01',
        severity: 'error',
        line: 3,
        column: 1,
        message: 'Rule execution failed: injected per-node failure',
      },
    ]);
  } finally {
    Object.defineProperty(String.prototype, 'includes', includesDescriptor);
  }
});

test('lint rule execution failures: turns a full-text rule exception into a failed result without an AST placeholder', () => {
  const testDescriptor = Object.getOwnPropertyDescriptor(RegExp.prototype, 'test');
  const originalTest: unknown = testDescriptor?.value;
  assert.ok(testDescriptor !== undefined && isTestFunction(originalTest));
  RegExp.prototype.test = new Proxy(originalTest, {
    apply(target, thisArg: unknown, args: [string]): boolean {
      if (thisArg instanceof RegExp && thisArg.source === '^\\s*```+\\s*mermaid\\b') {
        throw new Error('injected full-text failure');
      }
      return Reflect.apply(target, thisArg, args);
    },
  });
  try {
    // L07 tests only a fence opening line for mermaid, so the text holds one.
    const result = lint('```\nplain text\n```', { rules: ['L07'] });
    assert.equal(result.passed, false);
    assert.deepEqual(result.issues, [
      {
        rule: 'L07',
        severity: 'error',
        line: 1,
        column: 1,
        message: 'Rule execution failed: injected full-text failure',
      },
    ]);
  } finally {
    Object.defineProperty(RegExp.prototype, 'test', testDescriptor);
  }
});

const cli = path.resolve(import.meta.dirname, '../../../bin/feynman-lint.ts');

const input = '```\n' + '┌─────┐\n│ row │\n└─────┘\n'.repeat(2048) + '```\n';

interface StreamCase {
  readonly name: string;
  readonly flags: readonly string[];
  readonly status: number;
  readonly outputStart: RegExp;
  readonly error: string;
}

async function captureRedirectedOutput(
  dir: string,
  args: readonly string[],
  spec: StreamCase,
): Promise<Buffer> {
  const stdout = await fs.promises.open(path.join(dir, 'stdout'), 'wx+');
  let stderr: fs.promises.FileHandle | undefined;
  try {
    stderr = await fs.promises.open(path.join(dir, 'stderr'), 'wx+');
    const redirected = spawnSync(process.execPath, args, {
      input,
      stdio: ['pipe', stdout.fd, stderr.fd],
    });
    assert.ifError(redirected.error);
    assert.equal(redirected.status, spec.status);
    const expected = await buffer(stdout.createReadStream({ start: 0, autoClose: false }));
    assert.ok(expected.length > 256 * 1024, 'output must exceed the pipe buffer');
    assert.match(expected.toString('utf8'), spec.outputStart);
    const errors = await buffer(stderr.createReadStream({ start: 0, autoClose: false }));
    assert.equal(errors.toString('utf8'), spec.error);
    return expected;
  } finally {
    await Promise.all([stdout.close(), stderr?.close()]);
  }
}

function assertJsonStreamReport(stdout: Buffer, flags: readonly string[], status: number): void {
  const report: unknown = JSON.parse(stdout.toString('utf8'));
  assert.ok(report !== null && typeof report === 'object' && 'passed' in report);
  assert.equal(report.passed, status === 0);
  assert.ok('issues' in report && Array.isArray(report.issues));
  assert.equal(report.issues.length, 4096);
  if (flags.includes('--explain')) {
    assert.ok('explain' in report && Array.isArray(report.explain));
    assert.equal(report.explain.length, 2048);
  }
}

const STREAM_CASES: readonly StreamCase[] = [
  { name: 'JSON success', flags: ['--json'], status: 0, outputStart: /^\{/, error: '' },
  {
    name: 'JSON strict failure with explanations',
    flags: ['--json', '--strict', '--explain'],
    status: 1,
    outputStart: /^\{/,
    error: '',
  },
  {
    name: 'GCC strict failure',
    flags: ['--strict'],
    status: 1,
    outputStart: /^<stdin>:2:1: L11 warn /,
    error: '<stdin>: 4096 warnings\n',
  },
  {
    name: 'GCC explanations on success',
    flags: ['--explain'],
    status: 0,
    outputStart: /^<stdin>:2: explain: framing block:/,
    error: '',
  },
];

for (const spec of STREAM_CASES) {
  test(`feynman-lint output streams: drains complete ${spec.name} output through a pipe`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-lint-streams-'));
    t.after(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const args = [cli, ...spec.flags, '-'];
    const expected = await captureRedirectedOutput(dir, args, spec);
    const piped = spawnSync(process.execPath, args, { input, maxBuffer: 8 * 1024 * 1024 });
    assert.ifError(piped.error);
    assert.equal(piped.status, spec.status);
    assert.equal(piped.stderr.toString('utf8'), spec.error);
    assert.ok(
      piped.stdout.equals(expected),
      `pipe captured ${String(piped.stdout.length)} bytes, file captured ${String(expected.length)}`,
    );
    if (spec.flags.includes('--json'))
      assertJsonStreamReport(piped.stdout, spec.flags, spec.status);
  });
}
