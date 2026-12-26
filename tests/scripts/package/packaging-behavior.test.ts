import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  buildPackage,
  buildPackageMain,
  type CommandResult,
  type CommandRunner,
  runCommand,
} from '../../../scripts/release/build-package.ts';
import {
  type ReleaseCommandRunner,
  releaseSmoke,
  releaseSmokeMain,
  runReleaseCommand,
} from '../../../scripts/release/smoke.ts';
import {
  type PublishedCommandRunner,
  runPublishedCommand,
  verifyPublishedPackage,
  verifyPublishedPackageMain,
} from '../../../scripts/release/verify-published-package.ts';
import { gitFixtureEnvironment } from '../../helpers/git-environment.ts';
import { withSavedExitCode } from '../../helpers/test-utils.ts';

const PLUGIN_BRAND_COLOR = '#2563EB';

const OK: CommandResult = { status: 0, signal: null, stdout: '', stderr: '', error: undefined };
function result(stdout = ''): CommandResult {
  return { ...OK, stdout };
}
function ownedRoot(
  prefix: string,
): Readonly<{ owned: string; root: string; temporaryRoot: string }> {
  const owned = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const root = path.join(owned, 'repo');
  const temporaryRoot = path.join(owned, 'tmp');
  fs.mkdirSync(root);
  fs.mkdirSync(temporaryRoot);
  return { owned, root, temporaryRoot };
}
function writePackage(root: string, value: unknown): void {
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(value));
}

function writeHappyBuildFixture(root: string): void {
  writePackage(root, {
    name: '@test/feynman',
    version: '1.0.0',
    main: 'lib/index.ts',
    bin: { feynman: 'bin/feynman.ts' },
  });
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'lint-rules.md'), 'rules');
  fs.writeFileSync(path.join(root, 'docs', 'lint-rules-structure.md'), 'structure');
  fs.writeFileSync(path.join(root, 'docs', 'guide.md'), 'guide');
  fs.writeFileSync(path.join(root, 'README.md'), 'readme');
  fs.writeFileSync(path.join(root, 'install.sh'), 'node bin/feynman.ts\n');
}

function writeSyntheticBuildArtifacts(root: string): void {
  fs.mkdirSync(path.join(root, '.build', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(root, '.build', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(root, '.build', 'bin', 'feynman.js'), 'bin');
  fs.writeFileSync(path.join(root, '.build', 'lib', 'index.js'), 'lib');
  fs.writeFileSync(path.join(root, '.build', 'lib', 'index.d.ts'), 'types');
  fs.writeFileSync(path.join(root, '.build', 'bin', 'feynman.d.ts'), 'types');
}

function assertStagedPackage(cwd: string): void {
  const staged: unknown = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
  assert.deepEqual(staged, {
    name: '@test/feynman',
    version: '1.0.0',
    main: 'lib/index.js',
    types: 'lib/index.d.ts',
    bin: { feynman: 'bin/feynman.js' },
  });
  assert.equal(fs.readFileSync(path.join(cwd, 'lib', 'index.d.ts'), 'utf8'), 'types');
  assert.equal(fs.existsSync(path.join(cwd, 'bin', 'feynman.d.ts')), false);
  assert.equal(fs.readFileSync(path.join(cwd, 'install.sh'), 'utf8'), 'node bin/feynman.js\n');
  assert.deepEqual(fs.readdirSync(path.join(cwd, 'docs')).sort(), [
    'lint-rules-structure.md',
    'lint-rules.md',
  ]);
  assert.equal(fs.readFileSync(path.join(cwd, 'docs', 'lint-rules.md'), 'utf8'), 'rules');
}

test('build package behavior: stages compiled/static files, rewrites entrypoints, and writes the tarball pointer', (t) => {
  const fixture = ownedRoot('feynman-build-happy-');
  t.after(() => {
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  });
  writeHappyBuildFixture(fixture.root);
  const runner: CommandRunner = (command, _args, options) => {
    if (command === 'npx') {
      writeSyntheticBuildArtifacts(fixture.root);
      return OK;
    }
    assertStagedPackage(options.cwd);
    fs.writeFileSync(path.join(fixture.root, 'dist', 'test.tgz'), 'packed');
    return result(JSON.stringify({ package: { filename: 'test.tgz', size: 6, entryCount: 5 } }));
  };
  assert.equal(
    buildPackage({ root: fixture.root, temporaryRoot: fixture.temporaryRoot, runCommand: runner }),
    path.join(fixture.root, 'dist', 'test.tgz'),
  );
  assert.equal(
    fs.readFileSync(path.join(fixture.root, 'dist', 'TARBALL.txt'), 'utf8'),
    'dist/test.tgz\n',
  );
  assert.deepEqual(fs.readdirSync(fixture.temporaryRoot), []);
});

function writeAdapterExclusionFixture(root: string, files: readonly string[]): void {
  writePackage(root, {
    name: '@test/feynman',
    version: '1.0.0',
    bin: { feynman: 'bin/feynman.ts' },
    files: ['.agents/', 'plugins/'],
  });
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file);
  }
  fs.writeFileSync(path.join(root, '.gitignore'), '/.agents/skills/openspec-*/\n');
}

const RETAINED_ADAPTER_FILES = [
  '.agents/skills/feynman/SKILL.md',
  'plugins/feynman/skills/feynman/SKILL.md',
  '.agents/plugins/marketplace.json',
];

function assertTarballEntriesForAdapterTest(tarball: string, root: string, adapter: string): void {
  const env = { ...process.env };
  const listing = runCommand('tar', ['-tzf', tarball], { cwd: root, env });
  assert.equal(listing.status, 0, listing.stderr);
  assert.equal(listing.stdout.split('\n').includes(`package/${adapter}`), false);
  for (const file of RETAINED_ADAPTER_FILES) {
    const entry = runCommand('tar', ['-xOf', tarball, `package/${file}`], { cwd: root, env });
    assert.equal(entry.status, 0, entry.stderr);
    assert.equal(entry.stdout, file);
  }
}

test('build package behavior: excludes locally retained OpenSpec adapters from the real tarball while preserving product skills', (t) => {
  const fixture = ownedRoot('feynman-build-local-adapters-');
  t.after(() => {
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  });
  const adapter = '.agents/skills/openspec-apply-change/SKILL.md';
  writeAdapterExclusionFixture(fixture.root, [adapter, ...RETAINED_ADAPTER_FILES]);
  const runner: CommandRunner = (command, args, options) =>
    command === 'npx' ? OK : runCommand(command, args, options);
  const gitOptions = { cwd: fixture.root, env: { ...gitFixtureEnvironment() } };
  assert.equal(runCommand('git', ['init', '--quiet'], gitOptions).status, 0);
  assert.equal(runCommand('git', ['check-ignore', '-q', '--', adapter], gitOptions).status, 0);
  const tarball = buildPackage({
    root: fixture.root,
    temporaryRoot: fixture.temporaryRoot,
    runCommand: runner,
  });
  assertTarballEntriesForAdapterTest(tarball, fixture.root, adapter);
  assert.equal(fs.readFileSync(path.join(fixture.root, adapter), 'utf8'), adapter);
});

test('build package behavior: rejects invalid pack metadata and a reported tarball that is absent', () => {
  const scenarios = [
    ['bad-json', '{', /JSON/],
    ['incomplete', '[{"filename":"x"}]', /incomplete package metadata/],
    [
      'missing-tarball',
      JSON.stringify([{ filename: 'missing.tgz', size: 1, entryCount: 1 }]),
      /expected tarball missing/,
    ],
  ] as const;
  for (const [scenario, packStdout, expectedError] of scenarios) {
    const fixture = ownedRoot(`feynman-build-${scenario}-`);
    writePackage(fixture.root, { bin: { feynman: 'bin/feynman.ts' } });
    const runner: CommandRunner = (command) => (command === 'npx' ? OK : result(packStdout));
    try {
      assert.throws(
        () =>
          buildPackage({
            root: fixture.root,
            temporaryRoot: fixture.temporaryRoot,
            runCommand: runner,
          }),
        expectedError,
      );
      assert.deepEqual(fs.readdirSync(fixture.temporaryRoot), []);
    } finally {
      fs.rmSync(fixture.owned, { recursive: true, force: true });
    }
  }
});

test('build package behavior: rejects invalid bin metadata through the function and main boundary', () => {
  const fixture = ownedRoot('feynman-build-invalid-bin-');
  writePackage(fixture.root, { bin: { feynman: 42 } });
  const previous = process.exitCode;
  try {
    assert.throws(
      () =>
        buildPackage({
          root: fixture.root,
          temporaryRoot: fixture.temporaryRoot,
          runCommand: () => OK,
        }),
      /bin values/,
    );
    buildPackageMain({
      root: fixture.root,
      temporaryRoot: fixture.temporaryRoot,
      runCommand: () => OK,
    });
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = previous;
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  }
});

function releaseFixture(
  prefix: string,
): Readonly<{ owned: string; root: string; temporaryRoot: string; tarball: string }> {
  const fixture = ownedRoot(prefix);
  writePackage(fixture.root, { version: '2.0.0', files: ['README.md', 'docs/'] });
  fs.mkdirSync(path.join(fixture.root, 'dist'));
  const tarball = path.join(fixture.root, 'dist', 'test.tgz');
  fs.writeFileSync(tarball, 'packed');
  fs.writeFileSync(path.join(fixture.root, 'dist', 'TARBALL.txt'), 'dist/test.tgz\n');
  return { ...fixture, tarball };
}

type ReleaseFailure =
  | 'none'
  | 'skill'
  | 'tar'
  | 'files'
  | 'file'
  | 'manifest'
  | 'manifest-fields'
  | 'entry'
  | 'forbidden'
  | 'remote-runner'
  | 'install'
  | 'version'
  | 'doctor'
  | 'displayed-hook'
  | 'stale-hook'
  | 'home'
  | 'hook-command'
  | 'hook'
  | 'lint';
function handleReleaseTarList(failure: ReleaseFailure) {
  if (failure === 'tar') return { ...OK, status: 2, stderr: 'tar failed' };
  if (failure === 'files') return result('package/README.md\n');
  if (failure === 'file') return result('package/docs/guide.md\n');
  return result('package/README.md\npackage/docs/guide.md\n');
}

function handleReleasePluginJson(failure: ReleaseFailure) {
  if (failure === 'manifest') return result('[]');
  if (failure === 'manifest-fields') return result('{}');
  return result(
    JSON.stringify({
      name: 'feynman',
      version: '2.0.0',
      skills: './skills/',
      interface: { brandColor: PLUGIN_BRAND_COLOR },
    }),
  );
}

function handleReleaseSkillMd(failure: ReleaseFailure) {
  if (failure === 'skill') return result('missing link');
  const suffix = failure === 'forbidden' ? ' disable-model-invocation' : '';
  return result(`See [settings](references/settings.md)${suffix}`);
}

function handleReleaseTarExtract(entry: string, failure: ReleaseFailure) {
  if (failure === 'entry') return { ...OK, status: 2, stderr: 'entry failed' };
  if (entry.endsWith('plugin.json')) return handleReleasePluginJson(failure);
  if (entry.endsWith('SKILL.md')) return handleReleaseSkillMd(failure);
  const settings =
    failure === 'remote-runner'
      ? 'feynman state [status|on|off]\nnpx -y @albinocrabs/feynman state'
      : 'feynman state [status|on|off]';
  return result(settings);
}

function handleReleaseInstall(
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
  failure: ReleaseFailure,
) {
  assert.deepEqual(args, ['install']);
  const home = env.HOME;
  if (home === undefined) throw new Error('HOME missing in install command');
  const settings = path.join(home, '.codex', 'hooks.json');
  assert.match(fs.readFileSync(settings, 'utf8'), /feynman-session-start\.ts/);
  const script = path.join(path.dirname(home), 'packed', 'hooks', 'feynman-session-start.js');
  const codexHome = failure === 'home' ? '/wrong/home' : path.join(home, '.codex');
  const command = `FEYNMAN_HOME='${codexHome}' node '${script}'`;
  if (failure === 'stale-hook') return result(`│ hook:     ${script} │\n`);
  fs.writeFileSync(
    settings,
    JSON.stringify({
      hooks: {
        SessionStart: [{ matcher: 'resume', hooks: [{ type: 'command', command, timeout: 17 }] }],
      },
    }),
  );
  return result(`│ hook:     ${failure === 'displayed-hook' ? '/wrong/hook.js' : script} │\n`);
}

function handleReleaseHookRun(failure: ReleaseFailure) {
  if (failure === 'hook-command') return { ...OK, status: 2, stderr: 'hook failed' };
  return result(failure === 'hook' ? 'empty' : '<triggers> →');
}

function handleReleaseTar(args: readonly string[], failure: ReleaseFailure) {
  if (args[0] === '-tzf') return handleReleaseTarList(failure);
  return handleReleaseTarExtract(args[2] ?? '', failure);
}

function handleReleaseCliCommand(
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
  failure: ReleaseFailure,
) {
  const outcomes: Readonly<Record<string, () => ReturnType<typeof result>>> = {
    version: () => result(failure === 'version' ? '1.0.0\n' : '2.0.0\n'),
    install: () => handleReleaseInstall(args, env, failure),
    doctor: () => result(failure === 'doctor' ? 'Status: BAD' : 'Status: OK'),
    '--json': () => result(failure === 'lint' ? '{"issues":[{}]}' : '{"issues":[]}'),
  };
  return outcomes[args[0] ?? '']?.();
}

function releaseRunner(failure: ReleaseFailure = 'none'): ReleaseCommandRunner {
  return (command, args, options) => {
    if (command === 'tar') return handleReleaseTar(args, failure);
    if (command === 'npm')
      return failure === 'install' ? { ...OK, status: 2, stderr: 'install failed' } : OK;
    if (command === process.execPath) {
      assert.match(args[0] ?? '', /feynman-session-start\.js$/u);
      return handleReleaseHookRun(failure);
    }
    return handleReleaseCliCommand(args, options.env, failure) ?? OK;
  };
}

function assertMissingCommandEnoent(
  runMissing: (cwd: string) => Readonly<{ error?: Error | undefined }>,
  cwd: string,
): void {
  assert.match(runMissing(cwd).error?.message ?? '', /ENOENT/);
}

test('release smoke behavior: validates the packed manifest, plugin, consumer commands, lint, and installed hook', () => {
  const fixture = releaseFixture('feynman-release-happy-');
  try {
    releaseSmoke({
      root: fixture.root,
      temporaryRoot: fixture.temporaryRoot,
      runCommand: releaseRunner(),
    });
    assert.deepEqual(fs.readdirSync(fixture.temporaryRoot), []);
  } finally {
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  }
});

for (const [failure, expected] of [
  ['skill', /lacks its linked CLI settings reference/],
  ['tar', /tar failed/],
  ['files', /tarball missing files.*directory/],
  ['file', /tarball missing files.*entry/],
  ['manifest', /manifest must contain an object/],
  ['manifest-fields', /manifest is incomplete/],
  ['entry', /entry failed/],
  ['forbidden', /non-discoverable metadata/],
  ['remote-runner', /automatic remote runner/],
  ['install', /install failed/],
  ['version', /version mismatch/],
  ['doctor', /doctor smoke failed/],
  ['displayed-hook', /displayed hook path differs/],
  ['stale-hook', /feynman-session-start\.js command missing/],
  ['home', /missing expected FEYNMAN_HOME/],
  ['hook-command', /hook failed/],
  ['hook', /did not emit/],
  ['lint', /expected zero issues/],
] as const) {
  test(`release smoke behavior: rejects ${failure} release failure`, () => {
    const fixture = releaseFixture(`feynman-release-${failure}-`);
    try {
      assert.throws(() => {
        releaseSmoke({
          root: fixture.root,
          temporaryRoot: fixture.temporaryRoot,
          runCommand: releaseRunner(failure),
        });
      }, expected);
      assert.deepEqual(fs.readdirSync(fixture.temporaryRoot), []);
    } finally {
      fs.rmSync(fixture.owned, { recursive: true, force: true });
    }
  });
}

test('release smoke behavior: covers the main failure and real ENOENT adapter', () => {
  const fixture = ownedRoot('feynman-release-boundary-');
  writePackage(fixture.root, { version: '2.0.0', files: [] });
  try {
    withSavedExitCode(() => {
      releaseSmokeMain({
        root: fixture.root,
        temporaryRoot: fixture.temporaryRoot,
        runCommand: releaseRunner(),
      });
      assert.equal(process.exitCode, 1);
    });
    assertMissingCommandEnoent(
      (cwd) => runReleaseCommand('missing-feynman-command', [], { cwd, env: {} }),
      fixture.root,
    );
  } finally {
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  }
});

type PublishedFailure = 'none' | 'published-version' | 'install' | 'installed-version' | 'doctor';

function writePublishedFakeBin(prefix: string): void {
  const binDir = path.join(prefix, 'node_modules', '.bin');
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(
    path.join(binDir, process.platform === 'win32' ? 'feynman.cmd' : 'feynman'),
    'bin',
  );
}

function handlePublishedNpm(args: readonly string[], failure: PublishedFailure) {
  if (args[0] === 'view') return result(failure === 'published-version' ? '9.9.9\n' : '3.0.0\n');
  if (failure === 'install') return { ...OK, status: 2, stderr: 'install failed' };
  const prefix = args[2];
  if (prefix === undefined) throw new Error('install prefix missing');
  writePublishedFakeBin(prefix);
  return OK;
}

function publishedRunner(failure: PublishedFailure): PublishedCommandRunner {
  const simple: Readonly<Record<string, () => ReturnType<typeof result>>> = {
    version: () => result(failure === 'installed-version' ? '0.0.0\n' : '3.0.0\n'),
    doctor: () => result(failure === 'doctor' ? 'Status: BAD' : 'Status: OK'),
  };
  return (command, args) => {
    if (command === 'npm') return handlePublishedNpm(args, failure);
    return simple[args[0] ?? '']?.() ?? OK;
  };
}

function withCleanedFixture<T extends { readonly owned: string; readonly temporaryRoot: string }>(
  fixture: T,
  check: (fixture: T) => void,
): void {
  try {
    check(fixture);
    assert.deepEqual(fs.readdirSync(fixture.temporaryRoot), []);
  } finally {
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  }
}

test('published package behavior: verifies a complete published consumer flow and cleans its workdir', () => {
  const fixture = ownedRoot('feynman-published-happy-');
  writePackage(fixture.root, { name: '@test/feynman', version: '3.0.0' });
  withCleanedFixture(fixture, (fx) => {
    verifyPublishedPackage({
      root: fx.root,
      temporaryRoot: fx.temporaryRoot,
      runCommand: publishedRunner('none'),
    });
  });
});

for (const [failure, expected] of [
  ['published-version', /published version mismatch/],
  ['install', /install failed/],
  ['installed-version', /installed package version mismatch/],
  ['doctor', /doctor check failed/],
] as const) {
  test(`published package behavior: propagates ${failure} failure and cleans its workdir`, () => {
    const fixture = ownedRoot(`feynman-published-${failure}-`);
    writePackage(fixture.root, { name: '@test/feynman', version: '3.0.0' });
    withCleanedFixture(fixture, (fx) => {
      assert.throws(() => {
        verifyPublishedPackage({
          root: fx.root,
          temporaryRoot: fx.temporaryRoot,
          runCommand: publishedRunner(failure),
        });
      }, expected);
    });
  });
}

test('published package behavior: covers empty registry output, missing binary, main failure, and ENOENT', (t) => {
  const fixture = ownedRoot('feynman-published-boundaries-');
  t.after(() => {
    fs.rmSync(fixture.owned, { recursive: true, force: true });
  });
  writePackage(fixture.root, { name: '@test/feynman', version: '3.0.0' });
  const empty: PublishedCommandRunner = () => OK;
  const missingBin: PublishedCommandRunner = (command, args) =>
    command === 'npm' && args[0] === 'view' ? result('3.0.0') : OK;
  const opts = (runCommand: PublishedCommandRunner) => ({
    root: fixture.root,
    temporaryRoot: fixture.temporaryRoot,
    runCommand,
  });
  assert.throws(() => {
    verifyPublishedPackage(opts(empty));
  }, /empty npm view/);
  assert.throws(() => {
    verifyPublishedPackage(opts(missingBin));
  }, /binary not found/);
  withSavedExitCode(() => {
    verifyPublishedPackageMain(opts(empty));
    assert.equal(process.exitCode, 1);
  });
  assertMissingCommandEnoent(
    (cwd) => runPublishedCommand('missing-feynman-command', [], { cwd, env: {} }),
    fixture.root,
  );
});
