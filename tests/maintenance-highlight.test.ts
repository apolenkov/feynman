// feynman-highlight maintenance script.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  applyHighlight,
  createHighlightEnvironment,
  executeHighlight,
  type HighlightEnvironment,
  highlightExitCode,
  highlightMain,
  parseHighlightArguments,
  revertHighlight,
  runSystemTestCommand,
} from '../scripts/feynman-highlight.ts';
import { commandResult } from './helpers/bump-fixture.ts';
import { withSavedExitCode } from './helpers/test-utils.ts';

const MARKER = '**bold** keys; ▲▼ priority; ✓✗ status.';

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-maintenance-'));
}

function noOpLog(): void {
  return undefined;
}

test('feynman-highlight: parses frozen arguments and applies and reverts every contract marker', () => {
  const argv = Object.freeze(['ignored', '--dry-run', '--revert', '--revert']);
  assert.deepEqual(parseHighlightArguments(argv), { dryRun: true, operation: 'revert' });
  assert.deepEqual(argv, ['ignored', '--dry-run', '--revert', '--revert']);

  const original = '<contract>one\n</contract>\n<contract>two\n</contract>\n';
  const applied = applyHighlight(original);
  assert.equal(applied.added, 2);
  assert.equal(
    applied.text.match(new RegExp(MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))?.length,
    2,
  );
  assert.deepEqual(revertHighlight(applied.text), {
    text: original,
    added: -2,
    note: 'removed 2 marker lines',
  });
  assert.equal(applyHighlight(applied.text).text, applied.text);
});

test('feynman-highlight: rejects an unknown highlight option before reading or writing the contract', (t) => {
  const root = tempRoot();
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
  const original = '<contract>\ntext\n</contract>\n';
  const errorMock = t.mock.method(console, 'error', () => undefined);
  fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
  fs.writeFileSync(rulesPath, original);
  const reads: string[] = [];
  const base = createHighlightEnvironment(root, () => commandResult());
  const environment: HighlightEnvironment = {
    ...base,
    readFile: (filePath) => {
      reads.push(filePath);
      return base.readFile(filePath);
    },
    log: noOpLog,
  };
  for (const option of ['--dryrun', '-n']) {
    assert.equal(highlightExitCode([option], environment), 1);
    assert.deepEqual(errorMock.mock.calls.at(-1)?.arguments, [
      'error:',
      `unknown option: ${option}`,
    ]);
    assert.equal(fs.readFileSync(rulesPath, 'utf8'), original);
  }
  assert.deepEqual(reads, []);
});

test('feynman-highlight: writes valid highlight changes once and keeps dry-runs and repeats write-free', () => {
  let text = '<contract>\ntext\n</contract>\n';
  const writes: string[] = [];
  let testRuns = 0;
  const environment: HighlightEnvironment = {
    root: '/tmp/highlight-test',
    readFile: () => text,
    writeFile: (_filePath, contents) => {
      text = contents;
      writes.push(contents);
    },
    runTests: () => {
      testRuns++;
    },
    log: noOpLog,
  };
  const original = text;
  const highlighted = `<contract>\ntext\n${MARKER}\n</contract>\n`;
  assert.equal(highlightExitCode(['--dry-run'], environment), 0);
  assert.equal(text, original);
  assert.equal(highlightExitCode([], environment), 0);
  assert.equal(highlightExitCode([], environment), 0);
  assert.equal(text, highlighted);
  assert.equal(highlightExitCode(['--revert', '--dry-run'], environment), 0);
  assert.equal(text, highlighted);
  assert.equal(highlightExitCode(['--revert'], environment), 0);
  assert.equal(highlightExitCode(['--revert'], environment), 0);
  assert.deepEqual([text, writes, testRuns], [original, [highlighted, original], 2]);
});

function assertOversizedApplyAndRevertRejected(
  rulesPath: string,
  contents: Readonly<{ fitting: string; highlighted: string }>,
  environment: HighlightEnvironment,
): void {
  fs.writeFileSync(rulesPath, contents.fitting);
  assert.throws(() => {
    executeHighlight({ dryRun: false, operation: 'apply' }, environment);
  }, /exceeds budget 4480/);
  assert.equal(fs.readFileSync(rulesPath, 'utf8'), contents.fitting);
  fs.writeFileSync(rulesPath, `x${contents.highlighted}`);
  assert.throws(() => {
    executeHighlight({ dryRun: false, operation: 'revert' }, environment);
  }, /size 4481 exceeds budget 4480/);
  assert.equal(fs.readFileSync(rulesPath, 'utf8'), `x${contents.highlighted}`);
}

test('feynman-highlight: permits reverting oversized input only when the resulting contract fits the budget', (t) => {
  const root = tempRoot();
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
  const fitting = `<contract>\n${'x'.repeat(4456)}\n</contract>\n`;
  const highlighted = `<contract>\n${'x'.repeat(4456)}\n${MARKER}\n</contract>\n`;
  let testRuns = 0;
  const environment = {
    ...createHighlightEnvironment(root, () => {
      testRuns++;
      return commandResult();
    }),
    log: noOpLog,
  };
  fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
  assert.equal(Buffer.byteLength(fitting), 4480);
  assertOversizedApplyAndRevertRejected(rulesPath, { fitting, highlighted }, environment);
  fs.writeFileSync(rulesPath, highlighted);
  assert.equal(highlightExitCode(['--revert', '--dry-run'], environment), 0);
  assert.equal(fs.readFileSync(rulesPath, 'utf8'), highlighted);
  assert.equal(testRuns, 0);
  assert.equal(highlightExitCode(['--revert'], environment), 0);
  assert.equal(highlightExitCode(['--revert'], environment), 0);
  assert.equal(fs.readFileSync(rulesPath, 'utf8'), fitting);
  assert.equal(testRuns, 1);
});

test('feynman-highlight: restores the exact original bytes when post-write tests fail', () => {
  const root = tempRoot();
  const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
  fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
  fs.writeFileSync(rulesPath, '<contract>\noriginal ü\n</contract>\n');
  const before = fs.readFileSync(rulesPath);
  const environment: HighlightEnvironment = {
    root,
    readFile: (filePath) => fs.readFileSync(filePath, 'utf8'),
    writeFile: (filePath, contents) => {
      fs.writeFileSync(filePath, contents);
    },
    runTests: () => {
      throw new Error('simulated test failure');
    },
    log: noOpLog,
  };
  try {
    assert.throws(() => {
      executeHighlight({ dryRun: false, operation: 'apply' }, environment);
    }, /simulated test failure/);
    assert.deepEqual(fs.readFileSync(rulesPath), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('feynman-highlight: reports restoration failure and keeps dry-run write-free', () => {
  const writes: string[] = [];
  const failingRestore: HighlightEnvironment = {
    root: '/tmp/highlight-test',
    readFile: () => '<contract>\ntext\n</contract>\n',
    writeFile: (_filePath, contents) => {
      writes.push(contents);
      if (writes.length === 2) throw new Error('disk unavailable');
    },
    runTests: () => {
      throw new Error('tests failed');
    },
    log: noOpLog,
  };
  assert.throws(() => {
    executeHighlight({ dryRun: false, operation: 'apply' }, failingRestore);
  }, /tests failed; failed to restore .*disk unavailable/);

  const dryRun = { ...failingRestore, writeFile: () => assert.fail('dry-run wrote a file') };
  assert.equal(highlightExitCode(['--dry-run'], dryRun), 0);
});

function unchangedHighlightEnv(logs: string[]): HighlightEnvironment {
  return {
    root: '/tmp/highlight-test',
    readFile: () => `<contract>\n${MARKER}\n</contract>\n`,
    writeFile: () => assert.fail('unchanged content was written'),
    runTests: () => assert.fail('tests ran for unchanged content'),
    log: (message) => {
      logs.push(message);
    },
  };
}

test('feynman-highlight: handles unchanged, successful and over-budget boundaries', () => {
  const logs: string[] = [];
  const unchanged = unchangedHighlightEnv(logs);
  executeHighlight({ dryRun: false, operation: 'apply' }, unchanged);
  assert.ok(logs.includes('no changes needed'));
  let testsRan = false;
  executeHighlight(
    { dryRun: false, operation: 'apply' },
    {
      ...unchanged,
      readFile: () => '<contract>\ntext\n</contract>\n',
      writeFile: noOpLog,
      runTests: () => {
        testsRan = true;
      },
    },
  );
  assert.equal(testsRan, true);
  assert.throws(() => {
    executeHighlight(
      { dryRun: false, operation: 'apply' },
      { ...unchanged, readFile: () => 'x'.repeat(4481) },
    );
  }, /exceeds budget/);
});

function assertHighlightRunnerFailure(
  root: string,
  runnerResult: Partial<ReturnType<typeof commandResult>>,
  expected: RegExp,
): void {
  const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
  fs.writeFileSync(rulesPath, '<contract>\ntext\n</contract>\n');
  assert.throws(() => {
    executeHighlight(
      { dryRun: false, operation: 'apply' },
      createHighlightEnvironment(root, () => ({ ...commandResult(), ...runnerResult })),
    );
  }, expected);
  assert.equal(fs.readFileSync(rulesPath, 'utf8'), '<contract>\ntext\n</contract>\n');
}

function assertHighlightMainAndReadError(env: HighlightEnvironment): void {
  const failingRead = (): never => {
    throw new Error('read failed');
  };
  assert.equal(highlightExitCode([], { ...env, readFile: failingRead }), 1);
  withSavedExitCode(() => {
    highlightMain(['--dry-run'], {
      ...env,
      readFile: () => `<contract>\n${MARKER}\n</contract>\n`,
    });
    assert.equal(process.exitCode, 0);
  });
}

test('feynman-highlight: uses the filesystem adapter with an injected test runner and reports main failures', (t) => {
  const root = tempRoot();
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
  fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
  fs.writeFileSync(rulesPath, '<contract>\ntext\n</contract>\n');
  t.mock.method(console, 'log', () => undefined);
  t.mock.method(console, 'error', () => undefined);
  const env = createHighlightEnvironment(root, () => commandResult());
  executeHighlight({ dryRun: false, operation: 'apply' }, env);
  assert.match(fs.readFileSync(rulesPath, 'utf8'), /\*\*bold\*\*/);
  assertHighlightRunnerFailure(
    root,
    { error: new Error('npm executable missing') },
    /npm executable missing/,
  );
  assertHighlightRunnerFailure(root, { signal: 'SIGTERM' }, /terminated by signal SIGTERM/);
  assertHighlightMainAndReadError(env);
});

test('feynman-highlight: preserves a real missing test-command error at the spawn boundary', () => {
  const result = runSystemTestCommand(
    'feynman-test-command-that-does-not-exist',
    [],
    process.cwd(),
  );
  assert.equal(result.status, null);
  assert.ok(result.error instanceof Error);
  assert.equal(result.signal, null);
});
