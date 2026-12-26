import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it, type TestContext } from 'node:test';

import { type ReleaseCommandRunner, releaseSmoke } from '../../../scripts/release/smoke.ts';
import { makeTempDir } from '../../helpers/test-utils.ts';

const PLUGIN_BRAND_COLOR = '#2563EB';

const version = '1.2.3';

const PACKED_MEMBERS = [
  [
    '.codex-plugin/plugin.json',
    JSON.stringify({
      name: 'feynman',
      version,
      skills: './skills/',
      interface: { brandColor: PLUGIN_BRAND_COLOR },
    }),
  ],
  ['skills/feynman/SKILL.md', '[settings](references/settings.md)'],
  ['skills/feynman/references/settings.md', 'feynman state [status|on|off]'],
] as const;

const okResult = (stdout = '') => ({
  stdout,
  stderr: '',
  status: 0,
  signal: null,
  error: undefined,
});

function buildPackedEntries() {
  const entries = new Map(
    PACKED_MEMBERS.map(([name, contents]) => [`package/plugins/feynman/${name}`, contents]),
  );
  const inspect: ReleaseCommandRunner = (_command, args) => {
    if (args[0] === '-tzf') return okResult(Array.from(entries.keys()).join('\n'));
    const member = entries.get(args[2] ?? '');
    assert.ok(member !== undefined);
    return okResult(member);
  };
  return { entries, inspect };
}

function initPackedFixtureDir(t: TestContext) {
  const root = makeTempDir('feynman-smoke-trace-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ version, files: ['plugins/'] }),
  );
  const dist = path.join(root, 'dist');
  const tarball = path.join(dist, 'fixture.tgz');
  fs.mkdirSync(dist);
  fs.writeFileSync(tarball, 'synthetic packed artifact');
  fs.writeFileSync(path.join(dist, 'TARBALL.txt'), 'dist/fixture.tgz\n');
  const temporaryRoot = path.join(root, 'temporary');
  fs.mkdirSync(temporaryRoot);
  return { root, temporaryRoot, tarball };
}

function packedFixture(t: TestContext) {
  const { root, temporaryRoot, tarball } = initPackedFixtureDir(t);
  const calls: string[][] = [];
  const stdout: string[] = [];
  t.mock.method(console, 'log', (message: string) => stdout.push(message));
  const { entries, inspect } = buildPackedEntries();
  const archiveCalls = [
    ['tar', '-tzf', tarball],
    ...Array.from(entries.keys(), (member) => ['tar', '-xOf', tarball, member]),
  ];
  const run = (consumer: ReleaseCommandRunner) => {
    releaseSmoke({
      root,
      temporaryRoot,
      runCommand: (command, args, options) => {
        assert.equal(options.cwd, root);
        calls.push([command, ...args]);
        return (command === 'tar' ? inspect : consumer)(command, args, options);
      },
    });
  };
  return { root, temporaryRoot, tarball, calls, stdout, archiveCalls, run, ok: okResult };
}

function scratch(temporaryRoot: string): string {
  const dirs = fs.readdirSync(temporaryRoot);
  assert.equal(dirs.length, 1);
  const [dir] = dirs;
  assert.ok(dir !== undefined);
  assert.match(dir, /^feynman-release-smoke-/);
  return path.join(temporaryRoot, dir);
}

function handleSmokeCliCommand(
  args: readonly string[],
  ctx: Readonly<{ home: string; codexHome: string; hookScript: string; hook: string }>,
  env: Readonly<NodeJS.ProcessEnv>,
) {
  assert.equal(env.HOME, ctx.home);
  if (args[0] === 'version') return okResult(version);
  if (args[0] === 'doctor') return okResult('Status: OK');
  assert.deepEqual(args, ['install']);
  const settings = path.join(ctx.codexHome, 'hooks.json');
  const stale = fs.readFileSync(settings, 'utf8');
  fs.writeFileSync(
    settings,
    stale.replace(JSON.stringify('node /stale/feynman-session-start.ts'), JSON.stringify(ctx.hook)),
  );
  return okResult(`│ hook:     ${ctx.hookScript} │\n`);
}

function createSmokeConsumer(
  temporaryRoot: string,
  onScratch: (dir: string) => void,
): ReleaseCommandRunner {
  return (command, args, options) => {
    const tmp = scratch(temporaryRoot);
    onScratch(tmp);
    const home = path.join(tmp, 'home');
    const codexHome = path.join(home, '.codex');
    const hookScript = path.join(tmp, 'project', 'hooks', 'feynman-session-start.js');
    const hook = `FEYNMAN_HOME='${codexHome}' node '${hookScript}'`;
    if (command === 'npm') {
      assert.equal(options.env.HOME, path.join(tmp, 'npm-home'));
      assert.equal(options.env.npm_config_ignore_scripts, 'true');
      return okResult();
    }
    if (args[0] === 'version' || args[0] === 'install' || args[0] === 'doctor') {
      return handleSmokeCliCommand(args, { home, codexHome, hookScript, hook }, options.env);
    }
    if (command !== process.execPath && command !== hook) return okResult('{"issues":[]}');
    assert.equal(options.env.HOME, home);
    assert.equal(command, process.execPath);
    assert.deepEqual(args, [hookScript]);
    assert.equal(options.env.FEYNMAN_HOME, codexHome);
    assert.equal(options.shell, false);
    assert.equal(
      options.input,
      '{"hook_event_name":"SessionStart","session_id":"codex-release-smoke"}',
    );
    return okResult('<triggers>');
  };
}

function expectedSmokeOrderCalls(fx: ReturnType<typeof packedFixture>, tmp: string): string[][] {
  const project = path.join(tmp, 'project');
  const bin = path.join(project, 'node_modules', '.bin');
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  const feynman = path.join(bin, `feynman${suffix}`);
  const hookScript = path.join(project, 'hooks', 'feynman-session-start.js');
  return [
    ...fx.archiveCalls,
    ['npm', 'install', '--prefix', project, fx.tarball],
    [feynman, 'version'],
    [feynman, 'install'],
    [feynman, 'doctor'],
    [process.execPath, hookScript],
    [
      path.join(bin, `feynman-lint${suffix}`),
      '--json',
      path.join(fx.root, 'tests/fixtures/valid-flow.md'),
    ],
  ];
}

it('inspects packed members, then runs the installed CLI, registered hook and lint in order', (t) => {
  const fx = packedFixture(t);
  let tmp = '';
  fx.run(
    createSmokeConsumer(fx.temporaryRoot, (dir) => {
      tmp = dir;
    }),
  );
  assert.ok(tmp);
  assert.deepEqual(fx.calls, expectedSmokeOrderCalls(fx, tmp));
  assert.deepEqual(fx.stdout, [
    'tarball manifest OK (1 files[] entries present)',
    'release smoke OK (fixture.tgz)',
  ]);
  assert.deepEqual(fs.readdirSync(fx.temporaryRoot), []);
});

function assertInstallSignalCleanupAggregate(
  error: unknown,
  fx: ReturnType<typeof packedFixture>,
  state: Readonly<{ cleanup: Error; removeCalls: readonly (readonly unknown[])[] }>,
): boolean {
  const tmp = scratch(fx.temporaryRoot);
  const args = ['npm', 'install', '--prefix', path.join(tmp, 'project'), fx.tarball];
  const diagnostic = [
    `command failed: ${args.join(' ')}`,
    'terminated by signal: SIGTERM',
    'install output',
    'install interrupted',
  ].join('\n');
  assert.ok(error instanceof AggregateError && error.cause instanceof Error);
  assert.equal(error.cause.message, diagnostic);
  assert.equal(error.message, `${diagnostic}; cleanup also failed`);
  assert.deepEqual(error.errors, [error.cause, state.cleanup]);
  assert.deepEqual(fx.calls, [...fx.archiveCalls, args]);
  assert.deepEqual(state.removeCalls, [[tmp, { recursive: true, force: true }]]);
  return true;
}

it('keeps the install signal and both streams as the cause when smoke cleanup also fails', (t) => {
  const fx = packedFixture(t);
  const cleanup = new Error('scratch cleanup denied');
  const original = fs.rmSync;
  const remove = t.mock.method(fs, 'rmSync', (target: fs.PathLike, options?: fs.RmOptions) => {
    if (path.dirname(String(target)) === fx.temporaryRoot) throw cleanup;
    original(target, options);
  });
  try {
    assert.throws(
      () => {
        fx.run(() => ({
          stdout: 'install output',
          stderr: 'install interrupted',
          status: null,
          signal: 'SIGTERM',
          error: undefined,
        }));
      },
      (error: unknown) =>
        assertInstallSignalCleanupAggregate(error, fx, {
          cleanup,
          removeCalls: remove.mock.calls.map((call) => call.arguments),
        }),
    );
    assert.deepEqual(fx.stdout, ['tarball manifest OK (1 files[] entries present)']);
  } finally {
    remove.mock.restore();
  }
});
