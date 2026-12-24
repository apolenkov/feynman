import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  checkReproducibility,
  type ReproducibilityCommandResult,
  type ReproducibilityRunner,
  runReproducibilityCommand,
} from '../../../scripts/checks/reproducibility.ts';
import { withGitFixtureEnvironment } from '../../helpers/git-environment.ts';
import { assertCommandAdapterContract } from '../../helpers/test-utils.ts';

interface Fixture {
  readonly root: string;
  readonly dispose: () => void;
}

function fixture(): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-repro-test-'));
  fs.mkdirSync(path.join(root, 'scripts/release'), { recursive: true });
  fs.writeFileSync(path.join(root, 'source.txt'), 'stable');
  fs.writeFileSync(path.join(root, 'scripts/release/build-package.ts'), 'synthetic');
  return {
    root,
    dispose: () => {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

const result = (status = 0, stderr = ''): ReproducibilityCommandResult => ({
  status,
  signal: null,
  stdout: '',
  stderr,
});

function runner(build: (attempt: number) => ReproducibilityCommandResult): ReproducibilityRunner {
  let attempt = 0;
  return (command) => {
    if (command === 'git')
      return { ...result(), stdout: 'source.txt\0scripts/release/build-package.ts\0' };
    attempt++;
    return build(attempt);
  };
}

function retain(root: string, bytes: string, pointer = 'dist/package.tgz'): void {
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist/TARBALL.txt'), `${pointer}\n`);
  if (pointer === 'dist/package.tgz') fs.writeFileSync(path.join(root, pointer), bytes);
}

test('reproducibility check: real command adapter inherits omitted env and preserves ENOENT details', () => {
  const inherited = runReproducibilityCommand(
    process.execPath,
    ['-e', 'process.stdout.write(process.env.PATH ?? "")'],
    { cwd: process.cwd() },
  );
  const unavailable = runReproducibilityCommand('feynman-command-that-does-not-exist', [], {
    cwd: process.cwd(),
  });
  assertCommandAdapterContract(inherited, unavailable);
});

test('reproducibility check: preserves the real git diagnostic outside a repository', () => {
  withGitFixtureEnvironment(() => {
    const fx = fixture();
    try {
      assert.throws(
        () => checkReproducibility({ root: fx.root }),
        /Cannot enumerate repository source inputs:[\s\S]*not a git repository/i,
      );
    } finally {
      fx.dispose();
    }
  });
});

test('reproducibility check: preserves a signal-only source enumeration failure', () => {
  const fx = fixture();
  const signalled: ReproducibilityRunner = () => ({
    status: null,
    signal: 'SIGTERM',
    stdout: '',
    stderr: '',
  });
  try {
    assert.throws(
      () => checkReproducibility({ root: fx.root, runCommand: signalled }),
      /Cannot enumerate repository source inputs:\nterminated by signal: SIGTERM/,
    );
  } finally {
    fx.dispose();
  }
});

test('reproducibility check: accepts two byte-identical simulated builds and retains the tested package', () => {
  const fx = fixture();
  try {
    const output = checkReproducibility({
      root: fx.root,
      runCommand: runner(() => {
        retain(fx.root, 'same');
        return result();
      }),
    });
    assert.match(output, /^reproducible dist\/package\.tgz SHA256 /);
    assert.equal(fs.readFileSync(path.join(fx.root, 'dist/package.tgz'), 'utf8'), 'same');
  } finally {
    fx.dispose();
  }
});

test('reproducibility check: hashes missing, dangling and ENOTDIR entries as the same deletion', (test) => {
  const fx = fixture();
  test.after(fx.dispose);
  // git still lists scripts/release/build-package.ts through all three snapshots.
  const parent = path.join(fx.root, 'scripts/release');
  const child = path.join(parent, 'build-package.ts');
  fs.unlinkSync(child);
  const output = checkReproducibility({
    root: fx.root,
    runCommand: runner((attempt) => {
      if (attempt === 1) fs.symlinkSync('missing', child);
      else {
        fs.rmSync(parent, { recursive: true });
        fs.writeFileSync(parent, 'file');
      }
      retain(fx.root, 'same');
      return result();
    }),
  });
  assert.match(output, /^reproducible dist\/package\.tgz SHA256 /);
});

test('reproducibility check: rejects a tracked symlink to an existing file with the source diagnostic', (test) => {
  const fx = fixture();
  test.after(fx.dispose);
  const source = path.join(fx.root, 'source.txt');
  fs.unlinkSync(source);
  fs.symlinkSync('scripts/release/build-package.ts', source);
  assert.throws(
    () => checkReproducibility({ root: fx.root, runCommand: runner(() => result()) }),
    /unsupported source entry: source\.txt/,
  );
});

function assertReproThrows(
  runBuild: (root: string) => ReproducibilityCommandResult,
  pattern: RegExp,
): void {
  const fx = fixture();
  try {
    assert.throws(
      () => checkReproducibility({ root: fx.root, runCommand: runner(() => runBuild(fx.root)) }),
      pattern,
    );
  } finally {
    fx.dispose();
  }
}

test('reproducibility check: detects source drift after the first build', () => {
  assertReproThrows((root) => {
    retain(root, 'same');
    fs.writeFileSync(path.join(root, 'source.txt'), 'drift');
    return result();
  }, /source or lockfile changed during the first build/);
});

test('reproducibility check: preserves child-process failure diagnostics', () => {
  assertReproThrows(
    () => result(9, 'compiler failed'),
    /first build failed \(exit 9\):\ncompiler failed/,
  );
});

test('reproducibility check: rejects a tarball pointer that escapes dist', () => {
  assertReproThrows((root) => {
    retain(root, 'unused', 'outside.tgz');
    return result();
  }, /points outside dist/);
});

test('reproducibility check: rejects unequal bytes from isolated simulated builds', () => {
  const fx = fixture();
  try {
    assert.throws(
      () =>
        checkReproducibility({
          root: fx.root,
          runCommand: runner((attempt) => {
            retain(fx.root, attempt === 1 ? 'first' : 'second');
            return result();
          }),
        }),
      /package bytes differ/,
    );
  } finally {
    fx.dispose();
  }
});
