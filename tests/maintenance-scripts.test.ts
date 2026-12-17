// feynman-bump release script.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, mock } from 'node:test';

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
} from '../scripts/feynman-bump.ts';
import {
  assertReleaseBytes,
  bumpEnvironment,
  commandResult,
  RELEASE_OPTIONS,
  RELEASE_PATHS,
  releaseBytes,
  writeBumpFixtures,
} from './helpers/bump-fixture.ts';
import { gitFixtureEnvironment } from './helpers/git-environment.ts';

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-maintenance-'));
}

function noOpLog(_message: string): void {
  return undefined;
}

describe('feynman-bump', () => {
  it('parses immutable options and enforces explicit action dependencies', () => {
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

  it('resolves patch, minor, major and explicit versions without mutable segments', () => {
    assert.equal(bumpSemver('1.2.3', 'patch'), '1.2.4');
    assert.equal(bumpSemver('1.2.3', 'minor'), '1.3.0');
    assert.equal(bumpSemver('1.2.3', 'major'), '2.0.0');
    assert.equal(resolveTarget('4.5.6', '1.2.3'), '4.5.6');
    assert.throws(() => bumpSemver('v1', 'patch'), /unparseable version/);
    assert.throws(() => resolveTarget('next', '1.2.3'), /bad version arg/);
  });

  it('immutably updates package-lock root versions and preserves foreign data', () => {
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

  for (const { mode, commit, tag, push, gitActionCount } of [
    {
      mode: 'preparation only',
      commit: false,
      tag: false,
      push: false,
      gitActionCount: 0,
    },
    {
      mode: 'commit only',
      commit: true,
      tag: false,
      push: false,
      gitActionCount: 3,
    },
    {
      mode: 'commit and tag',
      commit: true,
      tag: true,
      push: false,
      gitActionCount: 4,
    },
    {
      mode: 'full push',
      commit: true,
      tag: true,
      push: true,
      gitActionCount: 6,
    },
  ]) {
    it(`finishes the same release using the printed commands after ${mode}`, () => {
      const scratch = tempRoot();
      const root = path.join(scratch, 'checkout');
      const remote = path.join(scratch, 'origin.git');
      const env = gitFixtureEnvironment();
      const git = (args: readonly string[], cwd = root): Buffer =>
        execFileSync('git', args, { cwd, env, stdio: 'pipe' });
      const ref = (name: string, cwd = root): string =>
        git(['rev-parse', name], cwd).toString().trim();
      const commands: string[] = [];
      const logs: string[] = [];
      const writes: string[] = [];
      const base = createBumpEnvironment(root);
      const changelog = '# Changelog\n\n## [1.3.0]\n';
      try {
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
        const initialCommit = ref('HEAD');
        let prepared = releaseBytes(root);
        executeBump(
          { ...RELEASE_OPTIONS, commit, tag, push },
          {
            ...base,
            log: (message) => {
              logs.push(message);
            },
            writeFile: (relativePath, contents) => {
              writes.push(relativePath);
              base.writeFile(relativePath, contents);
            },
            run: (command, args) => {
              commands.push([command, ...args].join(' '));
              if (command === 'git') return commandResult(git(args).toString());
              assert.equal(command, 'npm');
              if (args.at(-1) === 'changelog') {
                fs.writeFileSync(path.join(root, 'CHANGELOG.md'), changelog);
              } else {
                assert.equal(args.at(-1), 'ci');
                prepared = releaseBytes(root);
              }
              return commandResult();
            },
          },
        );
        assert.deepEqual(writes, RELEASE_PATHS.slice(0, 3));
        assert.deepEqual(commands, [
          'git status --porcelain',
          ...(tag ? ['git rev-parse --abbrev-ref HEAD'] : []),
          'npm run --silent changelog',
          'npm run --silent ci',
          ...[
            'git add package.json plugins/feynman/.codex-plugin/plugin.json package-lock.json CHANGELOG.md',
            'git commit -m chore(release): v1.3.0',
            'git rev-parse --short HEAD',
            'git tag -a v1.3.0 -m v1.3.0',
            'git push origin main',
            'git push origin v1.3.0',
          ].slice(0, gitActionCount),
        ]);
        for (const manifest of RELEASE_PATHS.slice(0, 3)) {
          assert.equal(
            readManifestVersion(fs.readFileSync(path.join(root, manifest), 'utf8'), manifest),
            '1.3.0',
          );
        }
        assert.equal(prepared.get('CHANGELOG.md')?.toString(), changelog);
        assertReleaseBytes(root, prepared);
        const releaseTag = 'refs/tags/v1.3.0';
        const main = 'refs/heads/main';
        const commitBeforeContinuation = ref('HEAD');
        assert.equal(commitBeforeContinuation !== initialCommit, commit);
        assert.equal(git(['tag', '--list']).toString().trim(), tag ? 'v1.3.0' : '');
        const tagBeforeContinuation = tag ? ref(releaseTag) : null;
        assert.equal(ref(main, remote), push ? commitBeforeContinuation : initialCommit);
        assert.equal(git(['tag', '--list'], remote).toString().trim(), push ? 'v1.3.0' : '');

        const next = logs.indexOf('\ndone. next:');
        assert.ok(next >= 0, 'release reports the remaining steps');
        for (const line of logs.slice(next + 1).map((message) => message.trim())) {
          if (line.startsWith('git ')) {
            execFileSync('/bin/sh', ['-ec', line], { cwd: root, env, stdio: 'pipe' });
          }
        }

        const releaseCommit = ref('HEAD');
        assert.equal(ref('HEAD^'), initialCommit, 'exactly one release commit');
        if (commit) assert.equal(releaseCommit, commitBeforeContinuation);
        for (const releasePath of RELEASE_PATHS) {
          assert.deepEqual(
            git(['show', `${releaseCommit}:${releasePath}`]),
            prepared.get(releasePath),
          );
        }
        assertReleaseBytes(root, prepared);
        assert.equal(git(['status', '--porcelain']).toString(), '');
        assert.equal(git(['cat-file', '-t', releaseTag]).toString().trim(), 'tag');
        assert.equal(ref(`${releaseTag}^{commit}`), releaseCommit);
        if (tagBeforeContinuation !== null) assert.equal(ref(releaseTag), tagBeforeContinuation);
        assert.equal(ref(main, remote), releaseCommit);
        assert.equal(ref(releaseTag, remote), ref(releaseTag));
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true });
      }
    });
  }

  it('stops on preflight failure before reading or writing manifests', () => {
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

  it('keeps dry-run write-free and rejects non-main release actions', () => {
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
        readManifestVersion(
          fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
          'package.json',
        ),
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

  it('surfaces runner and release-gate failures with diagnostics', () => {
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
    try {
      writeBumpFixtures(root);
      const before = releaseBytes(root);
      const failedGate: BumpEnvironment = {
        ...bumpEnvironment(root, []),
        run: (command: string, args: readonly string[]) => {
          if (command === 'npm' && args.at(-1) === 'changelog') {
            fs.writeFileSync(path.join(root, 'CHANGELOG.md'), '# generated\n');
          }
          return command === 'npm' && args.at(-1) === 'ci'
            ? {
                status: 0,
                stdout: 'ci failed',
                stderr: '',
                error: undefined,
                signal: 'SIGABRT',
              }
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
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('restores every release file when changelog generation fails after mutating it', () => {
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

  it('validates every planned transform before the first release write', () => {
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

  it('restores exact bytes after a preparation write partially succeeds and throws', () => {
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

  it('continues restoring all snapshots and reports restoration failures', () => {
    const root = tempRoot();
    try {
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
              if (relativePath === 'package-lock.json' && count === 1) {
                throw new Error('preparation write failed');
              }
              if (relativePath.endsWith('plugin.json') && count === 2) {
                throw new Error('restore denied');
              }
              base.writeFile(relativePath, contents);
            },
          },
        );
      }, /preparation write failed; restoration failures: .*plugin\.json: restore denied/);
      assert.deepEqual(writes.slice(-RELEASE_PATHS.length), RELEASE_PATHS);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('preserves real spawn errors and treats a signal as failure even with status zero', () => {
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

  it('uses the filesystem adapter with an injected runner and reports main failures', () => {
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
      const previousExitCode = process.exitCode;
      try {
        bumpMain(['--push'], environment);
        assert.equal(process.exitCode, 2);
      } finally {
        process.exitCode = previousExitCode;
      }
    } finally {
      logMock.mock.restore();
      errorMock.mock.restore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
