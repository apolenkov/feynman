// feynman-highlight maintenance script.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, mock } from 'node:test';

import { type CommandResult } from '../scripts/feynman-bump.ts';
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

const MARKER = '**bold** keys; ▲▼ priority; ✓✗ status.';

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-maintenance-'));
}

function noOpLog(_message: string): void {
  return undefined;
}

function commandResult(stdout = ''): CommandResult {
  return { status: 0, stdout, stderr: '', error: undefined, signal: null };
}

describe('feynman-highlight', () => {
  it('parses frozen arguments and applies and reverts every contract marker', () => {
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

  it('rejects an unknown highlight option before reading or writing the contract', () => {
    const root = tempRoot();
    const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
    const original = '<contract>\ntext\n</contract>\n';
    const errorMock = mock.method(console, 'error', () => undefined);
    try {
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
    } finally {
      errorMock.mock.restore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('writes valid highlight changes once and keeps dry-runs and repeats write-free', () => {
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
    assert.equal(text, original);
    assert.deepEqual(writes, [highlighted, original]);
    assert.equal(testRuns, 2);
  });

  it('permits reverting oversized input only when the resulting contract fits the budget', () => {
    const root = tempRoot();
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
    try {
      fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
      assert.equal(Buffer.byteLength(fitting), 4480);
      fs.writeFileSync(rulesPath, fitting);
      assert.throws(() => {
        executeHighlight({ dryRun: false, operation: 'apply' }, environment);
      }, /exceeds budget 4480/);
      assert.equal(fs.readFileSync(rulesPath, 'utf8'), fitting);

      fs.writeFileSync(rulesPath, `x${highlighted}`);
      assert.throws(() => {
        executeHighlight({ dryRun: false, operation: 'revert' }, environment);
      }, /size 4481 exceeds budget 4480/);
      assert.equal(fs.readFileSync(rulesPath, 'utf8'), `x${highlighted}`);

      fs.writeFileSync(rulesPath, highlighted);
      assert.equal(highlightExitCode(['--revert', '--dry-run'], environment), 0);
      assert.equal(fs.readFileSync(rulesPath, 'utf8'), highlighted);
      assert.equal(testRuns, 0);
      assert.equal(highlightExitCode(['--revert'], environment), 0);
      assert.equal(highlightExitCode(['--revert'], environment), 0);
      assert.equal(fs.readFileSync(rulesPath, 'utf8'), fitting);
      assert.equal(testRuns, 1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('restores the exact original bytes when post-write tests fail', () => {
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

  it('reports restoration failure and keeps dry-run write-free', () => {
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

  it('handles unchanged, successful and over-budget boundaries', () => {
    const logs: string[] = [];
    const unchanged: HighlightEnvironment = {
      root: '/tmp/highlight-test',
      readFile: () => `<contract>\n${MARKER}\n</contract>\n`,
      writeFile: () => assert.fail('unchanged content was written'),
      runTests: () => assert.fail('tests ran for unchanged content'),
      log: (message) => {
        logs.push(message);
      },
    };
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

  it('uses the filesystem adapter with an injected test runner and reports main failures', () => {
    const root = tempRoot();
    const rulesPath = path.join(root, 'rules', 'feynman-contract.md');
    fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
    fs.writeFileSync(rulesPath, '<contract>\ntext\n</contract>\n');
    const logMock = mock.method(console, 'log', () => undefined);
    const errorMock = mock.method(console, 'error', () => undefined);
    try {
      executeHighlight(
        { dryRun: false, operation: 'apply' },
        createHighlightEnvironment(root, () => commandResult()),
      );
      assert.match(fs.readFileSync(rulesPath, 'utf8'), /\*\*bold\*\*/);
      fs.writeFileSync(rulesPath, '<contract>\ntext\n</contract>\n');
      assert.throws(() => {
        executeHighlight(
          { dryRun: false, operation: 'apply' },
          createHighlightEnvironment(root, () => ({
            ...commandResult(),
            error: new Error('npm executable missing'),
          })),
        );
      }, /npm executable missing/);
      assert.equal(fs.readFileSync(rulesPath, 'utf8'), '<contract>\ntext\n</contract>\n');
      assert.throws(() => {
        executeHighlight(
          { dryRun: false, operation: 'apply' },
          createHighlightEnvironment(root, () => ({
            ...commandResult(),
            signal: 'SIGTERM',
          })),
        );
      }, /terminated by signal SIGTERM/);
      assert.equal(fs.readFileSync(rulesPath, 'utf8'), '<contract>\ntext\n</contract>\n');
      assert.equal(
        highlightExitCode([], {
          ...createHighlightEnvironment(root, () => commandResult()),
          readFile: () => {
            throw new Error('read failed');
          },
        }),
        1,
      );
      const previousExitCode = process.exitCode;
      try {
        highlightMain(['--dry-run'], {
          ...createHighlightEnvironment(root, () => commandResult()),
          readFile: () => `<contract>\n${MARKER}\n</contract>\n`,
        });
        assert.equal(process.exitCode, 0);
      } finally {
        process.exitCode = previousExitCode;
      }
    } finally {
      logMock.mock.restore();
      errorMock.mock.restore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('preserves a real missing test-command error at the spawn boundary', () => {
    const result = runSystemTestCommand(
      'feynman-test-command-that-does-not-exist',
      [],
      process.cwd(),
    );
    assert.equal(result.status, null);
    assert.ok(result.error instanceof Error);
    assert.equal(result.signal, null);
  });
});
