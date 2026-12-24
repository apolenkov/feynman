// feynman-bump release script.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';

import {
  type BumpEnvironment,
  bumpExitCode,
  bumpMain,
  bumpSemver,
  createBumpEnvironment,
  executeBump,
  parseBumpArguments,
  readManifestVersion,
  resolveTarget,
  runSystemCommand,
  updateManifestVersion,
  updatePackageLock,
} from '../../scripts/release/version-bump.ts';
import {
  assertReleaseBytes,
  bumpEnvironment,
  commandResult,
  RELEASE_OPTIONS,
  RELEASE_PATHS,
  releaseBytes,
  writeBumpFixtures,
} from '../helpers/bump-fixture.ts';
import { gitFixtureEnvironment } from '../helpers/git-environment.ts';
import { withSavedExitCode } from '../helpers/test-utils.ts';

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-bump-maintenance-'));
}

function noOpLog(): void {
  return undefined;
}

test('feynman-bump: parses immutable options and enforces explicit action dependencies', () => {
  const argv = Object.freeze(['patch', 'ignored', '--commit', '--commit']);
  assert.deepEqual(parseBumpArguments(argv), {
    kind: 'run',
    versionRequest: 'patch',
    dryRun: false,
    commit: true,
    tag: false,
    push: false,
  });
  assert.deepEqual(argv, ['patch', 'ignored', '--commit', '--commit']);
  assert.equal(parseBumpArguments(['patch', '--tag']).kind, 'error');
  assert.equal(parseBumpArguments(['patch', '--commit', '--push']).kind, 'error');
  assert.equal(parseBumpArguments(['patch', '--dry-run', '--commit']).kind, 'error');
  assert.equal(parseBumpArguments(['patch', '--unknown']).kind, 'error');
  assert.equal(bumpExitCode(['--push']), 2);
});

test('feynman-bump: resolves patch, minor, major and explicit versions without mutable segments', () => {
  assert.equal(bumpSemver('1.2.3', 'patch'), '1.2.4');
  assert.equal(bumpSemver('1.2.3', 'minor'), '1.3.0');
  assert.equal(bumpSemver('1.2.3', 'major'), '2.0.0');
  assert.equal(resolveTarget('4.5.6', '1.2.3'), '4.5.6');
  assert.throws(() => bumpSemver('v1', 'patch'), /unparseable version/);
  assert.throws(() => resolveTarget('next', '1.2.3'), /bad version arg/);
});

test('feynman-bump: immutably updates package-lock root versions and preserves foreign data', () => {
  const updated = updatePackageLock(
    '{"version":"1.0.0","packages":{"":{"version":"1.0.0","foreign":7},"x":{"value":2}},"foreign":true}',
    '2.0.0',
  );
  const parsed: unknown = JSON.parse(updated);
  assert.deepEqual(parsed, {
    version: '2.0.0',
    packages: { '': { version: '2.0.0', foreign: 7 }, x: { value: 2 } },
    foreign: true,
  });
  assert.throws(() => updatePackageLock('{"version":"1.0.0"}', '2.0.0'), /root package/);
  assert.throws(
    () => updatePackageLock('{"version":"1.0.0","packages":{"":{}}}', '2.0.0'),
    /root package/,
  );
  assert.equal(
    updateManifestVersion('{"version":"1.0.0","foreign":true}', '2.0.0', 'x.json'),
    '{"version": "2.0.0","foreign":true}',
  );
  assert.throws(() => updateManifestVersion('{}', '2.0.0', 'x.json'), /no version field/);
  assert.throws(() => readManifestVersion('{}', 'x.json'), /Invalid version manifest/);
});

interface ReleaseModeSpec {
  readonly mode: string;
  readonly commit: boolean;
  readonly tag: boolean;
  readonly push: boolean;
  readonly gitActionCount: number;
}

function initBumpGitRepos(scratch: string, env: Readonly<NodeJS.ProcessEnv>) {
  const root = path.join(scratch, 'checkout');
  const remote = path.join(scratch, 'origin.git');
  const git = (args: readonly string[], cwd = root): Buffer =>
    execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  const ref = (name: string, cwd = root): string => git(['rev-parse', name], cwd).toString().trim();
  fs.mkdirSync(root);
  writeBumpFixtures(root);
  git(['init', '--initial-branch=main']);
  git(['config', 'user.name', 'Feynman Test']);
  git(['config', 'user.email', 'feynman-test@example.invalid']);
  git(['add', '.']);
  git(['commit', '-m', 'Initial release fixtures']);
  git(['init', '--bare', remote]);
  git(['remote', 'add', 'origin', remote]);
  git(['push', 'origin', 'main']);
  return { root, remote, git, ref, initialCommit: ref('HEAD') };
}

function createRepoBumpRunner(
  repos: ReturnType<typeof initBumpGitRepos>,
  changelog: string,
  state: Readonly<{ commands: string[]; setPrepared: (bytes: Map<string, Buffer>) => void }>,
): BumpEnvironment['run'] {
  return (command, args) => {
    state.commands.push([command, ...args].join(' '));
    if (command === 'git') return commandResult(repos.git(args).toString());
    assert.equal(command, 'npm');
    if (args.at(-1) === 'changelog') {
      fs.writeFileSync(path.join(repos.root, 'CHANGELOG.md'), changelog);
    } else {
      assert.equal(args.at(-1), 'ci');
      state.setPrepared(releaseBytes(repos.root));
    }
    return commandResult();
  };
}

function runBumpModeInRepo(
  repos: ReturnType<typeof initBumpGitRepos>,
  spec: ReleaseModeSpec,
  changelog: string,
) {
  const commands: string[] = [];
  const logs: string[] = [];
  const writes: string[] = [];
  const base = createBumpEnvironment(repos.root);
  let prepared = releaseBytes(repos.root);
  const setPrepared = (bytes: Map<string, Buffer>): void => {
    prepared = bytes;
  };
  const run = createRepoBumpRunner(repos, changelog, { commands, setPrepared });
  const env: BumpEnvironment = {
    ...base,
    log: (message) => {
      logs.push(message);
    },
    writeFile: (relativePath, contents) => {
      writes.push(relativePath);
      base.writeFile(relativePath, contents);
    },
    run,
  };
  executeBump({ ...RELEASE_OPTIONS, commit: spec.commit, tag: spec.tag, push: spec.push }, env);
  return { commands, logs, writes, prepared };
}

const ALL_RELEASE_GIT_ACTIONS = [
  'git add package.json plugins/feynman/.codex-plugin/plugin.json package-lock.json CHANGELOG.md',
  'git commit -m chore(release): v1.3.0',
  'git rev-parse --short HEAD',
  'git tag -a v1.3.0 -m v1.3.0',
  'git push origin main',
  'git push origin v1.3.0',
];

function expectedBumpCommands(spec: ReleaseModeSpec): string[] {
  return [
    'git status --porcelain',
    ...(spec.tag ? ['git rev-parse --abbrev-ref HEAD'] : []),
    'npm run --silent changelog',
    'npm run --silent ci',
    ...ALL_RELEASE_GIT_ACTIONS.slice(0, spec.gitActionCount),
  ];
}

function assertPreContinuationState(
  repos: ReturnType<typeof initBumpGitRepos>,
  spec: ReleaseModeSpec,
  run: ReturnType<typeof runBumpModeInRepo> & Readonly<{ changelog: string }>,
): { commitBefore: string; tagBefore: string | null } {
  assert.deepEqual(run.writes, RELEASE_PATHS.slice(0, 3));
  assert.deepEqual(run.commands, expectedBumpCommands(spec));
  for (const manifest of RELEASE_PATHS.slice(0, 3)) {
    assert.equal(
      readManifestVersion(fs.readFileSync(path.join(repos.root, manifest), 'utf8'), manifest),
      '1.3.0',
    );
  }
  assert.equal(run.prepared.get('CHANGELOG.md')?.toString(), run.changelog);
  assertReleaseBytes(repos.root, run.prepared);
  const commitBefore = repos.ref('HEAD');
  assert.equal(commitBefore !== repos.initialCommit, spec.commit);
  assert.equal(repos.git(['tag', '--list']).toString().trim(), spec.tag ? 'v1.3.0' : '');
  const tagBefore = spec.tag ? repos.ref('refs/tags/v1.3.0') : null;
  assert.equal(
    repos.ref('refs/heads/main', repos.remote),
    spec.push ? commitBefore : repos.initialCommit,
  );
  assert.equal(
    repos.git(['tag', '--list'], repos.remote).toString().trim(),
    spec.push ? 'v1.3.0' : '',
  );
  return { commitBefore, tagBefore };
}

function runPrintedGitSteps(
  logs: readonly string[],
  root: string,
  env: Readonly<NodeJS.ProcessEnv>,
): void {
  const next = logs.indexOf('\ndone. next:');
  assert.ok(next >= 0, 'release reports the remaining steps');
  for (const line of logs.slice(next + 1).map((message) => message.trim())) {
    if (line.startsWith('git '))
      execFileSync('/bin/sh', ['-ec', line], { cwd: root, env, stdio: 'pipe' });
  }
}

function assertFinalReleaseState(
  repos: ReturnType<typeof initBumpGitRepos>,
  spec: ReleaseModeSpec,
  state: Readonly<{
    prepared: Map<string, Buffer>;
    commitBefore: string;
    tagBefore: string | null;
  }>,
): void {
  const releaseTag = 'refs/tags/v1.3.0';
  const releaseCommit = repos.ref('HEAD');
  assert.equal(repos.ref('HEAD^'), repos.initialCommit, 'exactly one release commit');
  if (spec.commit) assert.equal(releaseCommit, state.commitBefore);
  for (const releasePath of RELEASE_PATHS) {
    assert.deepEqual(
      repos.git(['show', `${releaseCommit}:${releasePath}`]),
      state.prepared.get(releasePath),
    );
  }
  assertReleaseBytes(repos.root, state.prepared);
  assert.equal(repos.git(['status', '--porcelain']).toString(), '');
  assert.equal(repos.git(['cat-file', '-t', releaseTag]).toString().trim(), 'tag');
  assert.equal(repos.ref(`${releaseTag}^{commit}`), releaseCommit);
  if (state.tagBefore !== null) assert.equal(repos.ref(releaseTag), state.tagBefore);
  assert.equal(repos.ref('refs/heads/main', repos.remote), releaseCommit);
  assert.equal(repos.ref(releaseTag, repos.remote), repos.ref(releaseTag));
}

const RELEASE_MODE_SPECS: readonly ReleaseModeSpec[] = [
  { mode: 'preparation only', commit: false, tag: false, push: false, gitActionCount: 0 },
  { mode: 'commit only', commit: true, tag: false, push: false, gitActionCount: 3 },
  { mode: 'commit and tag', commit: true, tag: true, push: false, gitActionCount: 4 },
  { mode: 'full push', commit: true, tag: true, push: true, gitActionCount: 6 },
];

for (const spec of RELEASE_MODE_SPECS) {
  test(`feynman-bump: finishes the same release using the printed commands after ${spec.mode}`, (t) => {
    const scratch = tempRoot();
    t.after(() => {
      fs.rmSync(scratch, { recursive: true, force: true });
    });
    const env = gitFixtureEnvironment();
    const repos = initBumpGitRepos(scratch, env);
    const changelog = '# Changelog\n\n## [1.3.0]\n';
    const run = runBumpModeInRepo(repos, spec, changelog);
    const { commitBefore, tagBefore } = assertPreContinuationState(repos, spec, {
      ...run,
      changelog,
    });
    runPrintedGitSteps(run.logs, repos.root, env);
    assertFinalReleaseState(repos, spec, { prepared: run.prepared, commitBefore, tagBefore });
    assert.equal(repos.ref('HEAD^'), repos.initialCommit);
  });
}

test('feynman-bump: stops on preflight failure before reading or writing manifests', () => {
  const environment: BumpEnvironment = {
    readFile: () => assert.fail('read after failed preflight'),
    writeFile: () => assert.fail('write after failed preflight'),
    run: () => commandResult(' M package.json\n'),
    log: noOpLog,
    writeError: noOpLog,
  };
  assert.throws(() => {
    executeBump({ ...RELEASE_OPTIONS, commit: false, tag: false, push: false }, environment);
  }, /working tree dirty/);
});

test('feynman-bump: keeps dry-run write-free and rejects non-main release actions', () => {
  const root = tempRoot();
  try {
    writeBumpFixtures(root);
    const commands: string[] = [];
    executeBump(
      { ...RELEASE_OPTIONS, dryRun: true, commit: false, tag: false, push: false },
      bumpEnvironment(root, commands),
    );
    assert.deepEqual(commands, ['git status --porcelain']);
    assert.equal(
      readManifestVersion(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), 'package.json'),
      '1.2.3',
    );

    const nonMain = {
      ...bumpEnvironment(root, []),
      run: (_command: string, args: readonly string[]) =>
        args.includes('--abbrev-ref') ? commandResult('feature\n') : commandResult(),
    };
    assert.throws(() => {
      executeBump(RELEASE_OPTIONS, nonMain);
    }, /not on main/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function assertCiGateFailureRestores(root: string, errors: string[]): void {
  writeBumpFixtures(root);
  const before = releaseBytes(root);
  const failedGate: BumpEnvironment = {
    ...bumpEnvironment(root, []),
    run: (command: string, args: readonly string[]) => {
      if (command === 'npm' && args.at(-1) === 'changelog') {
        fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# generated\n');
      }
      return command === 'npm' && args.at(-1) === 'ci'
        ? { status: 0, stdout: 'ci failed', stderr: '', error: undefined, signal: 'SIGABRT' }
        : commandResult();
    },
    writeError: (message: string) => {
      errors.push(message);
    },
  };
  assert.throws(() => {
    executeBump({ ...RELEASE_OPTIONS, commit: false, tag: false, push: false }, failedGate);
  }, /full CI failed.*terminated by signal SIGABRT/);
  assert.equal(errors.at(-1), 'ci failed');
  assertReleaseBytes(root, before);
}

test('feynman-bump: surfaces runner and release-gate failures with diagnostics', (t) => {
  const errors: string[] = [];
  const failedGit: BumpEnvironment = {
    readFile: () => assert.fail('read after git failure'),
    writeFile: () => assert.fail('write after git failure'),
    run: () => ({
      status: 0,
      stdout: 'git output',
      stderr: 'git error',
      error: new Error('spawn failed'),
      signal: null,
    }),
    log: noOpLog,
    writeError: (message) => {
      errors.push(message);
    },
  };
  assert.throws(() => {
    executeBump({ ...RELEASE_OPTIONS, commit: false, tag: false, push: false }, failedGit);
  }, /spawn failed/);
  assert.deepEqual(errors, ['git error']);
  const root = tempRoot();
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  assertCiGateFailureRestores(root, errors);
});

test('feynman-bump: restores every release file when changelog generation fails after mutating it', () => {
  const root = tempRoot();
  try {
    writeBumpFixtures(root);
    const before = releaseBytes(root);
    const commands: string[] = [];
    const base = bumpEnvironment(root, commands);
    const environment: BumpEnvironment = {
      ...base,
      run: (command, args) => {
        const result = base.run(command, args);
        if (command === 'npm' && args.at(-1) === 'changelog') {
          fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# partial generated changelog\n');
          return { ...commandResult(), status: 1, stderr: 'changelog failed' };
        }
        return result;
      },
    };
    assert.throws(() => {
      executeBump({ ...RELEASE_OPTIONS, commit: false, tag: false, push: false }, environment);
    }, /npm run changelog failed \(exit 1\)/);
    assertReleaseBytes(root, before);
    assert.deepEqual(commands, ['git status --porcelain', 'npm run --silent changelog']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('feynman-bump: validates every planned transform before the first release write', () => {
  const root = tempRoot();
  try {
    writeBumpFixtures(root);
    fs.writeFileSync(path.join(root, 'package-lock.json'), '{"version":"1.2.3"}\n');
    const before = releaseBytes(root);
    const writes: string[] = [];
    const base = bumpEnvironment(root, []);
    assert.throws(() => {
      executeBump(
        { ...RELEASE_OPTIONS, commit: false, tag: false, push: false },
        {
          ...base,
          writeFile: (relativePath, contents) => {
            writes.push(relativePath);
            base.writeFile(relativePath, contents);
          },
        },
      );
    }, /package-lock.json does not have a root package version/);
    assert.deepEqual(writes, []);
    assertReleaseBytes(root, before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('feynman-bump: restores exact bytes after a preparation write partially succeeds and throws', () => {
  const root = tempRoot();
  try {
    writeBumpFixtures(root);
    const before = releaseBytes(root);
    const base = bumpEnvironment(root, []);
    let failOnce = true;
    assert.throws(() => {
      executeBump(
        { ...RELEASE_OPTIONS, commit: false, tag: false, push: false },
        {
          ...base,
          writeFile: (relativePath, contents) => {
            base.writeFile(relativePath, contents);
            if (relativePath.endsWith('plugin.json') && failOnce) {
              failOnce = false;
              throw new Error('simulated partial write');
            }
          },
        },
      );
    }, /simulated partial write/);
    assertReleaseBytes(root, before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('feynman-bump: continues restoring all snapshots and reports restoration failures', (t) => {
  const root = tempRoot();
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  writeBumpFixtures(root);
  const base = bumpEnvironment(root, []);
  const writes: string[] = [];
  const counts = new Map<string, number>();
  assert.throws(() => {
    executeBump(
      { ...RELEASE_OPTIONS, commit: false, tag: false, push: false },
      {
        ...base,
        writeFile: (relativePath, contents) => {
          writes.push(relativePath);
          const count = (counts.get(relativePath) ?? 0) + 1;
          counts.set(relativePath, count);
          if (relativePath === 'package-lock.json' && count === 1)
            throw new Error('preparation write failed');
          if (relativePath.endsWith('plugin.json') && count === 2)
            throw new Error('restore denied');
          base.writeFile(relativePath, contents);
        },
      },
    );
  }, /preparation write failed; restoration failures: .*plugin\.json: restore denied/);
  assert.deepEqual(writes.slice(-RELEASE_PATHS.length), RELEASE_PATHS);
});

test('feynman-bump: preserves real spawn errors and treats a signal as failure even with status zero', () => {
  const missing = runSystemCommand('feynman-command-that-does-not-exist', [], process.cwd());
  assert.equal(missing.status, null);
  assert.ok(missing.error instanceof Error);

  const signaled: BumpEnvironment = {
    readFile: () => assert.fail('read after signaled preflight'),
    writeFile: () => assert.fail('write after signaled preflight'),
    run: () => ({
      status: 0,
      stdout: '',
      stderr: '',
      error: undefined,
      signal: 'SIGTERM',
    }),
    log: noOpLog,
    writeError: noOpLog,
  };
  assert.throws(() => {
    executeBump({ ...RELEASE_OPTIONS, commit: false, tag: false, push: false }, signaled);
  }, /terminated by signal SIGTERM/);
});

test('feynman-bump: uses the filesystem adapter with an injected runner and reports main failures', () => {
  const root = tempRoot();
  const logMock = mock.method(console, 'log', () => undefined);
  const errorMock = mock.method(console, 'error', () => undefined);
  try {
    writeBumpFixtures(root);
    const environment = createBumpEnvironment(root, () => commandResult());
    executeBump(
      { ...RELEASE_OPTIONS, dryRun: true, commit: false, tag: false, push: false },
      environment,
    );
    environment.writeFile('scratch', 'value');
    assert.equal(environment.readFile('scratch'), 'value');
    assert.equal(
      bumpExitCode(['patch'], {
        ...environment,
        run: () => commandResult(' M package.json\n'),
      }),
      1,
    );
    withSavedExitCode(() => {
      bumpMain(['--push'], environment);
      assert.equal(process.exitCode, 2);
    });
  } finally {
    logMock.mock.restore();
    errorMock.mock.restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
